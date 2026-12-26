"use client";

import type {
  AiProposalRecord,
  AiUsageSummary,
  CompileJobRecord,
} from "@lextera/shared";
import {
  AlertTriangle,
  Check,
  Copy,
  FileText,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth-provider";
import {
  acceptAiProposal,
  ApiError,
  fetchAiUsage,
  rejectAiProposal,
  updateUserPreferences,
} from "@/lib/api";
import { WEB_ENV } from "@/lib/env";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  filesRead: string[];
  proposals?: AiProposalRecord[];
  streaming?: boolean;
}

export interface ExternalPromptRequest {
  prompt: string;
  nonce: number;
}

interface AiAssistantPaneProps {
  projectId: string;
  activeFilePath?: string;
  externalPrompt: ExternalPromptRequest | null;
  onProposalAccepted?: (result: {
    proposal: AiProposalRecord;
    nodeId: string | null;
    compileJob: CompileJobRecord | null;
  }) => void;
}

const QUICK_PROMPTS = [
  "Explain the current file",
  "Build a LaTeX table template",
  "Write an aligned equation example",
  "Diagnose the latest compile error",
];

/**
 * Project-aware streaming AI Assistant pane (PRD §7.5, §8).
 * Shows explicit AI disclosure before first send, "Files read" citations on
 * every reply, copy buttons for code blocks, and current-month token usage.
 */
