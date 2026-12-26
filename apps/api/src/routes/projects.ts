import { randomUUID } from "node:crypto";
import {
  CreateAssetUploadSchema,
  CreateNodeSchema,
  CreateProjectSchema,
  DEFAULT_LIMITS,
  normalizeProjectPath,
  ProjectReplaceSchema,
  RenameNodeSchema,
  SaveNodeContentSchema,
  UpdateProjectSchema,
  type ProjectSearchMatch,
  type StorageAdapter,
} from "@lextera/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  HttpDomainError,
  type BulkImportEntry,
  type ProjectRepository,
} from "../repositories/project-repository.js";
import {
  buildProjectZip,
  inspectAndExtractZip,
} from "../services/zip-service.js";

export interface ProjectRoutesDeps {
  projects: ProjectRepository;
  storage: StorageAdapter;
  requireAuth: (request: FastifyRequest, reply: import("fastify").FastifyReply) => Promise<void>;
}

export async function registerProjectRoutes(
  app: FastifyInstance,
  deps: ProjectRoutesDeps,
): Promise<void> {
  // Support raw binary ZIP uploads up to maxZipUploadBytes (50 MB default).
  app.addContentTypeParser(
    "application/zip",
    {
      parseAs: "buffer",
      bodyLimit: DEFAULT_LIMITS.maxZipUploadBytes,
    },
    (_req, body, done) => {
      done(null, body);
    },
  );
  app.addContentTypeParser(
    "application/x-zip-compressed",
    {
      parseAs: "buffer",
      bodyLimit: DEFAULT_LIMITS.maxZipUploadBytes,
    },
    (_req, body, done) => {
      done(null, body);
    },
  );

  // List projects
  app.get(
    "/v1/projects",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const list = await deps.projects.listProjects(request.currentUser!.id);
      return { requestId: request.id, projects: list };
    },
  );

  // Create project (optionally with starter main.tex)
  app.post(
    "/v1/projects",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = CreateProjectSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid project payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }
      const project = await deps.projects.createProject(
        request.currentUser!.id,
        parsed.data,
      );
      return reply.status(201).send({ requestId: request.id, project });
    },
  );

  // Hardened ZIP import (PRD §7.2, §10)
  app.post<{ Querystring: { name?: string } }>(
    "/v1/projects/import-zip",
    {
      preHandler: [deps.requireAuth],
      bodyLimit: DEFAULT_LIMITS.maxZipUploadBytes,
    },
    async (request, reply) => {
      const zipBuffer = request.body;
      if (!Buffer.isBuffer(zipBuffer)) {
        return reply.status(400).send({
          error: "invalid_content_type",
          message: "Expected raw application/zip request body.",
          requestId: request.id,
        });
      }

      const rawName = (request.query.name ?? "Imported Project").trim();
      const projectName = rawName.slice(0, 120) || "Imported Project";
      const extracted = inspectAndExtractZip(zipBuffer);

      const uploadedKeys: string[] = [];
      const importEntries: BulkImportEntry[] = [];
      const importBatchId = randomUUID();

      try {
        for (const entry of extracted.entries) {
          if (entry.kind === "folder") {
            importEntries.push({
              path: entry.path,
              kind: "folder",
              contentType: null,
              sizeBytes: 0,
            });
          } else if (entry.contentType === "text") {
            const textContent = entry.data.toString("utf8");
            importEntries.push({
              path: entry.path,
              kind: "file",
              contentType: "text",
              textContent,
              sizeBytes: entry.data.byteLength,
            });
          } else {
            const r2Key = `imports/${request.currentUser!.id}/${importBatchId}/${randomUUID()}`;
            await deps.storage.putObject(
              r2Key,
              entry.data,
              "application/octet-stream",
            );
            uploadedKeys.push(r2Key);
            importEntries.push({
              path: entry.path,
              kind: "file",
              contentType: "binary",
              r2Key,
              sizeBytes: entry.data.byteLength,
            });
          }
        }

        const result = await deps.projects.createImportedProject(
          request.currentUser!.id,
          projectName,
          importEntries,
          extracted.mainFilePath,
        );

        return reply.status(201).send({
          requestId: request.id,
          project: result.project,
          importedEntries: result.nodeCount,
          mainFilePath: extracted.mainFilePath,
        });
      } catch (err) {
        // Roll back any binary objects uploaded before failure.
        await Promise.allSettled(
          uploadedKeys.map((key) => deps.storage.deleteObject(key)),
        );
        throw err;
      }
    },
  );

  // Get single project + tree nodes
  app.get<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const userId = request.currentUser!.id;
      const { projectId } = request.params;
      const [project, nodes] = await Promise.all([
        deps.projects.getProject(userId, projectId),
        deps.projects.listNodes(userId, projectId),
      ]);
      return { requestId: request.id, project, nodes };
    },
  );

  // Rename / update main file / engine
  app.patch<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = UpdateProjectSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid project update payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }
      const project = await deps.projects.updateProject(
        request.currentUser!.id,
        request.params.projectId,
        parsed.data,
      );
      return { requestId: request.id, project };
    },
  );

  // Soft delete project
  app.delete<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      await deps.projects.softDeleteProject(
        request.currentUser!.id,
        request.params.projectId,
      );
      return reply.status(204).send();
    },
  );

  // Export project as standard LaTeX ZIP
  app.get<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/export-zip",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const { project, entries } = await deps.projects.getAllNodesForExport(
        request.currentUser!.id,
        request.params.projectId,
      );

      const zipEntries: Array<{
        path: string;
        kind: "file" | "folder";
        data: Buffer;
      }> = [];

      for (const item of entries) {
        if (item.node.kind === "folder") continue;
        if (item.node.contentType === "text") {
          zipEntries.push({
            path: item.node.path,
            kind: "file",
            data: Buffer.from(item.textContent ?? "", "utf8"),
          });
        } else if (item.r2Key) {
          const buf = await deps.storage.getObject(item.r2Key);
          zipEntries.push({
            path: item.node.path,
            kind: "file",
            data: buf,
          });
        }
      }

      const zipBuf = buildProjectZip(zipEntries);
      const safeFilename =
        project.name.replace(/[^a-zA-Z0-9._-]+/g, "_") || "lextera-project";

      return reply
        .header("content-type", "application/zip")
        .header(
          "content-disposition",
          `attachment; filename="${safeFilename}.zip"`,
        )
        .send(zipBuf);
    },
  );

  // Create file or folder
  app.post<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/nodes",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = CreateNodeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid node payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }
      try {
        const node = await deps.projects.createNode(
          request.currentUser!.id,
          request.params.projectId,
          parsed.data,
        );
        return reply.status(201).send({ requestId: request.id, node });
      } catch (err) {
        if (err instanceof HttpDomainError) throw err;
        throw new HttpDomainError(
          400,
          "invalid_path",
          err instanceof Error ? err.message : "Invalid file path.",
        );
      }
    },
  );

  // Mint short-lived presigned upload URL for binary asset (PRD §10)
  app.post<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/assets/upload-url",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = CreateAssetUploadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid asset upload payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }
      if (parsed.data.sizeBytes > DEFAULT_LIMITS.maxBinaryAssetBytes) {
        throw new HttpDomainError(
          413,
          "file_too_large",
          `Binary asset exceeds limit of ${DEFAULT_LIMITS.maxBinaryAssetBytes} bytes.`,
        );
      }

      const safePath = normalizeProjectPath(parsed.data.path);
      const r2Key = `projects/${request.params.projectId}/assets/${randomUUID()}`;
      const node = await deps.projects.createNode(
        request.currentUser!.id,
        request.params.projectId,
        {
          path: safePath,
          kind: "file",
          contentType: "binary",
          r2Key,
          sizeBytes: parsed.data.sizeBytes,
        },
      );

      const uploadUrl = await deps.storage.getSignedWriteUrl(
        r2Key,
        parsed.data.mimeType,
        DEFAULT_LIMITS.signedUrlTtlSeconds,
      );

      return reply.status(201).send({
        requestId: request.id,
        node,
        uploadUrl,
        expiresInSeconds: DEFAULT_LIMITS.signedUrlTtlSeconds,
      });
    },
  );

  // Read file content or short-lived signed download URL for binary asset
  app.get<{ Params: { projectId: string; nodeId: string } }>(
    "/v1/projects/:projectId/nodes/:nodeId/content",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const { node, content, r2Key } =
        await deps.projects.getNodeWithStorageKey(
          request.currentUser!.id,
          request.params.projectId,
          request.params.nodeId,
        );

      if (node.kind === "folder") {
        throw new HttpDomainError(400, "is_folder", "Cannot read folder content.");
      }

      if (node.contentType === "binary") {
        if (!r2Key) {
          throw new HttpDomainError(404, "asset_missing", "Asset storage key missing.");
        }
        const downloadUrl = await deps.storage.getSignedReadUrl(
          r2Key,
          DEFAULT_LIMITS.signedUrlTtlSeconds,
        );
        return {
          requestId: request.id,
          node,
          downloadUrl,
          expiresInSeconds: DEFAULT_LIMITS.signedUrlTtlSeconds,
        };
      }

      return { requestId: request.id, node, content: content ?? "" };
    },
  );

  // Conflict-safe autosave (PRD §7.2): optimistic version check -> 409 on stale write
  app.put<{ Params: { projectId: string; nodeId: string } }>(
    "/v1/projects/:projectId/nodes/:nodeId/content",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = SaveNodeContentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid save content payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }

      const outcome = await deps.projects.saveNodeContent(
        request.currentUser!.id,
        request.params.projectId,
        request.params.nodeId,
        parsed.data,
      );

      if (outcome.status === "conflict") {
        return reply.status(409).send({
          error: "version_conflict",
          message:
            "This file was modified elsewhere. Choose how to resolve the conflict.",
          currentVersion: outcome.node.version,
          currentContent: outcome.content,
          currentHash: outcome.node.contentHash,
          updatedAt: outcome.node.updatedAt,
          requestId: request.id,
        });
      }

      return { requestId: request.id, node: outcome.node };
    },
  );

  // Rename / move file or folder (descendants updated atomically)
  app.patch<{ Params: { projectId: string; nodeId: string } }>(
    "/v1/projects/:projectId/nodes/:nodeId",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = RenameNodeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid rename payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }
      try {
        const node = await deps.projects.renameNode(
          request.currentUser!.id,
          request.params.projectId,
          request.params.nodeId,
          parsed.data.newPath,
        );
        return { requestId: request.id, node };
      } catch (err) {
        if (err instanceof HttpDomainError) throw err;
        throw new HttpDomainError(
          400,
          "invalid_path",
          err instanceof Error ? err.message : "Invalid file path.",
        );
      }
    },
  );

  // Soft delete file or folder
  app.delete<{ Params: { projectId: string; nodeId: string } }>(
    "/v1/projects/:projectId/nodes/:nodeId",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      await deps.projects.softDeleteNode(
        request.currentUser!.id,
        request.params.projectId,
        request.params.nodeId,
      );
      return reply.status(204).send();
    },
  );

  // Project-wide text search (PRD §7.3)
  app.get<{
    Params: { projectId: string };
    Querystring: { q?: string; caseSensitive?: string };
  }>(
    "/v1/projects/:projectId/search",
    { preHandler: [deps.requireAuth] },
    async (request) => {
      const query = (request.query.q ?? "").trim();
      if (!query) {
        return { requestId: request.id, matches: [] as ProjectSearchMatch[], truncated: false };
      }
      const caseSensitive = request.query.caseSensitive === "true";
      const needle = caseSensitive ? query : query.toLowerCase();
      const maxMatches = 200;

      const { entries } = await deps.projects.getAllNodesForExport(
        request.currentUser!.id,
        request.params.projectId,
      );

      const matches: ProjectSearchMatch[] = [];
      let truncated = false;

      for (const entry of entries) {
        if (entry.node.kind !== "file" || entry.node.contentType !== "text") {
          continue;
        }
        const lines = (entry.textContent ?? "").split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const lineText = lines[i] ?? "";
          const haystack = caseSensitive ? lineText : lineText.toLowerCase();
          let colIdx = haystack.indexOf(needle);
          while (colIdx !== -1) {
            matches.push({
              nodeId: entry.node.id,
              path: entry.node.path,
              version: entry.node.version,
              line: i + 1,
              column: colIdx + 1,
              lineText: lineText.slice(0, 300),
            });
            if (matches.length >= maxMatches) {
              truncated = true;
              return { requestId: request.id, matches, truncated };
            }
            colIdx = haystack.indexOf(needle, colIdx + Math.max(1, needle.length));
          }
        }
      }

      return { requestId: request.id, matches, truncated };
    },
  );

  // Project-wide search & replace respecting optimistic file version checks
  app.post<{ Params: { projectId: string } }>(
    "/v1/projects/:projectId/replace",
    { preHandler: [deps.requireAuth] },
    async (request, reply) => {
      const parsed = ProjectReplaceSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid replace payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }

      const { query, replacement, caseSensitive, nodeVersions } = parsed.data;
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(escaped, caseSensitive ? "g" : "gi");

      const { entries } = await deps.projects.getAllNodesForExport(
        request.currentUser!.id,
        request.params.projectId,
      );

      const updated: Array<{ nodeId: string; path: string; version: number; replacements: number }> = [];
      const conflicted: Array<{ nodeId: string; path: string; currentVersion: number }> = [];

      for (const entry of entries) {
        if (entry.node.kind !== "file" || entry.node.contentType !== "text") {
          continue;
        }
        const original = entry.textContent ?? "";
        let count = 0;
        const next = original.replace(re, () => {
          count += 1;
          return replacement;
        });
        if (count === 0) continue;

        const expectedVersion =
          nodeVersions?.[entry.node.id] ?? entry.node.version;

        const outcome = await deps.projects.saveNodeContent(
          request.currentUser!.id,
          request.params.projectId,
          entry.node.id,
          { content: next, expectedVersion },
        );
        if (outcome.status === "conflict") {
          conflicted.push({
            nodeId: entry.node.id,
            path: entry.node.path,
            currentVersion: outcome.node.version,
          });
        } else {
          updated.push({
            nodeId: entry.node.id,
            path: entry.node.path,
            version: outcome.node.version,
            replacements: count,
          });
        }
      }

      return { requestId: request.id, updated, conflicted };
    },
  );
}
