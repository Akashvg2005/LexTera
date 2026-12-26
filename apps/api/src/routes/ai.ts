import {
  AcceptProposalSchema,
  AiChatRequestSchema,
  type AiProviderAdapter,
} from "@lextera/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AiRepository } from "../repositories/ai-repository.js";
import type { CompileJobRepository } from "../repositories/compile-repository.js";
import {
  HttpDomainError,
  type ProjectRepository,
} from "../repositories/project-repository.js";
import { extractAndPersistProposals } from "../services/ai-proposals.js";
import type { AiRateLimiter } from "../services/ai-rate-limiter.js";
import {
  buildSelectiveAiContext,
  ProjectAiTools,
} from "../services/ai-tools.js";
import type { CompileService } from "../services/compile-service.js";

export interface AiRoutesDeps {
  ai: AiProviderAdapter;
  aiRepo: AiRepository;
  projects: ProjectRepository;
  compileJobs: CompileJobRepository;
  compile: CompileService;
  rateLimiter: AiRateLimiter;
  defaultModel: string;
  maxOutputTokens: number;
  monthlyLimitTokens: number;
  requestsPerMinuteLimit: number;
  requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

export async function registerAiRoutes(
  app: FastifyInstance,
  deps: AiRoutesDeps,
): Promise<void> {
  // Usage summary for current UTC month (PRD §8)
  app.get(
    "/v1/ai/usage",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const usage = await deps.aiRepo.getUsageSummary(
        request.currentUser!.id,
        deps.monthlyLimitTokens,
        deps.requestsPerMinuteLimit,
      );
      return { requestId: request.id, usage };
    },
  );

