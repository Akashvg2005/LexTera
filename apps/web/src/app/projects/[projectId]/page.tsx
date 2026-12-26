"use client";

import {
  DEFAULT_LIMITS,
  extractBibKeys,
  extractLatexLabels,
  isTerminalCompileStatus,
  parseLatexOutline,
  type CompileJobRecord,
  type ProjectNode,
  type ProjectSearchMatch,
  type ProjectSummary,
  type VersionConflictResponse,
} from "@lextera/shared";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Code2,
  Download,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  ListTree,
  PanelLeft,
  Pencil,
  Play,
  Replace,
  Search,
  Sparkles,
  Square,
  Star,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import {
  AiAssistantPane,
  type ExternalPromptRequest,
} from "@/components/editor/ai-assistant-pane";
import {
  LatexEditorPane,
  type JumpRequest,
} from "@/components/editor/latex-editor-pane";
import { PdfPreviewPane } from "@/components/editor/pdf-preview-pane";
import { QuickSwitcher } from "@/components/editor/quick-switcher";
import { VisualDocumentPane } from "@/components/editor/visual-document-pane";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  cancelCompile,
  createNode,
  deleteNode,
  exportProjectZip,
  fetchCompileLogText,
  fetchCompilePdfBytes,
  getCompileJob,
  getLatestCompile,
  getNodeContent,
  getProjectDetail,
  renameNode,
  replaceInProject,
  saveNodeContent,
  searchProject,
  triggerCompile,
  updateProject,
} from "@/lib/api";
import { WEB_ENV } from "@/lib/env";

type SaveState = "saved" | "unsaved" | "saving" | "retrying" | "conflict";
type LeftPanelTab = "explorer" | "outline" | "search";
type OutputTab = "document" | "pdf";

interface OpenTab {
  nodeId: string;
  path: string;
  content: string;
  savedContent: string;
  version: number;
  saveState: SaveState;
  conflict: VersionConflictResponse | null;
}

interface LayoutState {
  leftWidth: number;
  outputWidth: number;
  aiWidth: number;
  logsHeight: number;
  logsOpen: boolean;
  showFiles: boolean;
  showCode: boolean;
  showOutput: boolean;
  showAi: boolean;
}

const LAYOUT_KEY = "lextera.layout.v2";
const DEFAULT_LAYOUT: LayoutState = {
  leftWidth: 230,
  outputWidth: 460,
  aiWidth: 340,
  logsHeight: 150,
  logsOpen: false,
  showFiles: true,
  showCode: true,
  showOutput: true,
  showAi: true,
};

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

