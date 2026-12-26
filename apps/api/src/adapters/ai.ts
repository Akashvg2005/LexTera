import type {
  AiGenerateRequest,
  AiGenerateResponse,
  AiProviderAdapter,
} from "@lextera/shared";

/**
 * Phase 0/5 deterministic stub provider behind the provider-independent adapter
 * interface. Produces helpful, grounded LaTeX responses without calling any
 * external API when no provider key is configured.
 */
export class StubAiProviderAdapter implements AiProviderAdapter {
  readonly providerName = "stub";

  async generate(request: AiGenerateRequest): Promise<AiGenerateResponse> {
    const start = performance.now();
    const prompt = request.messages.at(-1)?.content ?? "";
    const text = buildStubReply(prompt, request.systemPrompt);
    const inputChars =
      request.systemPrompt.length +
      request.messages.reduce((sum, m) => sum + m.content.length, 0);

    return {
      provider: this.providerName,
      model: request.model,
      text,
      inputTokens: Math.ceil(inputChars / 4),
      outputTokens: Math.ceil(text.length / 4),
      latencyMs: Math.round(performance.now() - start),
    };
  }

  async *stream(
    request: AiGenerateRequest,
    signal?: AbortSignal,
  ): AsyncIterable<
    | { type: "delta"; text: string }
    | { type: "done"; response: AiGenerateResponse }
  > {
    const response = await this.generate(request);
    const chunks = response.text.match(/.{1,48}(\s|$)|\S+/g) ?? [response.text];
    for (const chunk of chunks) {
      if (signal?.aborted) return;
      yield { type: "delta", text: chunk };
      await new Promise((r) => setTimeout(r, 10));
    }
    yield { type: "done", response };
  }
}

/**
 * Server-side OpenAI-compatible HTTP adapter (works with OpenAI, Gemini OpenAI
 * compatibility endpoint, Groq, etc.). API keys never leave the backend (PRD §8).
 */
export class OpenAiCompatibleAdapter implements AiProviderAdapter {
  readonly providerName: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(options: {
    providerName: string;
    baseUrl: string;
    apiKey: string;
  }) {
    this.providerName = options.providerName;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateResponse> {
    const start = performance.now();
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxOutputTokens,
        messages: [
          { role: "system", content: request.systemPrompt },
          ...request.messages,
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `AI provider '${this.providerName}' returned HTTP ${res.status}: ${errText.slice(0, 200)}`,
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    const inputTokens =
      data.usage?.prompt_tokens ??
      Math.ceil(
        (request.systemPrompt.length +
          request.messages.reduce((a, m) => a + m.content.length, 0)) /
          4,
      );
    const outputTokens =
      data.usage?.completion_tokens ?? Math.ceil(text.length / 4);

    return {
      provider: this.providerName,
      model: request.model,
      text,
      inputTokens,
      outputTokens,
      latencyMs: Math.round(performance.now() - start),
    };
  }

  async *stream(
    request: AiGenerateRequest,
    signal?: AbortSignal,
  ): AsyncIterable<
    | { type: "delta"; text: string }
    | { type: "done"; response: AiGenerateResponse }
  > {
    const start = performance.now();
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxOutputTokens,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: "system", content: request.systemPrompt },
          ...request.messages,
        ],
      }),
      signal,
    });

    if (!res.ok || !res.body) {
      const fallback = await this.generate(request);
      yield { type: "delta", text: fallback.text };
      yield { type: "done", response: fallback };
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    let promptTokens = 0;
    let completionTokens = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            yield { type: "delta", text: delta };
          }
          if (parsed.usage?.prompt_tokens) {
            promptTokens = parsed.usage.prompt_tokens;
          }
          if (parsed.usage?.completion_tokens) {
            completionTokens = parsed.usage.completion_tokens;
          }
        } catch {
          // Skip malformed SSE chunks.
        }
      }
    }

    yield {
      type: "done",
      response: {
        provider: this.providerName,
        model: request.model,
        text: fullText,
        inputTokens:
          promptTokens ||
          Math.ceil(
            (request.systemPrompt.length +
              request.messages.reduce((a, m) => a + m.content.length, 0)) /
              4,
          ),
        outputTokens: completionTokens || Math.ceil(fullText.length / 4),
        latencyMs: Math.round(performance.now() - start),
      },
    };
  }
}

function buildStubReply(prompt: string, systemPrompt: string): string {
  const lower = prompt.toLowerCase();
  if (lower.includes("table")) {
    return [
      "Here is a clean LaTeX table template you can paste into your document:",
      "",
      "```latex",
      "\\begin{table}[htbp]",
      "  \\centering",
      "  \\caption{Summary of results}",
      "  \\label{tab:results}",
      "  \\begin{tabular}{lcc}",
      "    \\hline",
      "    Method & Accuracy (\\%) & Runtime (s) \\\\",
      "    \\hline",
      "    Baseline & 84.2 & 12.1 \\\\",
      "    Proposed & 91.7 & 9.4 \\\\",
      "    \\hline",
      "  \\end{tabular}",
      "\\end{table}",
      "```",
      "",
      "_Note: Running with the local `stub` AI provider. Set `AI_MODE=openai-compatible` and `AI_API_KEY` on the API server to connect a live model._",
    ].join("\n");
  }
  if (lower.includes("equation") || lower.includes("formula")) {
    return [
      "Here is an aligned equation environment example:",
      "",
      "```latex",
      "\\begin{align}",
      "  \\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\label{eq:gauss} \\\\",
      "  \\nabla \\times \\mathbf{B} &= \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t} \\label{eq:ampere}",
      "\\end{align}",
      "```",
      "",
      "_Running with the local `stub` AI provider._",
    ].join("\n");
  }
  if (lower.includes("error") || lower.includes("compile") || lower.includes("diagnos")) {
    const hasLog = systemPrompt.includes("Latest compile status:");
    return [
      hasLog
        ? "I reviewed your latest compile diagnostics in the context above."
        : "I don't see a failed compile log yet — click Compile first so I can inspect the exact diagnostics.",
      "",
      "Common quick checks:",
      "1. Confirm every `\\begin{env}` has a matching `\\end{env}`.",
      "2. Verify referenced packages are in the supported Tectonic bundle.",
      "3. Check for unescaped `%`, `&`, `_`, or `#` outside math mode.",
      "",
      "_Note: Running with the local `stub` AI provider. Phase 6 adds reviewable diff proposals with post-accept compile checks._",
    ].join("\n");
  }
  return [
    `I read the selected project context and received your request: "${prompt.slice(0, 140)}".`,
    "",
    "No files were modified (Phase 5 is read-only; reviewable edit diffs arrive in Phase 6).",
    "",
    "_Note: Configure `AI_MODE=openai-compatible`, `AI_BASE_URL`, and `AI_API_KEY` on `apps/api` to connect a live model provider._",
  ].join("\n");
}
