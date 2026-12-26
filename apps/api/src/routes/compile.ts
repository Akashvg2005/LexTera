import {
  isTerminalCompileStatus,
  TriggerCompileSchema,
} from "@lextera/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { CompileService } from "../services/compile-service.js";

export interface CompileRoutesDeps {
  compile: CompileService;
  requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

export async function registerCompileRoutes(
  app: FastifyInstance,
  deps: CompileRoutesDeps,
): Promise<void> {
  // Trigger async compile; returns jobId immediately (PRD §7.4).
  // Supports `{ mode: "draft" | "full" }` — draft uses single-pass for auto-compile.
  app.post<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/compile",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = TriggerCompileSchema.safeParse(request.body ?? {});
      const mode = parsed.success ? parsed.data.mode : "full";
      const job = await deps.compile.enqueueCompile(
        request.currentUser!.id,
        request.params.projectId,
        mode,
      );
      return reply.status(202).send({ requestId: request.id, jobId: job.id, job });
    },
  );

  // Get latest compile job for a project.
  app.get<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/compile/latest",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const result = await deps.compile.getLatestJobWithUrls(
        request.currentUser!.id,
        request.params.projectId,
      );
      return { requestId: request.id, ...result };
    },
  );

  // Get specific compile job.
  app.get<{ Params: { projectId: string; jobId: string } }>(
    "/v1/projects/:projectId/compile/:jobId",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const result = await deps.compile.getJobWithUrls(
        request.currentUser!.id,
        request.params.projectId,
        request.params.jobId,
      );
      return { requestId: request.id, ...result };
    },
  );

  // Cancel running compile job.
  app.post<{ Params: { projectId: string; jobId: string } }>(
    "/v1/projects/:projectId/compile/:jobId/cancel",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const job = await deps.compile.cancelCompile(
        request.currentUser!.id,
        request.params.projectId,
        request.params.jobId,
      );
      return { requestId: request.id, job };
    },
  );

  // Authz-gated PDF artifact stream (supports PDF.js rendering without CORS issues).
  app.get<{ Params: { projectId: string; jobId: string } }>(
    "/v1/projects/:projectId/compile/:jobId/pdf",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const pdfBuffer = await deps.compile.getJobPdfBuffer(
        request.currentUser!.id,
        request.params.projectId,
        request.params.jobId,
      );
      return reply
        .header("content-type", "application/pdf")
        .header("cache-control", "private, max-age=300")
        .send(pdfBuffer);
    },
  );

  // Raw compiler log text.
  app.get<{ Params: { projectId: string; jobId: string } }>(
    "/v1/projects/:projectId/compile/:jobId/log",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const logText = await deps.compile.getJobLogText(
        request.currentUser!.id,
        request.params.projectId,
        request.params.jobId,
      );
      return reply
        .header("content-type", "text/plain; charset=utf-8")
        .send(logText);
    },
  );

  // SSE stream of compile job status transitions until terminal state.
  app.get<{ Params: { projectId: string; jobId: string } }>(
    "/v1/projects/:projectId/compile/:jobId/events",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const { job } = await deps.compile.getJobWithUrls(
        request.currentUser!.id,
        request.params.projectId,
        request.params.jobId,
      );

      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Request-Id": request.id,
      });

      const sendEvent = (payload: unknown) => {
        reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      sendEvent({ job });
      if (isTerminalCompileStatus(job.status)) {
        reply.raw.end();
        return;
      }

      const unsubscribe = deps.compile.subscribeToJob(job.id, (updated) => {
        sendEvent({ job: updated });
        if (isTerminalCompileStatus(updated.status)) {
          unsubscribe();
          reply.raw.end();
        }
      });

      request.raw.on("close", () => {
        unsubscribe();
      });
    },
  );
}