export default function ProjectWorkspacePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const { loading, token, emailVerified, theme } = useAuth();

  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [nodes, setNodes] = useState<ProjectNode[]>([]);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<LeftPanelTab>("explorer");
  const [outputTab, setOutputTab] = useState<OutputTab>("document");
  const [layout, setLayout] = useState<LayoutState>(DEFAULT_LAYOUT);
  const [autoCompile, setAutoCompile] = useState<boolean>(true);
  const [autoCompilePending, setAutoCompilePending] = useState<boolean>(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(true);

  // Project-wide search state
  const [searchQuery, setSearchQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [searchMatches, setSearchMatches] = useState<ProjectSearchMatch[]>([]);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  // Compilation & PDF state (Phase 4)
  const [compileJob, setCompileJob] = useState<CompileJobRecord | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [rawLog, setRawLog] = useState("");
  const [logFilter, setLogFilter] = useState<"all" | "error" | "warning" | "raw">("all");
  const compileAbortRef = useRef<AbortController | null>(null);
  const [aiPromptRequest, setAiPromptRequest] =
    useState<ExternalPromptRequest | null>(null);

  const tabsRef = useRef<OpenTab[]>([]);
  tabsRef.current = tabs;

  const autosaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const retryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const autoCompileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoCompilePendingRef = useRef<boolean>(false);
  autoCompilePendingRef.current = autoCompilePending;
  const labelsRef = useRef<string[]>([]);
  const bibKeysRef = useRef<string[]>([]);

  // Restore persisted layout & auto-compile preference
  useEffect(() => {
    try {
      const autoPref = window.localStorage.getItem("lextera.autoCompile.v1");
      if (autoPref === "false") setAutoCompile(false);
      else if (autoPref === "true") setAutoCompile(true);
    } catch {
      // ignore
    }
    try {
      const raw = window.localStorage.getItem(LAYOUT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LayoutState>;
        setLayout({
          leftWidth: clamp(parsed.leftWidth ?? DEFAULT_LAYOUT.leftWidth, 170, 420),
          outputWidth: clamp(
            parsed.outputWidth ?? DEFAULT_LAYOUT.outputWidth,
            260,
            820,
          ),
          aiWidth: clamp(parsed.aiWidth ?? DEFAULT_LAYOUT.aiWidth, 260, 600),
          logsHeight: clamp(
            parsed.logsHeight ?? DEFAULT_LAYOUT.logsHeight,
            90,
            360,
          ),
          logsOpen: parsed.logsOpen ?? DEFAULT_LAYOUT.logsOpen,
          showFiles: parsed.showFiles ?? DEFAULT_LAYOUT.showFiles,
          showCode: parsed.showCode ?? DEFAULT_LAYOUT.showCode,
          showOutput: parsed.showOutput ?? DEFAULT_LAYOUT.showOutput,
          showAi: parsed.showAi ?? DEFAULT_LAYOUT.showAi,
        });
      }
    } catch {
      // Ignore malformed stored layout.
    }
  }, []);

  const updateLayout = useCallback((patch: Partial<LayoutState>) => {
    setLayout((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors.
      }
      return next;
    });
  }, []);

  // Route protection
  useEffect(() => {
    if (loading) return;
    if (!token) router.replace("/login");
    else if (!emailVerified) router.replace("/verify-email");
  }, [emailVerified, loading, router, token]);

  // Clear timers & SSE streams on unmount
  useEffect(() => {
    const autos = autosaveTimersRef.current;
    const retries = retryTimersRef.current;
    return () => {
      autos.forEach((t) => clearTimeout(t));
      retries.forEach((t) => clearTimeout(t));
      if (autoCompileTimerRef.current) clearTimeout(autoCompileTimerRef.current);
      compileAbortRef.current?.abort();
    };
  }, []);

  // Keep dynamic Monaco completion sources synced from open tabs
  useEffect(() => {
    const labels = new Set<string>();
    const keys = new Set<string>();
    for (const tab of tabs) {
      if (tab.path.toLowerCase().endsWith(".bib")) {
        for (const k of extractBibKeys(tab.content)) keys.add(k);
      } else {
        for (const l of extractLatexLabels(tab.content)) labels.add(l);
      }
    }
    labelsRef.current = [...labels].sort();
    bibKeysRef.current = [...keys].sort();
  }, [tabs]);

  const openNodeTab = useCallback(
    async (
      nodeId: string,
      jump?: { line: number; column?: number },
    ): Promise<void> => {
      if (!token || !projectId) return;
      const existing = tabsRef.current.find((t) => t.nodeId === nodeId);
      if (existing) {
        setActiveTabId(nodeId);
        if (jump) {
          setJumpRequest({ nodeId, ...jump, nonce: Date.now() });
        }
        return;
      }

      setError(null);
      try {
        const res = await getNodeContent(token, projectId, nodeId);
        if (res.node.kind !== "file" || res.node.contentType !== "text") return;
        const text = res.content ?? "";
        const newTab: OpenTab = {
          nodeId: res.node.id,
          path: res.node.path,
          content: text,
          savedContent: text,
          version: res.node.version,
          saveState: "saved",
          conflict: null,
        };
        setTabs((prev) =>
          prev.some((t) => t.nodeId === newTab.nodeId) ? prev : [...prev, newTab],
        );
        setActiveTabId(newTab.nodeId);
        if (jump) {
          setJumpRequest({ nodeId: newTab.nodeId, ...jump, nonce: Date.now() });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to open file.");
      }
    },
    [projectId, token],
  );

  const loadProject = useCallback(async () => {
    if (!token || !projectId) return;
    setPageLoading(true);
    setError(null);
    try {
      const data = await getProjectDetail(token, projectId);
      setProject(data.project);
      setNodes(data.nodes);
      const initialId =
        data.project.mainNodeId ??
        data.nodes.find((n) => n.kind === "file" && n.contentType === "text")
          ?.id ??
        null;
      if (initialId) {
        await openNodeTab(initialId);
      }

      // Restore latest compile job & PDF artifact if present.
      const latest = await getLatestCompile(token, projectId).catch(() => null);
      if (latest?.job) {
        setCompileJob(latest.job);
        if (latest.job.pdfR2Key) {
          fetchCompilePdfBytes(token, projectId, latest.job.id)
            .then((bytes) => setPdfBytes(bytes))
            .catch(() => setPdfBytes(null));
        }
        if (latest.job.logR2Key) {
          fetchCompileLogText(token, projectId, latest.job.id)
            .then((txt) => setRawLog(txt))
            .catch(() => setRawLog(""));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Project not found.");
    } finally {
      setPageLoading(false);
    }
  }, [openNodeTab, projectId, token]);

  useEffect(() => {
    if (!loading && token && emailVerified) {
      void loadProject();
    }
  }, [emailVerified, loadProject, loading, token]);

  const performSave = useCallback(
    async (nodeId: string, force = false) => {
      if (!token || !projectId) return;
      const current = tabsRef.current.find((t) => t.nodeId === nodeId);
      if (!current) return;

      const snapshotContent = current.content;
      const snapshotVersion = current.version;

      setTabs((prev) =>
        prev.map((t) =>
          t.nodeId === nodeId ? { ...t, saveState: "saving" } : t,
        ),
      );

      try {
        const result = await saveNodeContent(token, projectId, nodeId, {
          content: snapshotContent,
          expectedVersion: snapshotVersion,
          force,
        });

        if (result.status === "conflict") {
          setTabs((prev) =>
            prev.map((t) =>
              t.nodeId === nodeId
                ? { ...t, saveState: "conflict", conflict: result.conflict }
                : t,
            ),
          );
          return;
        }

        setTabs((prev) =>
          prev.map((t) => {
            if (t.nodeId !== nodeId) return t;
            const stillDirty = t.content !== snapshotContent;
            return {
              ...t,
              version: result.node.version,
              savedContent: snapshotContent,
              conflict: null,
              saveState: stillDirty ? "unsaved" : "saved",
            };
          }),
        );
        setNodes((prev) =>
          prev.map((n) => (n.id === result.node.id ? result.node : n)),
        );
      } catch {
        setTabs((prev) =>
          prev.map((t) =>
            t.nodeId === nodeId ? { ...t, saveState: "retrying" } : t,
          ),
        );
        const timer = setTimeout(() => void performSave(nodeId, force), 3000);
        retryTimersRef.current.set(nodeId, timer);
      }
    },
    [projectId, token],
  );

  const handleCompileRef = useRef<
    ((mode?: "draft" | "full", silent?: boolean) => Promise<void>) | null
  >(null);

  const scheduleAutoCompile = useCallback(() => {
    if (!autoCompile) return;
    if (autoCompileTimerRef.current) clearTimeout(autoCompileTimerRef.current);
    setAutoCompilePending(true);
    autoCompileTimerRef.current = setTimeout(() => {
      autoCompileTimerRef.current = null;
      void handleCompileRef.current?.("draft", true);
    }, 2500);
  }, [autoCompile]);

  const handleEditorChange = useCallback(
    (nodeId: string, nextContent: string) => {
      const existingTab = tabsRef.current.find((t) => t.nodeId === nodeId);
      setTabs((prev) =>
        prev.map((t) =>
          t.nodeId === nodeId
            ? {
                ...t,
                content: nextContent,
                saveState:
                  t.conflict !== null
                    ? "conflict"
                    : nextContent === t.savedContent
                      ? "saved"
                      : "unsaved",
              }
            : t,
        ),
      );

      const prevAuto = autosaveTimersRef.current.get(nodeId);
      if (prevAuto) clearTimeout(prevAuto);
      const prevRetry = retryTimersRef.current.get(nodeId);
      if (prevRetry) clearTimeout(prevRetry);

      if (existingTab && !existingTab.conflict) {
        const timer = setTimeout(
          () => void performSave(nodeId),
          DEFAULT_LIMITS.autosaveDebounceMs,
        );
        autosaveTimersRef.current.set(nodeId, timer);
        scheduleAutoCompile();
      }
    },
    [performSave, scheduleAutoCompile],
  );

  const closeTab = useCallback(
    (nodeId: string) => {
      const target = tabsRef.current.find((t) => t.nodeId === nodeId);
      if (
        target &&
        target.content !== target.savedContent &&
        !window.confirm(`"${target.path}" has unsaved changes. Close anyway?`)
      ) {
        return;
      }
      const prevAuto = autosaveTimersRef.current.get(nodeId);
      if (prevAuto) clearTimeout(prevAuto);
      const nextTabs = tabsRef.current.filter((t) => t.nodeId !== nodeId);
      setTabs(nextTabs);
      if (activeTabId === nodeId) {
        setActiveTabId(nextTabs.at(-1)?.nodeId ?? null);
      }
    },
    [activeTabId],
  );

  const isCompiling =
    compileJob !== null && !isTerminalCompileStatus(compileJob.status);

  const finalizeCompileJob = useCallback(
    async (job: CompileJobRecord) => {
      if (!token || !projectId) return;
      if (job.pdfR2Key) {
        const bytes = await fetchCompilePdfBytes(token, projectId, job.id).catch(
          () => null,
        );
        if (bytes) setPdfBytes(bytes);
      }
      if (job.logR2Key) {
        const txt = await fetchCompileLogText(token, projectId, job.id).catch(
          () => "",
        );
        setRawLog(txt);
      }
      if (job.status === "failed" || job.status === "timeout") {
        updateLayout({ logsOpen: true });
      }
      // If edits occurred while compiling and auto-compile is ON, re-trigger draft compile!
      if (autoCompile && autoCompilePendingRef.current) {
        setAutoCompilePending(false);
        setTimeout(() => void handleCompileRef.current?.("draft", true), 300);
      }
    },
    [autoCompile, projectId, token, updateLayout],
  );

  const watchCompileJob = useCallback(
    async (jobId: string) => {
      if (!token || !projectId) return;
      compileAbortRef.current?.abort();
      const controller = new AbortController();
      compileAbortRef.current = controller;

      try {
        const res = await fetch(
          `${WEB_ENV.apiUrl}/v1/projects/${projectId}/compile/${jobId}/events`,
          {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
            cache: "no-store",
          },
        );
        if (!res.ok || !res.body) {
          throw new Error("SSE unavailable");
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
            const line = frame
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!line) continue;
            const payload = JSON.parse(line.slice(5).trim()) as {
              job: CompileJobRecord;
            };
            setCompileJob(payload.job);
            if (isTerminalCompileStatus(payload.job.status)) {
              await finalizeCompileJob(payload.job);
              return;
            }
          }
        }
      } catch {
        // Polling fallback if SSE disconnects unexpectedly.
        if (controller.signal.aborted) return;
        for (let i = 0; i < 60; i += 1) {
          if (controller.signal.aborted) return;
          await new Promise((r) => setTimeout(r, 1000));
          const latest = await getCompileJob(token, projectId, jobId).catch(
            () => null,
          );
          if (!latest) continue;
          setCompileJob(latest.job);
          if (isTerminalCompileStatus(latest.job.status)) {
            await finalizeCompileJob(latest.job);
            return;
          }
        }
      }
    },
    [finalizeCompileJob, projectId, token],
  );

  const handleCompile = useCallback(
    async (mode: "draft" | "full" = "full", silent = false) => {
      if (!token || !projectId) return;
      if (isCompiling) {
        if (silent) setAutoCompilePending(true);
        return;
      }
      if (!silent) {
        updateLayout({ showOutput: true });
        setOutputTab("pdf");
      }
      setAutoCompilePending(false);
      setError(null);
      setStatusNotice(null);

      // Flush unsaved open tabs before snapshotting.
      for (const tab of tabsRef.current) {
        if (tab.content !== tab.savedContent && !tab.conflict) {
          await performSave(tab.nodeId);
        }
      }

      try {
        const { job } = await triggerCompile(token, projectId, mode);
        setCompileJob(job);
        setRawLog("");
        void watchCompileJob(job.id);
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : "Failed to start compile job.",
          );
        }
      }
    },
    [isCompiling, performSave, projectId, token, watchCompileJob],
  );

  handleCompileRef.current = handleCompile;

  const handleCancelCompile = useCallback(async () => {
    if (!token || !projectId || !compileJob) return;
    try {
      const { job } = await cancelCompile(token, projectId, compileJob.id);
      setCompileJob(job);
      compileAbortRef.current?.abort();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to cancel compile.",
      );
    }
  }, [compileJob, projectId, token]);

  const jumpToDiagnostic = useCallback(
    (file: string | null, line: number | null) => {
      const targetNode = file
        ? nodes.find((n) => n.path === file || n.path.endsWith(`/${file}`))
        : project?.mainNodeId
          ? nodes.find((n) => n.id === project.mainNodeId)
          : undefined;
      if (targetNode) {
        void openNodeTab(targetNode.id, { line: line ?? 1 });
      }
    },
    [nodes, openNodeTab, project?.mainNodeId],
  );

  const handleDownloadPdf = useCallback(() => {
    if (!pdfBytes) return;
    const blob = new Blob([pdfBytes.slice()], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project?.name.replace(/[^a-zA-Z0-9._-]+/g, "_") || "document"}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [pdfBytes, project?.name]);

  // Global keyboard shortcuts (PRD §7.3)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "p") {
        e.preventDefault();
        setQuickOpen(true);
      } else if (e.shiftKey && key === "f") {
        e.preventDefault();
        updateLayout({ showFiles: true });
        setLeftTab("search");
      } else if (key === "s" && activeTabId) {
        e.preventDefault();
        void performSave(activeTabId);
      } else if (key === "enter") {
        e.preventDefault();
        void handleCompile();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTabId, handleCompile, performSave]);

  // Drag resizers for independent windows
  function startHorizontalResize(
    side: "left" | "output" | "ai",
    startEvent: React.MouseEvent,
  ) {
    startEvent.preventDefault();
    const startX = startEvent.clientX;
    const initial =
      side === "left"
        ? layout.leftWidth
        : side === "output"
          ? layout.outputWidth
          : layout.aiWidth;

    function onMove(ev: MouseEvent) {
      const delta = ev.clientX - startX;
      if (side === "left") {
        updateLayout({ leftWidth: clamp(initial + delta, 170, 420) });
      } else if (side === "output") {
        updateLayout({ outputWidth: clamp(initial - delta, 260, 820) });
      } else {
        updateLayout({ aiWidth: clamp(initial - delta, 260, 600) });
      }
    }
    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startLogsResize(startEvent: React.MouseEvent) {
    startEvent.preventDefault();
    const startY = startEvent.clientY;
    const initial = layout.logsHeight;

    function onMove(ev: MouseEvent) {
      const delta = startY - ev.clientY;
      updateLayout({ logsHeight: clamp(initial + delta, 90, 360) });
    }
    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function handleCreateNode(kind: "file" | "folder") {
    if (!token || !projectId) return;
    const raw = window
      .prompt(
        kind === "file"
          ? "New file path (e.g. chapters/intro.tex):"
          : "New folder path:",
      )
      ?.trim();
    if (!raw) return;
    setError(null);
    try {
      const { node } = await createNode(token, projectId, {
        path: raw,
        kind,
        content: kind === "file" ? "" : undefined,
      });
      setNodes((prev) => [...prev, node]);
      if (node.kind === "file" && node.contentType === "text") {
        await openNodeTab(node.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed.");
    }
  }

  async function handleRenameNode(node: ProjectNode) {
    if (!token || !projectId) return;
    const next = window.prompt("Rename / move path:", node.path)?.trim();
    if (!next || next === node.path) return;
    setError(null);
    try {
      await renameNode(token, projectId, node.id, next);
      const data = await getProjectDetail(token, projectId);
      setProject(data.project);
      setNodes(data.nodes);
      setTabs((prev) =>
        prev.map((t) => {
          const updated = data.nodes.find((n) => n.id === t.nodeId);
          return updated ? { ...t, path: updated.path } : t;
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed.");
    }
  }

  async function handleDeleteNode(node: ProjectNode) {
    if (!token || !projectId) return;
    if (!window.confirm(`Delete "${node.path}"?`)) return;
    setError(null);
    try {
      await deleteNode(token, projectId, node.id);
      const data = await getProjectDetail(token, projectId);
      setProject(data.project);
      setNodes(data.nodes);
      const liveIds = new Set(data.nodes.map((n) => n.id));
      setTabs((prev) => {
        const filtered = prev.filter((t) => liveIds.has(t.nodeId));
        if (activeTabId && !liveIds.has(activeTabId)) {
          setActiveTabId(filtered.at(-1)?.nodeId ?? null);
        }
        return filtered;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  async function handleSetMain(node: ProjectNode) {
    if (!token || !projectId) return;
    setError(null);
    try {
      const { project: updated } = await updateProject(token, projectId, {
        mainNodeId: node.id,
      });
      setProject(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to set main file.");
    }
  }

  async function handleProjectSearch(e: FormEvent) {
    e.preventDefault();
    if (!token || !projectId || !searchQuery.trim()) return;
    setSearching(true);
    setSearchMessage(null);
    try {
      const res = await searchProject(
        token,
        projectId,
        searchQuery,
        caseSensitive,
      );
      setSearchMatches(res.matches);
      setSearchTruncated(res.truncated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setSearching(false);
    }
  }

  async function handleProjectReplaceAll() {
    if (!token || !projectId || !searchQuery.trim()) return;
    if (
      !window.confirm(
        `Replace all occurrences of "${searchQuery}" with "${replaceQuery}" across the project?`,
      )
    ) {
      return;
    }
    setSearching(true);
    setSearchMessage(null);
    try {
      const nodeVersions: Record<string, number> = {};
      for (const tab of tabsRef.current) {
        nodeVersions[tab.nodeId] = tab.version;
      }
      const res = await replaceInProject(token, projectId, {
        query: searchQuery,
        replacement: replaceQuery,
        caseSensitive,
        nodeVersions,
      });

      // Reload updated open tabs cleanly.
      for (const upd of res.updated) {
        const refreshed = await getNodeContent(token, projectId, upd.nodeId);
        const text = refreshed.content ?? "";
        setTabs((prev) =>
          prev.map((t) =>
            t.nodeId === upd.nodeId
              ? {
                  ...t,
                  content: text,
                  savedContent: text,
                  version: refreshed.node.version,
                  saveState: "saved",
                  conflict: null,
                }
              : t,
          ),
        );
      }

      const totalCount = res.updated.reduce(
        (acc, item) => acc + item.replacements,
        0,
      );
      setSearchMessage(
        `Replaced ${totalCount} match(es) across ${res.updated.length} file(s)` +
          (res.conflicted.length > 0
            ? `. Skipped ${res.conflicted.length} conflicted file(s).`
            : "."),
      );
      const rerun = await searchProject(
        token,
        projectId,
        searchQuery,
        caseSensitive,
      );
      setSearchMatches(rerun.matches);
      setSearchTruncated(rerun.truncated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Replace failed.");
    } finally {
      setSearching(false);
    }
  }

  const activeTab = tabs.find((t) => t.nodeId === activeTabId) ?? null;
  const activeOutline = useMemo(
    () => (activeTab ? parseLatexOutline(activeTab.content) : []),
    [activeTab],
  );
  const conflictTab = tabs.find((t) => t.conflict !== null) ?? null;

  if (loading || pageLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400">
        Loading workspace...
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/dashboard"
            title="Back to projects"
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <BrandLogo variant="compact" className="hidden sm:inline-flex" />
            <ArrowLeft className="h-3.5 w-3.5 text-slate-500 sm:hidden" aria-hidden="true" />
          </Link>
          <span className="text-slate-300 dark:text-slate-700">/</span>
          <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {project?.name ?? "Project"}
          </h1>
          {activeTab && (
            <span className="hidden w-[76px] shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-center text-[11px] font-medium text-slate-600 lg:inline-block dark:bg-slate-800 dark:text-slate-300">
              {activeTab.saveState === "saved" && "Saved"}
              {activeTab.saveState === "unsaved" && "Unsaved"}
              {activeTab.saveState === "saving" && "Saving…"}
              {activeTab.saveState === "retrying" && "Offline"}
              {activeTab.saveState === "conflict" && "Conflict"}
            </span>
          )}
        </div>

        {/* Independent Window Toggles */}
        <div
          role="group"
          aria-label="Toggle workspace windows"
          className="hidden shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 md:flex dark:border-slate-700 dark:bg-slate-950"
        >
          {(
            [
              ["showFiles", "Files", PanelLeft],
              ["showCode", "Code", Code2],
              ["showOutput", "Output", BookOpen],
              ["showAi", "AI", Sparkles],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = layout[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => updateLayout({ [key]: !active })}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-cyan-300"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickOpen(true)}
            title="Quick file switcher (Ctrl/Cmd+P)"
            className="hidden shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 md:inline-flex dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            Quick open
          </button>

          <button
            type="button"
            aria-pressed={autoCompile}
            onClick={() => {
              const next = !autoCompile;
              setAutoCompile(next);
              try {
                window.localStorage.setItem("lextera.autoCompile.v1", String(next));
              } catch {
                // ignore
              }
              if (next) scheduleAutoCompile();
              else if (autoCompileTimerRef.current) {
                clearTimeout(autoCompileTimerRef.current);
                setAutoCompilePending(false);
              }
            }}
            title="Automatically compile a draft PDF after edits stop"
            className={`inline-flex h-8 w-[84px] shrink-0 items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-medium transition ${
              autoCompile
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
            }`}
          >
            <Zap
              className={`h-3.5 w-3.5 shrink-0 ${
                autoCompile
                  ? autoCompilePending || isCompiling
                    ? "animate-pulse fill-emerald-500 text-emerald-500"
                    : "fill-emerald-500 text-emerald-500"
                  : ""
              }`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">
              {autoCompile ? "Auto" : "Auto off"}
            </span>
          </button>

          {isCompiling ? (
            <button
              type="button"
              onClick={() => void handleCancelCompile()}
              className="inline-flex h-8 w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-md bg-red-600 px-3 text-xs font-medium text-white transition hover:bg-red-500"
            >
              <Square className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCompile("full", false)}
              title="Full Compile (Ctrl/Cmd+Enter)"
              className="inline-flex h-8 w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-medium text-white transition hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Compile
            </button>
          )}

          {token && project && (
            <button
              type="button"
              onClick={() =>
                void exportProjectZip(token, project.id, project.name).catch(
                  (err) =>
                    setError(
                      err instanceof Error ? err.message : "Export failed.",
                    ),
                )
              }
              aria-label="Export project as ZIP"
              title="Export ZIP"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <div className="shrink-0">
            <ThemeToggle />
          </div>
        </div>
      </header>

      {(error || statusNotice) && (
        <div
          role={error ? "alert" : "status"}
          className={`flex items-center justify-between border-b px-4 py-1.5 text-xs ${
            error
              ? "border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
              : "border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-200"
          }`}
        >
          <span>{error ?? statusNotice}</span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStatusNotice(null);
            }}
            aria-label="Dismiss message"
            className="underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Independent Multi-Window IDE Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar Window */}
        {layout.showFiles && (
          <>
        <aside
          style={{ width: layout.leftWidth }}
          className="flex shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
        >
          <div
            role="tablist"
            aria-label="Left workspace sidebar"
            className="flex border-b border-slate-200 text-xs font-medium dark:border-slate-800"
          >
            {(
              [
                ["explorer", "Files", Folder],
                ["outline", "Outline", ListTree],
                ["search", "Search", Search],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={leftTab === id}
                onClick={() => setLeftTab(id)}
                className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2.5 transition ${
                  leftTab === id
                    ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
                    : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {leftTab === "explorer" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5 dark:border-slate-800">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Project Tree
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    aria-label="New file"
                    title="New file"
                    onClick={() => void handleCreateNode("file")}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FilePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="New folder"
                    title="New folder"
                    onClick={() => void handleCreateNode("folder")}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <ul className="flex-1 overflow-y-auto p-1.5 text-xs">
                {nodes.map((node) => {
                  const isMain = project?.mainNodeId === node.id;
                  const isActive = activeTabId === node.id;
                  return (
                    <li
                      key={node.id}
                      className={`group flex items-center justify-between rounded-md px-2 py-1.5 ${
                        isActive
                          ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200"
                          : "hover:bg-slate-100 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={
                          node.kind === "folder" || node.contentType === "binary"
                        }
                        onClick={() => void openNodeTab(node.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {node.kind === "folder" ? (
                          <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate font-mono">{node.path}</span>
                        {isMain && (
                          <Star
                            className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400"
                            aria-label="Main file"
                          />
                        )}
                      </button>
                      <div className="hidden items-center gap-0.5 group-hover:flex">
                        {node.kind === "file" &&
                          node.contentType === "text" &&
                          !isMain && (
                            <button
                              type="button"
                              title="Set as main file"
                              aria-label={`Set ${node.path} as main file`}
                              onClick={() => void handleSetMain(node)}
                              className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
                            >
                              <Star className="h-3 w-3" />
                            </button>
                          )}
                        <button
                          type="button"
                          title="Rename"
                          aria-label={`Rename ${node.path}`}
                          onClick={() => void handleRenameNode(node)}
                          className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          aria-label={`Delete ${node.path}`}
                          onClick={() => void handleDeleteNode(node)}
                          className="rounded p-1 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-500/20"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {leftTab === "outline" && (
            <div className="flex-1 overflow-y-auto p-2 text-xs">
              {!activeTab ? (
                <p className="p-3 text-slate-500">Open a .tex file to view its outline.</p>
              ) : activeOutline.length === 0 ? (
                <p className="p-3 text-slate-500">No sections or labels found in {activeTab.path}.</p>
              ) : (
                <ul className="space-y-0.5">
                  {activeOutline.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setJumpRequest({
                            nodeId: activeTab.nodeId,
                            line: item.line,
                            nonce: Date.now(),
                          })
                        }
                        style={{ paddingLeft: `${8 + Math.min(item.depth, 4) * 10}px` }}
                        className="flex w-full items-center justify-between gap-2 rounded-md py-1.5 pr-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span
                          className={`truncate ${
                            item.kind === "label"
                              ? "font-mono text-[11px] text-teal-600 dark:text-teal-400"
                              : "font-medium text-slate-800 dark:text-slate-200"
                          }`}
                        >
                          {item.kind === "label" ? `#${item.title}` : item.title}
                        </span>
                        <span className="shrink-0 text-[10px] text-slate-400">
                          L{item.line}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {leftTab === "search" && (
            <div className="flex min-h-0 flex-1 flex-col p-2.5 text-xs">
              <form onSubmit={handleProjectSearch} className="space-y-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search across project..."
                  aria-label="Search across project"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="text"
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  placeholder="Replace with..."
                  aria-label="Replace across project"
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={caseSensitive}
                    onChange={(e) => setCaseSensitive(e.target.checked)}
                  />
                  Match case
                </label>
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    disabled={searching}
                    className="flex-1 rounded-md bg-indigo-600 px-2.5 py-1.5 font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
                  >
                    {searching ? "Searching..." : "Search"}
                  </button>
                  <button
                    type="button"
                    disabled={searching || !searchQuery.trim()}
                    onClick={() => void handleProjectReplaceAll()}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Replace className="h-3 w-3" aria-hidden="true" />
                    Replace all
                  </button>
                </div>
              </form>

              {searchMessage && (
                <p className="mt-2 rounded-md bg-emerald-50 p-2 text-[11px] text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                  {searchMessage}
                </p>
              )}

              <ul className="mt-3 flex-1 space-y-1 overflow-y-auto">
                {searchMatches.map((m, idx) => (
                  <li key={`${m.nodeId}-${m.line}-${m.column}-${idx}`}>
                    <button
                      type="button"
                      onClick={() =>
                        void openNodeTab(m.nodeId, {
                          line: m.line,
                          column: m.column,
                        })
                      }
                      className="w-full rounded-md border border-slate-100 p-2 text-left hover:border-indigo-300 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/70"
                    >
                      <div className="flex justify-between font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                        <span className="truncate">{m.path}</span>
                        <span>
                          {m.line}:{m.column}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {m.lineText}
                      </p>
                    </button>
                  </li>
                ))}
                {searchTruncated && (
                  <li className="p-2 text-center text-[11px] text-slate-400">
                    Showing first 200 matches.
                  </li>
                )}
              </ul>
            </div>
          )}
        </aside>

        {/* Left Resizer */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left sidebar"
          tabIndex={0}
          onMouseDown={(e) => startHorizontalResize("left", e)}
          className="w-1 shrink-0 cursor-col-resize bg-transparent transition hover:bg-indigo-500/60"
        />
          </>
        )}

        {/* Center Code Editor + Bottom Logs Window */}
        {layout.showCode && (
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Open File Tabs */}
          <div
            role="tablist"
            aria-label="Open editor tabs"
            className="flex h-9 shrink-0 items-center overflow-x-auto border-b border-slate-200 bg-slate-50 px-1 dark:border-slate-800 dark:bg-slate-900/70"
          >
            {tabs.map((tab) => {
              const isDirty = tab.content !== tab.savedContent;
              const isActive = tab.nodeId === activeTabId;
              return (
                <div
                  key={tab.nodeId}
                  onMouseDown={(e) => {
                    if (e.button === 1) closeTab(tab.nodeId);
                  }}
                  className={`flex h-full shrink-0 items-center gap-1.5 border-r border-slate-200 px-3 text-xs dark:border-slate-800 ${
                    isActive
                      ? "bg-white font-medium text-slate-900 dark:bg-slate-950 dark:text-white"
                      : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <button
                    role="tab"
                    type="button"
                    aria-selected={isActive}
                    onClick={() => setActiveTabId(tab.nodeId)}
                    className="flex items-center gap-1.5 font-mono"
                  >
                    {isDirty && (
                      <span
                        className="h-2 w-2 rounded-full bg-indigo-500"
                        aria-label="Unsaved changes"
                      />
                    )}
                    <span>{tab.path.split("/").pop()}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${tab.path}`}
                    onClick={() => closeTab(tab.nodeId)}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Monaco Editor */}
          <div className="relative min-h-0 flex-1 bg-white dark:bg-slate-950">
            {activeTab ? (
              <LatexEditorPane
                nodeId={activeTab.nodeId}
                filePath={activeTab.path}
                value={activeTab.content}
                theme={theme}
                labelsRef={labelsRef}
                bibKeysRef={bibKeysRef}
                jumpRequest={jumpRequest}
                onChange={(next) => handleEditorChange(activeTab.nodeId, next)}
                onSaveShortcut={() => void performSave(activeTab.nodeId)}
                onCompileShortcut={() => void handleCompile()}
                onQuickOpenShortcut={() => setQuickOpen(true)}
                onProjectSearchShortcut={() => setLeftTab("search")}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-slate-500">
                <p>No file open.</p>
                <button
                  type="button"
                  onClick={() => setQuickOpen(true)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Open a file (Ctrl/Cmd+P)
                </button>
              </div>
            )}
          </div>

          {/* Logs Resizer */}
          {layout.logsOpen && (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize logs panel"
              tabIndex={0}
              onMouseDown={startLogsResize}
              className="h-1 cursor-row-resize bg-transparent transition hover:bg-indigo-500/60"
            />
          )}

          {/* Collapsible Bottom Logs Panel */}
          <section
            aria-label="Compilation logs"
            style={{ height: layout.logsOpen ? layout.logsHeight : 32 }}
            className="flex shrink-0 flex-col border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex h-8 shrink-0 items-center justify-between px-3 text-xs">
              <button
                type="button"
                onClick={() => updateLayout({ logsOpen: !layout.logsOpen })}
                className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                Logs &amp; Diagnostics
                {compileJob && compileJob.diagnostics.length > 0 && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {compileJob.diagnostics.length}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2">
                {layout.logsOpen && (
                  <div className="flex items-center gap-1 text-[11px]">
                    {(["all", "error", "warning", "raw"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setLogFilter(f)}
                        className={`rounded px-2 py-0.5 capitalize ${
                          logFilter === f
                            ? "bg-indigo-100 font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                            : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  aria-label={layout.logsOpen ? "Collapse logs" : "Expand logs"}
                  onClick={() => updateLayout({ logsOpen: !layout.logsOpen })}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  {layout.logsOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {layout.logsOpen && (
              <div className="flex-1 overflow-y-auto border-t border-slate-100 px-3 py-2 font-mono text-xs dark:border-slate-800">
                {logFilter === "raw" ? (
                  <pre className="whitespace-pre-wrap text-[11px] text-slate-600 dark:text-slate-300">
                    {rawLog || "No compiler output recorded yet."}
                  </pre>
                ) : !compileJob || compileJob.diagnostics.length === 0 ? (
                  <p className="text-slate-500">
                    {compileJob?.status === "success"
                      ? `Compiled cleanly in ${compileJob.durationMs ?? 0}ms.`
                      : "No diagnostics yet. Click Compile (Ctrl/Cmd+Enter) to build."}
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {compileJob.diagnostics
                      .filter(
                        (d) => logFilter === "all" || d.severity === logFilter,
                      )
                      .map((diag, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-1 rounded px-1 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              jumpToDiagnostic(diag.file, diag.line)
                            }
                            className="flex min-w-0 flex-1 items-start gap-2 px-1 py-0.5 text-left"
                          >
                            {diag.severity === "error" ? (
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500" />
                            ) : (
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="text-slate-800 dark:text-slate-200">
                                {diag.message}
                              </span>
                              {diag.missingPackage && (
                                <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-700 dark:bg-red-500/20 dark:text-red-300">
                                  Missing: {diag.missingPackage}
                                </span>
                              )}
                            </span>
                            {(diag.file || diag.line) && (
                              <span className="shrink-0 text-[10px] text-indigo-600 dark:text-indigo-400">
                                {diag.file ?? "main.tex"}
                                {diag.line ? `:${diag.line}` : ""}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            title="Explain error with AI"
                            onClick={() => {
                              updateLayout({ showAi: true });
                              setAiPromptRequest({
                                prompt: `Diagnose this LaTeX ${diag.severity} (${diag.file ?? "main.tex"}${diag.line ? `:${diag.line}` : ""}): ${diag.message}`,
                                nonce: Date.now(),
                              });
                            }}
                            className="shrink-0 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 hover:bg-indigo-100 dark:text-indigo-400 dark:hover:bg-indigo-500/20"
                          >
                            <Sparkles className="h-3 w-3" />
                            Explain
                          </button>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
        )}

        {/* Independent OUTPUT Window (Document / PDF) */}
        {layout.showOutput && (
          <>
            {layout.showCode && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize output window"
                tabIndex={0}
                onMouseDown={(e) => startHorizontalResize("output", e)}
                className="w-1 shrink-0 cursor-col-resize bg-transparent transition hover:bg-cyan-500/60"
              />
            )}
            <section
              aria-label="Output window"
              style={
                layout.showCode ? { width: layout.outputWidth } : undefined
              }
              className={`flex min-w-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
                layout.showCode ? "shrink-0" : "flex-1"
              }`}
            >
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200 px-2 text-xs font-medium dark:border-slate-800">
                <div role="tablist" aria-label="Output view" className="flex items-center gap-1">
                  <button
                    role="tab"
                    type="button"
                    aria-selected={outputTab === "document"}
                    onClick={() => setOutputTab("document")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                      outputTab === "document"
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                        : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Document
                  </button>
                  <button
                    role="tab"
                    type="button"
                    aria-selected={outputTab === "pdf"}
                    onClick={() => setOutputTab("pdf")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                      outputTab === "pdf"
                        ? "bg-cyan-50 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300"
                        : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    PDF
                  </button>
                </div>
                <button
                  type="button"
                  aria-label="Close output window"
                  title="Hide Output window"
                  onClick={() => updateLayout({ showOutput: false })}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div
                className={`min-h-0 flex-1 flex-col ${
                  outputTab === "document" ? "flex" : "hidden"
                }`}
              >
                {activeTab && !activeTab.path.toLowerCase().endsWith(".bib") ? (
                  <VisualDocumentPane
                    source={activeTab.content}
                    filePath={activeTab.path}
                    onSourceChange={(next) =>
                      handleEditorChange(activeTab.nodeId, next)
                    }
                    onAskAi={(prompt) => {
                      updateLayout({ showAi: true });
                      setAiPromptRequest({ prompt, nonce: Date.now() });
                    }}
                  />
                ) : (
                  <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-slate-500">
                    Open a <code className="mx-1 font-mono">.tex</code> file to edit it visually with live LaTeX sync.
                  </div>
                )}
              </div>

              <div
                className={`min-h-0 flex-1 flex-col ${
                  outputTab === "pdf" ? "flex" : "hidden"
                }`}
              >
                <PdfPreviewPane
                  job={compileJob}
                  pdfBytes={pdfBytes}
                  compiling={isCompiling}
                  onDownloadPdf={handleDownloadPdf}
                />
              </div>
            </section>
          </>
        )}

        {/* Independent AI ASSISTANT Window */}
        {layout.showAi && (
          <>
            {(layout.showCode || layout.showOutput) && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize AI assistant window"
                tabIndex={0}
                onMouseDown={(e) => startHorizontalResize("ai", e)}
                className="w-1 shrink-0 cursor-col-resize bg-transparent transition hover:bg-purple-500/60"
              />
            )}
            <aside
              aria-label="AI Assistant window"
              style={
                layout.showCode || layout.showOutput
                  ? { width: layout.aiWidth }
                  : undefined
              }
              className={`flex min-w-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
                layout.showCode || layout.showOutput ? "shrink-0" : "flex-1"
              }`}
            >
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200 px-3 text-xs font-semibold dark:border-slate-800">
                <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                  <Sparkles className="h-3.5 w-3.5 text-purple-500" aria-hidden="true" />
                  AI Assistant
                </span>
                <button
                  type="button"
                  aria-label="Close AI assistant window"
                  title="Hide AI Assistant window"
                  onClick={() => updateLayout({ showAi: false })}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <AiAssistantPane
                projectId={projectId}
                activeFilePath={activeTab?.path}
                externalPrompt={aiPromptRequest}
                onProposalAccepted={async ({ nodeId, compileJob: nextJob }) => {
                  if (token) {
                    const data = await getProjectDetail(token, projectId).catch(
                      () => null,
                    );
                    if (data) {
                      setProject(data.project);
                      setNodes(data.nodes);
                      const liveIds = new Set(data.nodes.map((n) => n.id));
                      setTabs((prev) =>
                        prev.filter((t) => liveIds.has(t.nodeId)),
                      );
                    }
                    if (nodeId) {
                      const refreshed = await getNodeContent(
                        token,
                        projectId,
                        nodeId,
                      ).catch(() => null);
                      if (refreshed && refreshed.node.contentType === "text") {
                        const text = refreshed.content ?? "";
                        setTabs((prev) =>
                          prev.some((t) => t.nodeId === nodeId)
                            ? prev.map((t) =>
                                t.nodeId === nodeId
                                  ? {
                                      ...t,
                                      path: refreshed.node.path,
                                      content: text,
                                      savedContent: text,
                                      version: refreshed.node.version,
                                      saveState: "saved",
                                      conflict: null,
                                    }
                                  : t,
                              )
                            : prev,
                        );
                      }
                    }
                  }
                  if (nextJob) {
                    setCompileJob(nextJob);
                    setRawLog("");
                    void watchCompileJob(nextJob.id);
                  }
                }}
              />
            </aside>
          </>
        )}

        {/* Fallback if every window is toggled off */}
        {!layout.showFiles && !layout.showCode && !layout.showOutput && !layout.showAi && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-xs text-slate-500">
            <p>All workspace windows are hidden.</p>
            <button
              type="button"
              onClick={() => updateLayout(DEFAULT_LAYOUT)}
              className="rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500"
            >
              Reset layout
            </button>
          </div>
        )}
      </div>

      {/* Quick File Switcher (Ctrl/Cmd+P) */}
      <QuickSwitcher
        open={quickOpen}
        nodes={nodes}
        onClose={() => setQuickOpen(false)}
        onSelect={(nodeId) => void openNodeTab(nodeId)}
      />

      {/* Conflict Resolution Modal */}
      {conflictTab && conflictTab.conflict && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-amber-300 bg-white p-6 shadow-xl dark:border-amber-500/40 dark:bg-slate-900">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Save conflict in{" "}
              <code className="font-mono text-base">{conflictTab.path}</code>
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Server is at v{conflictTab.conflict.currentVersion}, your tab was
              based on v{conflictTab.version}. Choose which version to keep:
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-medium text-slate-500">
                  Server version (v{conflictTab.conflict.currentVersion})
                </p>
                <pre className="h-44 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-xs dark:border-slate-800 dark:bg-slate-950">
                  {conflictTab.conflict.currentContent}
                </pre>
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-slate-500">
                  Your local edits
                </p>
                <pre className="h-44 overflow-auto rounded-lg border border-indigo-200 bg-indigo-50/40 p-2 font-mono text-xs dark:border-indigo-500/30 dark:bg-indigo-500/10">
                  {conflictTab.content}
                </pre>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const serverText = conflictTab.conflict!.currentContent;
                  const serverVer = conflictTab.conflict!.currentVersion;
                  setTabs((prev) =>
                    prev.map((t) =>
                      t.nodeId === conflictTab.nodeId
                        ? {
                            ...t,
                            content: serverText,
                            savedContent: serverText,
                            version: serverVer,
                            saveState: "saved",
                            conflict: null,
                          }
                        : t,
                    ),
                  );
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Accept server
              </button>
              <button
                type="button"
                onClick={() => void performSave(conflictTab.nodeId, true)}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500"
              >
                Keep mine (overwrite)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