  // List project conversations for current user
  app.get<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/ai/conversations",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      await deps.projects.getProject(userId, request.params.projectId);
      const conversations = await deps.aiRepo.listConversations(
        request.params.projectId,
        userId,
      );
      return { requestId: request.id, conversations };
    },
  );

  // List messages in a conversation
  app.get<{ Params: { projectId: string; conversationId: string } }>(
    "/v1/projects/:projectId/ai/conversations/:conversationId/messages",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      await deps.projects.getProject(userId, request.params.projectId);
      const conv = await deps.aiRepo.getConversation(
        request.params.conversationId,
        request.params.projectId,
        userId,
      );
      if (!conv) {
        throw new HttpDomainError(404, "not_found", "Conversation not found.");
      }
      const messages = await deps.aiRepo.listMessages(conv.id, 100);
      return { requestId: request.id, conversation: conv, messages };
    },
  );

  // Streaming AI chat (SSE) with controlled read-only tools & metering (PRD §7.5, §8)
  app.post<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/ai/chat",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const projectId = request.params.projectId;

      // Verify project access BEFORE checking rate limit / quota or reading context.
      await deps.projects.getProject(userId, projectId);

      const parsed = AiChatRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid AI chat request.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }

      // Per-minute rate limit
      const limitCheck = deps.rateLimiter.consume(userId);
      if (!limitCheck.allowed) {
        return reply
          .header("retry-after", String(limitCheck.retryAfterSeconds))
          .status(429)
          .send({
            error: "rate_limited",
            message: `Too many AI requests. Retry in ${limitCheck.retryAfterSeconds}s.`,
            retryAfterSeconds: limitCheck.retryAfterSeconds,
            requestId: request.id,
          });
      }

      // Monthly token safety ceiling
      const usageBefore = await deps.aiRepo.getUsageSummary(
        userId,
        deps.monthlyLimitTokens,
        deps.requestsPerMinuteLimit,
      );
      if (usageBefore.totalTokens >= deps.monthlyLimitTokens) {
        return reply.status(429).send({
          error: "quota_exceeded",
          message: "Monthly AI token safety budget reached.",
          usage: usageBefore,
          requestId: request.id,
        });
      }

      // Resolve or create conversation
      let conversation = parsed.data.conversationId
        ? await deps.aiRepo.getConversation(
            parsed.data.conversationId,
            projectId,
            userId,
          )
        : null;
      if (parsed.data.conversationId && !conversation) {
        throw new HttpDomainError(404, "not_found", "Conversation not found.");
      }
      if (!conversation) {
        conversation = await deps.aiRepo.createConversation(
          projectId,
          userId,
          parsed.data.prompt.slice(0, 80),
        );
      }

      // Build selective bounded context via controlled backend tools
      const tools = new ProjectAiTools(
        userId,
        projectId,
        deps.projects,
        deps.compileJobs,
      );
      const context = await buildSelectiveAiContext({
        tools,
        activeFilePath: parsed.data.activeFilePath,
        activeFileSelection: parsed.data.activeFileSelection,
        includeCompileLog: parsed.data.includeCompileLog,
      });

      const history = await deps.aiRepo.listMessages(conversation.id, 12);
      await deps.aiRepo.addMessage({
        conversationId: conversation.id,
        role: "user",
        content: parsed.data.prompt,
        filesRead: [],
        compileJobId: context.compileJobId,
      });

      const model = parsed.data.model?.trim() || deps.defaultModel;
      const aiRequest = {
        model,
        systemPrompt: context.systemPrompt,
        messages: [
          ...history.map((m) => ({ role: m.role, content: m.content })),
          { role: "user" as const, content: parsed.data.prompt },
        ],
        maxOutputTokens: deps.maxOutputTokens,
      };

      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Request-Id": request.id,
      });

      const send = (event: string, payload: unknown) => {
        reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      send("meta", {
        conversationId: conversation.id,
        filesRead: context.filesRead,
        provider: deps.ai.providerName,
        model,
      });

      const controller = new AbortController();
      request.raw.on("close", () => controller.abort());

      const start = performance.now();
      let fullText = "";

      try {
        let finalResponse: {
          provider: string;
          model: string;
          inputTokens: number;
          outputTokens: number;
          latencyMs: number;
        } | null = null;

        if (deps.ai.stream) {
          for await (const chunk of deps.ai.stream(aiRequest, controller.signal)) {
            if (chunk.type === "delta") {
              fullText += chunk.text;
              send("delta", { text: chunk.text });
            } else {
              finalResponse = chunk.response;
            }
          }
        } else {
          const generated = await deps.ai.generate(aiRequest);
          fullText = generated.text;
          send("delta", { text: generated.text });
          finalResponse = generated;
        }

        const assistantMessage = await deps.aiRepo.addMessage({
          conversationId: conversation.id,
          role: "assistant",
          content: fullText,
          filesRead: context.filesRead,
          compileJobId: context.compileJobId,
        });

        await deps.aiRepo.recordUsage({
          userId,
          projectId,
          messageId: assistantMessage.id,
          provider: finalResponse?.provider ?? deps.ai.providerName,
          model: finalResponse?.model ?? model,
          inputTokens: finalResponse?.inputTokens ?? 0,
          outputTokens: finalResponse?.outputTokens ?? 0,
          latencyMs:
            finalResponse?.latencyMs ?? Math.round(performance.now() - start),
          status: "ok",
        });

        const usageAfter = await deps.aiRepo.getUsageSummary(
          userId,
          deps.monthlyLimitTokens,
          deps.requestsPerMinuteLimit,
        );

        const proposals = await extractAndPersistProposals({
          assistantText: fullText,
          messageId: assistantMessage.id,
          userId,
          projectId,
          projects: deps.projects,
          aiRepo: deps.aiRepo,
        });

        send("done", {
          message: assistantMessage,
          proposals,
          usage: usageAfter,
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "AI generation failed.";
        await deps.aiRepo.recordUsage({
          userId,
          projectId,
          messageId: null,
          provider: deps.ai.providerName,
          model,
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: Math.round(performance.now() - start),
          status: "error",
        });
        send("error", { error: "ai_error", message: msg });
      } finally {
        reply.raw.end();
      }
    },
  );

  // Proposal acceptance analytics (PRD §11)
  app.get<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/ai/proposals/stats",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      await deps.projects.getProject(userId, request.params.projectId);
      const stats = await deps.aiRepo.getProposalStats(
        request.params.projectId,
        userId,
      );
      return { requestId: request.id, stats };
    },
  );

  // Accept structured proposal with version check, destructive gate & auto-compile (PRD §7.6)
  app.post<{ Params: { projectId: string; proposalId: string } }>(
    "/v1/projects/:projectId/ai/proposals/:proposalId/accept",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const userId = request.currentUser!.id;
      const { projectId, proposalId } = request.params;
      await deps.projects.getProject(userId, projectId);

      const parsed = AcceptProposalSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid accept payload.",
          requestId: request.id,
        });
      }

      const proposal = await deps.aiRepo.getProposalForProject(
        projectId,
        userId,
        proposalId,
      );
      if (!proposal) {
        throw new HttpDomainError(404, "not_found", "Proposal not found.");
      }
      if (proposal.status !== "pending") {
        throw new HttpDomainError(
          409,
          "already_resolved",
          `Proposal has already been marked '${proposal.status}'.`,
        );
      }
      if (proposal.isDestructive && !parsed.data.confirmDestructive) {
        throw new HttpDomainError(
          400,
          "confirmation_required",
          "Destructive proposal requires explicit confirmation before applying.",
        );
      }

      let updatedNodeId: string | null = proposal.nodeId;

      if (proposal.action === "edit") {
        if (!proposal.nodeId || proposal.proposedContent === null) {
          await deps.aiRepo.resolveProposal(proposal.id, "conflicted");
          throw new HttpDomainError(
            409,
            "proposal_conflict",
            "Target file is missing or proposal has no content.",
          );
        }
        const outcome = await deps.projects.saveNodeContent(
          userId,
          projectId,
          proposal.nodeId,
          {
            content: proposal.proposedContent,
            expectedVersion: proposal.expectedVersion,
          },
        );
        if (outcome.status === "conflict") {
          const conflicted = await deps.aiRepo.resolveProposal(
            proposal.id,
            "conflicted",
          );
          return reply.status(409).send({
            error: "proposal_conflict",
            message: `Cannot apply proposal: '${proposal.targetPath}' changed from v${proposal.expectedVersion} to v${outcome.node.version}.`,
            proposal: conflicted,
            currentVersion: outcome.node.version,
            requestId: request.id,
          });
        }
        updatedNodeId = outcome.node.id;
      } else if (proposal.action === "create") {
        const created = await deps.projects.createNode(userId, projectId, {
          path: proposal.targetPath,
          kind: "file",
          contentType: "text",
          content: proposal.proposedContent ?? "",
        });
        updatedNodeId = created.id;
      } else if (proposal.action === "delete") {
        if (!proposal.nodeId) {
          await deps.aiRepo.resolveProposal(proposal.id, "conflicted");
          throw new HttpDomainError(
            409,
            "proposal_conflict",
            "Target file no longer exists.",
          );
        }
        await deps.projects.softDeleteNode(userId, projectId, proposal.nodeId);
        updatedNodeId = null;
      }

      const accepted = await deps.aiRepo.resolveProposal(
        proposal.id,
        "accepted",
      );

      // PRD §7.6: Automatically compile after accepting so result is grounded.
      let compileJob = null;
      try {
        compileJob = await deps.compile.enqueueCompile(userId, projectId);
      } catch {
        // Surface null compileJob honestly if no main file exists; never fake success.
      }

      return {
        requestId: request.id,
        proposal: accepted,
        nodeId: updatedNodeId,
        compileJob,
      };
    },
  );

  // Reject structured proposal
  app.post<{ Params: { projectId: string; proposalId: string } }>(
    "/v1/projects/:projectId/ai/proposals/:proposalId/reject",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const { projectId, proposalId } = request.params;
      await deps.projects.getProject(userId, projectId);

      const proposal = await deps.aiRepo.getProposalForProject(
        projectId,
        userId,
        proposalId,
      );
      if (!proposal) {
        throw new HttpDomainError(404, "not_found", "Proposal not found.");
      }
      if (proposal.status !== "pending") {
        throw new HttpDomainError(
          409,
          "already_resolved",
          `Proposal has already been marked '${proposal.status}'.`,
        );
      }

      const rejected = await deps.aiRepo.resolveProposal(
        proposal.id,
        "rejected",
      );
      return { requestId: request.id, proposal: rejected };
    },
  );
}