export function AiAssistantPane({
  projectId,
  activeFilePath,
  externalPrompt,
  onProposalAccepted,
}: AiAssistantPaneProps) {
  const { token, profile, refreshProfile } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<AiUsageSummary | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [acceptingConsent, setAcceptingConsent] = useState(false);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [proposalFeedback, setProposalFeedback] = useState<
    Record<string, string>
  >({});

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastHandledNonceRef = useRef<number>(0);

  const disclosureAccepted = Boolean(
    profile?.preferences.aiDisclosureAcceptedAt,
  );

  useEffect(() => {
    if (!token) return;
    void fetchAiUsage(token)
      .then((res) => setUsage(res.usage))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const sendPrompt = useCallback(
    async (promptText: string) => {
      if (!token || !promptText.trim() || streaming) return;
      if (!disclosureAccepted) {
        setError("Please review and accept the AI data notice before sending.");
        return;
      }

      setError(null);
      setInput("");
      const userId = `u-${Date.now()}`;
      const assistantId = `a-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        { id: userId, role: "user", content: promptText.trim(), filesRead: [] },
        {
          id: assistantId,
          role: "assistant",
          content: "",
          filesRead: [],
          streaming: true,
        },
      ]);
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch(
          `${WEB_ENV.apiUrl}/v1/projects/${projectId}/ai/chat`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              ...(conversationId ? { conversationId } : {}),
              prompt: promptText.trim(),
              ...(activeFilePath ? { activeFilePath } : {}),
              includeCompileLog: true,
            }),
            signal: controller.signal,
          },
        );

        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          throw new Error(
            data.message ?? `AI request failed (${res.status})`,
          );
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const lines = frame.split("\n");
            const evLine = lines.find((l) => l.startsWith("event:"));
            const dataLine = lines.find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const eventName = evLine ? evLine.slice(6).trim() : "message";
            const payload = JSON.parse(dataLine.slice(5).trim()) as {
              conversationId?: string;
              filesRead?: string[];
              text?: string;
              message?: string;
              proposals?: AiProposalRecord[];
              usage?: AiUsageSummary;
            };

            if (eventName === "meta") {
              if (payload.conversationId) {
                setConversationId(payload.conversationId);
              }
              if (Array.isArray(payload.filesRead)) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, filesRead: payload.filesRead! }
                      : m,
                  ),
                );
              }
            } else if (eventName === "delta" && payload.text) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + payload.text }
                    : m,
                ),
              );
            } else if (eventName === "done") {
              if (payload.usage) setUsage(payload.usage);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        streaming: false,
                        proposals: payload.proposals ?? [],
                      }
                    : m,
                ),
              );
            } else if (eventName === "error") {
              throw new Error(payload.message ?? "AI streaming error.");
            }
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "AI request failed.");
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, streaming: false } : m,
          ),
        );
      } finally {
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [activeFilePath, conversationId, disclosureAccepted, projectId, streaming, token],
  );

  // Triggered when clicking "Explain" on a diagnostic in the Logs panel.
  useEffect(() => {
    if (
      !externalPrompt ||
      externalPrompt.nonce === lastHandledNonceRef.current
    ) {
      return;
    }
    lastHandledNonceRef.current = externalPrompt.nonce;
    if (disclosureAccepted) {
      void sendPrompt(externalPrompt.prompt);
    } else {
      setInput(externalPrompt.prompt);
    }
  }, [disclosureAccepted, externalPrompt, sendPrompt]);

  async function handleAcceptConsent() {
    if (!token) return;
    setAcceptingConsent(true);
    setError(null);
    try {
      await updateUserPreferences(token, {
        preferences: { acceptAiDisclosure: true },
      });
      await refreshProfile();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save consent.",
      );
    } finally {
      setAcceptingConsent(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendPrompt(input);
  }

  function handleCopy(id: string, text: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    });
  }

  function patchProposalInMessages(updated: AiProposalRecord) {
    setMessages((prev) =>
      prev.map((m) => ({
        ...m,
        proposals: m.proposals?.map((p) => (p.id === updated.id ? updated : p)),
      })),
    );
  }

  async function handleAcceptProposal(proposal: AiProposalRecord) {
    if (!token) return;
    let confirmDestructive = false;
    if (proposal.isDestructive) {
      confirmDestructive = window.confirm(
        `This proposal is destructive (${proposal.action} on "${proposal.targetPath}").\n\nReason: ${proposal.rationale}\n\nProceed?`,
      );
      if (!confirmDestructive) return;
    }

    setBusyProposalId(proposal.id);
    setProposalFeedback((prev) => ({ ...prev, [proposal.id]: "" }));
    try {
      const res = await acceptAiProposal(
        token,
        projectId,
        proposal.id,
        confirmDestructive,
      );
      patchProposalInMessages(res.proposal);
      setProposalFeedback((prev) => ({
        ...prev,
        [proposal.id]: res.compileJob
          ? `Applied. Compile job ${res.compileJob.status} (check PDF/Logs for real status).`
          : "Applied. No main file available to auto-compile.",
      }));
      onProposalAccepted?.({
        proposal: res.proposal,
        nodeId: res.nodeId,
        compileJob: res.compileJob,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const body = err.payload as { proposal?: AiProposalRecord };
        if (body?.proposal) patchProposalInMessages(body.proposal);
      }
      setProposalFeedback((prev) => ({
        ...prev,
        [proposal.id]:
          err instanceof Error ? err.message : "Could not apply proposal.",
      }));
    } finally {
      setBusyProposalId(null);
    }
  }

  async function handleRejectProposal(proposal: AiProposalRecord) {
    if (!token) return;
    setBusyProposalId(proposal.id);
    try {
      const res = await rejectAiProposal(token, projectId, proposal.id);
      patchProposalInMessages(res.proposal);
    } catch (err) {
      setProposalFeedback((prev) => ({
        ...prev,
        [proposal.id]:
          err instanceof Error ? err.message : "Could not reject proposal.",
      }));
    } finally {
      setBusyProposalId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      {/* Token usage header */}
      {usage && (
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          <span>
            AI Usage: {usage.totalTokens.toLocaleString()} /{" "}
            {usage.monthlyLimitTokens.toLocaleString()} tokens
          </span>
          <span>{usage.requestsPerMinuteLimit} req/min</span>
        </div>
      )}

      {/* AI Data Disclosure Banner (PRD §8) */}
      {!disclosureAccepted && (
        <div className="m-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-2">
              <p className="font-semibold">AI data notice</p>
              <p className="leading-relaxed">
                When you send a prompt, selected excerpts of your project files,
                outline, bibliography, and latest compile logs are processed
                server-side by the configured AI provider. The assistant cannot
                edit files automatically in Phase 5.
              </p>
              <button
                type="button"
                disabled={acceptingConsent}
                onClick={() => void handleAcceptConsent()}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-amber-500 disabled:opacity-60"
              >
                {acceptingConsent ? "Saving..." : "Accept & continue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Message List */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="space-y-3 pt-4 text-center">
            <Sparkles className="mx-auto h-7 w-7 text-indigo-400" />
            <p className="font-medium text-slate-700 dark:text-slate-200">
              Ask about your project
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={!disclosureAccepted}
                  onClick={() => void sendPrompt(q)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl p-3 ${
                msg.role === "user"
                  ? "ml-6 bg-indigo-600 text-white"
                  : "mr-2 border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              }`}
            >
              {msg.role === "assistant" && msg.filesRead.length > 0 && (
                <div className="mb-2 flex flex-wrap items-center gap-1">
                  <span className="text-[10px] font-medium text-slate-500">
                    Read:
                  </span>
                  {msg.filesRead.map((f) => (
                    <span
                      key={f}
                      className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 border border-slate-200 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                    >
                      <FileText className="h-2.5 w-2.5" />
                      {f}
                    </span>
                  ))}
                </div>
              )}

              <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed">
                {msg.content || (msg.streaming ? "Thinking..." : "")}
              </pre>

              {/* Structured Editing Proposal Diff Cards (PRD §7.6) */}
              {msg.proposals && msg.proposals.length > 0 && (
                <div className="mt-3 space-y-2">
                  {msg.proposals.map((prop) => {
                    const feedback = proposalFeedback[prop.id];
                    const busy = busyProposalId === prop.id;
                    return (
                      <div
                        key={prop.id}
                        className="overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-2.5 py-1.5 dark:border-slate-800">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {prop.action}
                            </span>
                            <span className="truncate font-mono text-[11px] font-medium text-slate-900 dark:text-white">
                              {prop.targetPath}
                            </span>
                            {prop.isDestructive && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-700 dark:bg-red-500/20 dark:text-red-300">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                Destructive
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[10px] uppercase tracking-wide text-slate-500">
                            {prop.status}
                          </span>
                        </div>

                        <p className="px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                          {prop.rationale}
                        </p>

                        <pre className="max-h-48 overflow-auto border-t border-slate-100 p-2 font-mono text-[10px] leading-4 dark:border-slate-800">
                          {prop.diffPatch.split("\n").map((line, i) => (
                            <div
                              key={i}
                              className={
                                line.startsWith("+") && !line.startsWith("+++")
                                  ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                                  : line.startsWith("-") && !line.startsWith("---")
                                    ? "bg-red-500/15 text-red-800 dark:text-red-300"
                                    : "text-slate-500"
                              }
                            >
                              {line}
                            </div>
                          ))}
                        </pre>

                        {feedback && (
                          <p className="border-t border-slate-100 px-2.5 py-1.5 text-[10px] text-amber-700 dark:border-slate-800 dark:text-amber-300">
                            {feedback}
                          </p>
                        )}

                        {prop.status === "pending" && (
                          <div className="flex justify-end gap-1.5 border-t border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRejectProposal(prop)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <X className="h-3 w-3" />
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleAcceptProposal(prop)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                            >
                              <Check className="h-3 w-3" />
                              {busy ? "Applying..." : "Accept & Compile"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {msg.role === "assistant" && msg.content && !msg.streaming && (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.content)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mb-2 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Prompt Input */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-slate-200 p-2.5 dark:border-slate-800"
      >
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt(input);
              }
            }}
            placeholder={
              disclosureAccepted
                ? "Ask about LaTeX, tables, equations, or errors..."
                : "Accept the AI notice above to begin"
            }
            disabled={!disclosureAccepted}
            aria-label="Ask AI assistant"
            className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
          />
          {streaming ? (
            <button
              type="button"
              aria-label="Stop generating"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-500"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send message"
              disabled={!disclosureAccepted || !input.trim()}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
