import { createHash, randomUUID } from "node:crypto";
import {
  DEFAULT_LIMITS,
  getParentPath,
  inferContentType,
  normalizeProjectPath,
  type ContentType,
  type CreateProjectInput,
  type Engine,
  type NodeKind,
  type ProjectNode,
  type ProjectRole,
  type ProjectSummary,
  type UpdateProjectInput,
} from "@lextera/shared";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { DatabaseClient } from "../db/index.js";
import {
  fileContents,
  projectMembers,
  projectNodes,
  projects,
} from "../db/schema.js";

export class HttpDomainError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpDomainError";
  }
}

export const STARTER_MAIN_TEX = `\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath, amssymb}
\\usepackage{graphicx}

\\title{Untitled Document}
\\author{LexTera Author}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{Introduction}
Welcome to LexTera. Edit this file or import a ZIP project to get started.

\\section{Example Equation}
\\begin{equation}
  E = mc^2
  \\label{eq:einstein}
\\end{equation}

\\end{document}
`;

export function sha256Hex(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

export interface ProjectWithRole extends ProjectSummary {}

export interface SaveContentOutcome {
  status: "saved" | "conflict";
  node: ProjectNode;
  content: string;
}

export interface BulkImportEntry {
  path: string;
  kind: NodeKind;
  contentType: ContentType | null;
  textContent?: string;
  r2Key?: string;
  sizeBytes: number;
}

export interface ProjectRepository {
  listProjects(userId: string): Promise<ProjectSummary[]>;
  createProject(
    userId: string,
    input: CreateProjectInput,
  ): Promise<ProjectSummary>;
  getProject(userId: string, projectId: string): Promise<ProjectWithRole>;
  updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectSummary>;
  softDeleteProject(userId: string, projectId: string): Promise<void>;

  listNodes(userId: string, projectId: string): Promise<ProjectNode[]>;
  getNode(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<ProjectNode>;
  getNodeWithStorageKey(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<{ node: ProjectNode; r2Key: string | null; content: string | null }>;
  createNode(
    userId: string,
    projectId: string,
    input: {
      path: string;
      kind: NodeKind;
      contentType?: ContentType;
      content?: string;
      r2Key?: string;
      sizeBytes?: number;
    },
  ): Promise<ProjectNode>;
  renameNode(
    userId: string,
    projectId: string,
    nodeId: string,
    newPath: string,
  ): Promise<ProjectNode>;
  saveNodeContent(
    userId: string,
    projectId: string,
    nodeId: string,
    input: { content: string; expectedVersion: number; force?: boolean },
  ): Promise<SaveContentOutcome>;
  softDeleteNode(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<void>;

  /** Used by ZIP import after validation passes. */
  createImportedProject(
    userId: string,
    name: string,
    entries: BulkImportEntry[],
    mainFilePath: string | null,
  ): Promise<{ project: ProjectSummary; nodeCount: number }>;

  /** Used by ZIP export; returns all live nodes with text contents / R2 keys. */
  getAllNodesForExport(
    userId: string,
    projectId: string,
  ): Promise<{
    project: ProjectSummary;
    entries: Array<{
      node: ProjectNode;
      textContent: string | null;
      r2Key: string | null;
    }>;
  }>;
}

const ROLE_ORDER: Record<ProjectRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

function hasRole(actual: ProjectRole, required: ProjectRole): boolean {
  return ROLE_ORDER[actual] >= ROLE_ORDER[required];
}

function toProjectSummary(
  row: typeof projects.$inferSelect,
  role: ProjectRole,
): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    engine: row.engine === "texlive" ? "texlive" : "tectonic",
    mainNodeId: row.mainNodeId,
    role,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toProjectNode(row: typeof projectNodes.$inferSelect): ProjectNode {
  return {
    id: row.id,
    projectId: row.projectId,
    parentId: row.parentId,
    path: row.path,
    kind: row.kind === "folder" ? "folder" : "file",
    contentType:
      row.contentType === "binary"
        ? "binary"
        : row.contentType === "text"
          ? "text"
          : null,
    sizeBytes: Number(row.sizeBytes),
    version: row.version,
    contentHash: row.contentHash,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PostgresProjectRepository implements ProjectRepository {
  constructor(private readonly database: DatabaseClient) {}

  /** Central authz guard (PRD §10): prevents IDOR by returning 404 for non-members. */
  private async assertProjectAccess(
    userId: string,
    projectId: string,
    requiredRole: ProjectRole = "viewer",
  ): Promise<{ row: typeof projects.$inferSelect; role: ProjectRole }> {
    const db = this.database.db;
    const rows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
      .limit(1);

    const project = rows[0];
    if (!project) {
      throw new HttpDomainError(404, "not_found", "Project not found.");
    }

    let role: ProjectRole | null = project.ownerId === userId ? "owner" : null;
    if (!role) {
      const members = await db
        .select()
        .from(projectMembers)
        .where(
          and(
            eq(projectMembers.projectId, projectId),
            eq(projectMembers.userId, userId),
          ),
        )
        .limit(1);
      const memberRole = members[0]?.role;
      if (
        memberRole === "owner" ||
        memberRole === "editor" ||
        memberRole === "viewer"
      ) {
        role = memberRole;
      }
    }

    if (!role) {
      throw new HttpDomainError(404, "not_found", "Project not found.");
    }
    if (!hasRole(role, requiredRole)) {
      throw new HttpDomainError(
        403,
        "forbidden",
        "Insufficient permissions for this project.",
      );
    }

    return { row: project, role };
  }

  async listProjects(userId: string): Promise<ProjectSummary[]> {
    const rows = await this.database.db
      .select()
      .from(projects)
      .where(and(eq(projects.ownerId, userId), isNull(projects.deletedAt)))
      .orderBy(desc(projects.updatedAt));
    return rows.map((r) => toProjectSummary(r, "owner"));
  }

  async createProject(
    userId: string,
    input: CreateProjectInput,
  ): Promise<ProjectSummary> {
    return this.database.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(projects)
        .values({
          ownerId: userId,
          name: input.name,
          engine: input.engine,
        })
        .returning();

      if (!created) throw new Error("Failed to create project");

      if (input.includeStarter) {
        const sizeBytes = Buffer.byteLength(STARTER_MAIN_TEX, "utf8");
        const [mainNode] = await tx
          .insert(projectNodes)
          .values({
            projectId: created.id,
            parentId: null,
            path: "main.tex",
            kind: "file",
            contentType: "text",
            sizeBytes,
            version: 1,
            contentHash: sha256Hex(STARTER_MAIN_TEX),
          })
          .returning();

        if (mainNode) {
          await tx.insert(fileContents).values({
            nodeId: mainNode.id,
            content: STARTER_MAIN_TEX,
          });
          const [withMain] = await tx
            .update(projects)
            .set({ mainNodeId: mainNode.id })
            .where(eq(projects.id, created.id))
            .returning();
          if (withMain) return toProjectSummary(withMain, "owner");
        }
      }

      return toProjectSummary(created, "owner");
    });
  }

  async getProject(userId: string, projectId: string): Promise<ProjectWithRole> {
    const { row, role } = await this.assertProjectAccess(
      userId,
      projectId,
      "viewer",
    );
    return toProjectSummary(row, role);
  }

  async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectSummary> {
    const { role } = await this.assertProjectAccess(userId, projectId, "owner");

    if (input.mainNodeId) {
      const [node] = await this.database.db
        .select()
        .from(projectNodes)
        .where(
          and(
            eq(projectNodes.id, input.mainNodeId),
            eq(projectNodes.projectId, projectId),
            isNull(projectNodes.deletedAt),
          ),
        )
        .limit(1);
      if (!node || node.kind !== "file" || node.contentType !== "text") {
        throw new HttpDomainError(
          400,
          "invalid_main_file",
          "Main file must be an existing text file in this project.",
        );
      }
    }

    const [updated] = await this.database.db
      .update(projects)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.mainNodeId !== undefined
          ? { mainNodeId: input.mainNodeId }
          : {}),
        ...(input.engine !== undefined ? { engine: input.engine } : {}),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning();

    if (!updated) throw new HttpDomainError(404, "not_found", "Project not found.");
    return toProjectSummary(updated, role);
  }

  async softDeleteProject(userId: string, projectId: string): Promise<void> {
    await this.assertProjectAccess(userId, projectId, "owner");
    await this.database.db
      .update(projects)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(projects.id, projectId));
  }

  async listNodes(userId: string, projectId: string): Promise<ProjectNode[]> {
    await this.assertProjectAccess(userId, projectId, "viewer");
    const rows = await this.database.db
      .select()
      .from(projectNodes)
      .where(
        and(
          eq(projectNodes.projectId, projectId),
          isNull(projectNodes.deletedAt),
        ),
      )
      .orderBy(asc(projectNodes.kind), asc(projectNodes.path));
    return rows.map(toProjectNode);
  }

  async getNode(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<ProjectNode> {
    await this.assertProjectAccess(userId, projectId, "viewer");
    const [row] = await this.database.db
      .select()
      .from(projectNodes)
      .where(
        and(
          eq(projectNodes.id, nodeId),
          eq(projectNodes.projectId, projectId),
          isNull(projectNodes.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw new HttpDomainError(404, "not_found", "File not found.");
    return toProjectNode(row);
  }

  async getNodeWithStorageKey(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<{ node: ProjectNode; r2Key: string | null; content: string | null }> {
    await this.assertProjectAccess(userId, projectId, "viewer");
    const [row] = await this.database.db
      .select()
      .from(projectNodes)
      .where(
        and(
          eq(projectNodes.id, nodeId),
          eq(projectNodes.projectId, projectId),
          isNull(projectNodes.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw new HttpDomainError(404, "not_found", "File not found.");

    if (row.kind === "file" && row.contentType === "text") {
      const [fc] = await this.database.db
        .select()
        .from(fileContents)
        .where(eq(fileContents.nodeId, row.id))
        .limit(1);
      return {
        node: toProjectNode(row),
        r2Key: null,
        content: fc?.content ?? "",
      };
    }
    return { node: toProjectNode(row), r2Key: row.r2Key, content: null };
  }

  async createNode(
    userId: string,
    projectId: string,
    input: {
      path: string;
      kind: NodeKind;
      contentType?: ContentType;
      content?: string;
      r2Key?: string;
      sizeBytes?: number;
    },
  ): Promise<ProjectNode> {
    await this.assertProjectAccess(userId, projectId, "editor");
    const normalized = normalizeProjectPath(input.path);

    const existingCount = await this.database.db
      .select({ count: sql<number>`count(*)::int` })
      .from(projectNodes)
      .where(
        and(
          eq(projectNodes.projectId, projectId),
          isNull(projectNodes.deletedAt),
        ),
      );
    if ((existingCount[0]?.count ?? 0) >= DEFAULT_LIMITS.maxProjectEntries) {
      throw new HttpDomainError(
        400,
        "limit_exceeded",
        `Project entry limit (${DEFAULT_LIMITS.maxProjectEntries}) reached.`,
      );
    }

    const contentType: ContentType | null =
      input.kind === "folder"
        ? null
        : (input.contentType ?? inferContentType(normalized));

    const textContent = input.content ?? "";
    const sizeBytes =
      input.kind === "folder"
        ? 0
        : contentType === "text"
          ? Buffer.byteLength(textContent, "utf8")
          : (input.sizeBytes ?? 0);

    if (contentType === "text" && sizeBytes > DEFAULT_LIMITS.maxTextFileBytes) {
      throw new HttpDomainError(
        413,
        "file_too_large",
        "Text file exceeds maximum allowed size.",
      );
    }

    return this.database.db.transaction(async (tx) => {
      const [dup] = await tx
        .select({ id: projectNodes.id })
        .from(projectNodes)
        .where(
          and(
            eq(projectNodes.projectId, projectId),
            eq(projectNodes.path, normalized),
            isNull(projectNodes.deletedAt),
          ),
        )
        .limit(1);
      if (dup) {
        throw new HttpDomainError(
          409,
          "path_exists",
          `A file or folder already exists at '${normalized}'.`,
        );
      }

      const parentPath = getParentPath(normalized);
      let parentId: string | null = null;
      if (parentPath) {
        const [parent] = await tx
          .select()
          .from(projectNodes)
          .where(
            and(
              eq(projectNodes.projectId, projectId),
              eq(projectNodes.path, parentPath),
              isNull(projectNodes.deletedAt),
            ),
          )
          .limit(1);
        if (parent) parentId = parent.id;
      }

      const [node] = await tx
        .insert(projectNodes)
        .values({
          projectId,
          parentId,
          path: normalized,
          kind: input.kind,
          contentType,
          r2Key: input.r2Key ?? null,
          sizeBytes,
          version: 1,
          contentHash: contentType === "text" ? sha256Hex(textContent) : null,
        })
        .returning();

      if (!node) throw new Error("Failed to create node");

      if (contentType === "text") {
        await tx.insert(fileContents).values({
          nodeId: node.id,
          content: textContent,
        });
      }

      await tx
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, projectId));

      return toProjectNode(node);
    });
  }

  async renameNode(
    userId: string,
    projectId: string,
    nodeId: string,
    newPath: string,
  ): Promise<ProjectNode> {
    await this.assertProjectAccess(userId, projectId, "editor");
    const targetPath = normalizeProjectPath(newPath);

    return this.database.db.transaction(async (tx) => {
      const [node] = await tx
        .select()
        .from(projectNodes)
        .where(
          and(
            eq(projectNodes.id, nodeId),
            eq(projectNodes.projectId, projectId),
            isNull(projectNodes.deletedAt),
          ),
        )
        .limit(1);
      if (!node) throw new HttpDomainError(404, "not_found", "File not found.");
      if (node.path === targetPath) return toProjectNode(node);

      if (node.kind === "folder" && targetPath.startsWith(`${node.path}/`)) {
        throw new HttpDomainError(
          400,
          "invalid_move",
          "Cannot move a folder inside itself.",
        );
      }

      const [dup] = await tx
        .select({ id: projectNodes.id })
        .from(projectNodes)
        .where(
          and(
            eq(projectNodes.projectId, projectId),
            eq(projectNodes.path, targetPath),
            isNull(projectNodes.deletedAt),
          ),
        )
        .limit(1);
      if (dup) {
        throw new HttpDomainError(
          409,
          "path_exists",
          `Destination '${targetPath}' already exists.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(projectNodes)
        .set({ path: targetPath, updatedAt: now })
        .where(eq(projectNodes.id, nodeId))
        .returning();

      if (node.kind === "folder") {
        const prefix = `${node.path}/`;
        const allNodes = await tx
          .select()
          .from(projectNodes)
          .where(
            and(
              eq(projectNodes.projectId, projectId),
              isNull(projectNodes.deletedAt),
            ),
          );
        for (const child of allNodes) {
          if (child.path.startsWith(prefix)) {
            const moved = `${targetPath}/${child.path.slice(prefix.length)}`;
            await tx
              .update(projectNodes)
              .set({ path: moved, updatedAt: now })
              .where(eq(projectNodes.id, child.id));
          }
        }
      }

      await tx
        .update(projects)
        .set({ updatedAt: now })
        .where(eq(projects.id, projectId));

      return toProjectNode(updated!);
    });
  }

  async saveNodeContent(
    userId: string,
    projectId: string,
    nodeId: string,
    input: { content: string; expectedVersion: number; force?: boolean },
  ): Promise<SaveContentOutcome> {
    await this.assertProjectAccess(userId, projectId, "editor");
    const sizeBytes = Buffer.byteLength(input.content, "utf8");
    if (sizeBytes > DEFAULT_LIMITS.maxTextFileBytes) {
      throw new HttpDomainError(
        413,
        "file_too_large",
        "Text file exceeds maximum allowed size.",
      );
    }

    return this.database.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(projectNodes)
        .where(
          and(
            eq(projectNodes.id, nodeId),
            eq(projectNodes.projectId, projectId),
            isNull(projectNodes.deletedAt),
          ),
        )
        .limit(1);

      if (!existing || existing.kind !== "file" || existing.contentType !== "text") {
        throw new HttpDomainError(404, "not_found", "Text file not found.");
      }

      const now = new Date();
      const nextHash = sha256Hex(input.content);

      const whereClause = input.force
        ? and(eq(projectNodes.id, nodeId), isNull(projectNodes.deletedAt))
        : and(
            eq(projectNodes.id, nodeId),
            isNull(projectNodes.deletedAt),
            eq(projectNodes.version, input.expectedVersion),
          );

      const [updated] = await tx
        .update(projectNodes)
        .set({
          version: sql`${projectNodes.version} + 1`,
          sizeBytes,
          contentHash: nextHash,
          updatedAt: now,
        })
        .where(whereClause)
        .returning();

      if (!updated) {
        const [fc] = await tx
          .select()
          .from(fileContents)
          .where(eq(fileContents.nodeId, nodeId))
          .limit(1);
        return {
          status: "conflict",
          node: toProjectNode(existing),
          content: fc?.content ?? "",
        };
      }

      await tx
        .insert(fileContents)
        .values({ nodeId, content: input.content, updatedAt: now })
        .onConflictDoUpdate({
          target: fileContents.nodeId,
          set: { content: input.content, updatedAt: now },
        });

      await tx
        .update(projects)
        .set({ updatedAt: now })
        .where(eq(projects.id, projectId));

      return {
        status: "saved",
        node: toProjectNode(updated),
        content: input.content,
      };
    });
  }

  async softDeleteNode(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<void> {
    const { row: project } = await this.assertProjectAccess(
      userId,
      projectId,
      "editor",
    );

    await this.database.db.transaction(async (tx) => {
      const [node] = await tx
        .select()
        .from(projectNodes)
        .where(
          and(
            eq(projectNodes.id, nodeId),
            eq(projectNodes.projectId, projectId),
            isNull(projectNodes.deletedAt),
          ),
        )
        .limit(1);
      if (!node) throw new HttpDomainError(404, "not_found", "File not found.");

      const now = new Date();
      const deletedIds = new Set<string>([node.id]);

      await tx
        .update(projectNodes)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(projectNodes.id, node.id));

      if (node.kind === "folder") {
        const prefix = `${node.path}/`;
        const allNodes = await tx
          .select()
          .from(projectNodes)
          .where(
            and(
              eq(projectNodes.projectId, projectId),
              isNull(projectNodes.deletedAt),
            ),
          );
        for (const child of allNodes) {
          if (child.path.startsWith(prefix)) {
            deletedIds.add(child.id);
            await tx
              .update(projectNodes)
              .set({ deletedAt: now, updatedAt: now })
              .where(eq(projectNodes.id, child.id));
          }
        }
      }

      if (project.mainNodeId && deletedIds.has(project.mainNodeId)) {
        await tx
          .update(projects)
          .set({ mainNodeId: null, updatedAt: now })
          .where(eq(projects.id, projectId));
      } else {
        await tx
          .update(projects)
          .set({ updatedAt: now })
          .where(eq(projects.id, projectId));
      }
    });
  }

  async createImportedProject(
    userId: string,
    name: string,
    entries: BulkImportEntry[],
    mainFilePath: string | null,
  ): Promise<{ project: ProjectSummary; nodeCount: number }> {
    return this.database.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(projects)
        .values({ ownerId: userId, name, engine: "tectonic" })
        .returning();
      if (!created) throw new Error("Failed to create imported project");

      const idByPath = new Map<string, string>();
      const sorted = [...entries].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
        return a.path.localeCompare(b.path);
      });

      let mainNodeId: string | null = null;

      for (const entry of sorted) {
        const parentPath = getParentPath(entry.path);
        const parentId = parentPath ? (idByPath.get(parentPath) ?? null) : null;
        const [node] = await tx
          .insert(projectNodes)
          .values({
            projectId: created.id,
            parentId,
            path: entry.path,
            kind: entry.kind,
            contentType: entry.contentType,
            r2Key: entry.r2Key ?? null,
            sizeBytes: entry.sizeBytes,
            version: 1,
            contentHash:
              entry.contentType === "text"
                ? sha256Hex(entry.textContent ?? "")
                : null,
          })
          .returning();

        if (!node) continue;
        idByPath.set(entry.path, node.id);

        if (entry.contentType === "text") {
          await tx.insert(fileContents).values({
            nodeId: node.id,
            content: entry.textContent ?? "",
          });
        }
        if (mainFilePath && entry.path === mainFilePath) {
          mainNodeId = node.id;
        }
      }

      const finalRow = mainNodeId
        ? ((
            await tx
              .update(projects)
              .set({ mainNodeId })
              .where(eq(projects.id, created.id))
              .returning()
          )[0] ?? created)
        : created;

      return {
        project: toProjectSummary(finalRow, "owner"),
        nodeCount: sorted.length,
      };
    });
  }

  async getAllNodesForExport(userId: string, projectId: string) {
    const { row, role } = await this.assertProjectAccess(
      userId,
      projectId,
      "viewer",
    );
    const nodes = await this.database.db
      .select()
      .from(projectNodes)
      .where(
        and(
          eq(projectNodes.projectId, projectId),
          isNull(projectNodes.deletedAt),
        ),
      )
      .orderBy(asc(projectNodes.path));

    const entries: Array<{
      node: ProjectNode;
      textContent: string | null;
      r2Key: string | null;
    }> = [];

    for (const n of nodes) {
      if (n.kind === "file" && n.contentType === "text") {
        const [fc] = await this.database.db
          .select()
          .from(fileContents)
          .where(eq(fileContents.nodeId, n.id))
          .limit(1);
        entries.push({
          node: toProjectNode(n),
          textContent: fc?.content ?? "",
          r2Key: null,
        });
      } else {
        entries.push({
          node: toProjectNode(n),
          textContent: null,
          r2Key: n.r2Key,
        });
      }
    }

    return { project: toProjectSummary(row, role), entries };
  }
}

/** In-memory project repository for unit tests and zero-Docker dev runs. */
export class MemoryProjectRepository implements ProjectRepository {
  private readonly projectMap = new Map<
    string,
    {
      id: string;
      ownerId: string;
      name: string;
      engine: Engine;
      mainNodeId: string | null;
      deletedAt: string | null;
      createdAt: string;
      updatedAt: string;
    }
  >();
  private readonly nodeMap = new Map<
    string,
    ProjectNode & { r2Key: string | null; deletedAt: string | null }
  >();
  private readonly contentMap = new Map<string, string>();

  private requireProject(
    userId: string,
    projectId: string,
  ) {
    const p = this.projectMap.get(projectId);
    if (!p || p.deletedAt || p.ownerId !== userId) {
      throw new HttpDomainError(404, "not_found", "Project not found.");
    }
    return p;
  }

  private toSummary(p: {
    id: string;
    name: string;
    engine: Engine;
    mainNodeId: string | null;
    createdAt: string;
    updatedAt: string;
  }): ProjectSummary {
    return {
      id: p.id,
      name: p.name,
      engine: p.engine,
      mainNodeId: p.mainNodeId,
      role: "owner",
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  async listProjects(userId: string): Promise<ProjectSummary[]> {
    return [...this.projectMap.values()]
      .filter((p) => p.ownerId === userId && !p.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => this.toSummary(p));
  }

  async createProject(
    userId: string,
    input: CreateProjectInput,
  ): Promise<ProjectSummary> {
    const now = new Date().toISOString();
    const project = {
      id: randomUUID(),
      ownerId: userId,
      name: input.name,
      engine: input.engine,
      mainNodeId: null as string | null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.projectMap.set(project.id, project);

    if (input.includeStarter) {
      const mainId = randomUUID();
      this.nodeMap.set(mainId, {
        id: mainId,
        projectId: project.id,
        parentId: null,
        path: "main.tex",
        kind: "file",
        contentType: "text",
        sizeBytes: Buffer.byteLength(STARTER_MAIN_TEX, "utf8"),
        version: 1,
        contentHash: sha256Hex(STARTER_MAIN_TEX),
        r2Key: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      this.contentMap.set(mainId, STARTER_MAIN_TEX);
      project.mainNodeId = mainId;
    }

    return this.toSummary(project);
  }

  async getProject(userId: string, projectId: string): Promise<ProjectWithRole> {
    return this.toSummary(this.requireProject(userId, projectId));
  }

  async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectSummary> {
    const project = this.requireProject(userId, projectId);
    if (input.mainNodeId) {
      const n = this.nodeMap.get(input.mainNodeId);
      if (
        !n ||
        n.projectId !== projectId ||
        n.deletedAt ||
        n.kind !== "file" ||
        n.contentType !== "text"
      ) {
        throw new HttpDomainError(
          400,
          "invalid_main_file",
          "Main file must be an existing text file in this project.",
        );
      }
      project.mainNodeId = input.mainNodeId;
    } else if (input.mainNodeId === null) {
      project.mainNodeId = null;
    }
    if (input.name !== undefined) project.name = input.name;
    if (input.engine !== undefined) project.engine = input.engine;
    project.updatedAt = new Date().toISOString();
    return this.toSummary(project);
  }

  async softDeleteProject(userId: string, projectId: string): Promise<void> {
    const project = this.requireProject(userId, projectId);
    project.deletedAt = new Date().toISOString();
    project.updatedAt = project.deletedAt;
  }

  async listNodes(userId: string, projectId: string): Promise<ProjectNode[]> {
    this.requireProject(userId, projectId);
    return [...this.nodeMap.values()]
      .filter((n) => n.projectId === projectId && !n.deletedAt)
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
        return a.path.localeCompare(b.path);
      })
      .map(({ r2Key: _r, deletedAt: _d, ...rest }) => rest);
  }

  async getNode(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<ProjectNode> {
    this.requireProject(userId, projectId);
    const n = this.nodeMap.get(nodeId);
    if (!n || n.projectId !== projectId || n.deletedAt) {
      throw new HttpDomainError(404, "not_found", "File not found.");
    }
    const { r2Key: _r, deletedAt: _d, ...rest } = n;
    return rest;
  }

  async getNodeWithStorageKey(
    userId: string,
    projectId: string,
    nodeId: string,
  ) {
    const node = await this.getNode(userId, projectId, nodeId);
    const raw = this.nodeMap.get(nodeId)!;
    return {
      node,
      r2Key: raw.r2Key,
      content:
        node.kind === "file" && node.contentType === "text"
          ? (this.contentMap.get(nodeId) ?? "")
          : null,
    };
  }

  async createNode(
    userId: string,
    projectId: string,
    input: {
      path: string;
      kind: NodeKind;
      contentType?: ContentType;
      content?: string;
      r2Key?: string;
      sizeBytes?: number;
    },
  ): Promise<ProjectNode> {
    const project = this.requireProject(userId, projectId);
    const normalized = normalizeProjectPath(input.path);

    const live = [...this.nodeMap.values()].filter(
      (n) => n.projectId === projectId && !n.deletedAt,
    );
    if (live.length >= DEFAULT_LIMITS.maxProjectEntries) {
      throw new HttpDomainError(
        400,
        "limit_exceeded",
        `Project entry limit (${DEFAULT_LIMITS.maxProjectEntries}) reached.`,
      );
    }
    if (live.some((n) => n.path === normalized)) {
      throw new HttpDomainError(
        409,
        "path_exists",
        `A file or folder already exists at '${normalized}'.`,
      );
    }

    const contentType: ContentType | null =
      input.kind === "folder"
        ? null
        : (input.contentType ?? inferContentType(normalized));
    const textContent = input.content ?? "";
    const sizeBytes =
      input.kind === "folder"
        ? 0
        : contentType === "text"
          ? Buffer.byteLength(textContent, "utf8")
          : (input.sizeBytes ?? 0);

    if (contentType === "text" && sizeBytes > DEFAULT_LIMITS.maxTextFileBytes) {
      throw new HttpDomainError(
        413,
        "file_too_large",
        "Text file exceeds maximum allowed size.",
      );
    }

    const parentPath = getParentPath(normalized);
    const parent = parentPath
      ? live.find((n) => n.path === parentPath)
      : undefined;

    const now = new Date().toISOString();
    const id = randomUUID();
    const created = {
      id,
      projectId,
      parentId: parent?.id ?? null,
      path: normalized,
      kind: input.kind,
      contentType,
      r2Key: input.r2Key ?? null,
      sizeBytes,
      version: 1,
      contentHash: contentType === "text" ? sha256Hex(textContent) : null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.nodeMap.set(id, created);
    if (contentType === "text") {
      this.contentMap.set(id, textContent);
    }
    project.updatedAt = now;
    const { r2Key: _r, deletedAt: _d, ...rest } = created;
    return rest;
  }

  async renameNode(
    userId: string,
    projectId: string,
    nodeId: string,
    newPath: string,
  ): Promise<ProjectNode> {
    const project = this.requireProject(userId, projectId);
    const node = this.nodeMap.get(nodeId);
    if (!node || node.projectId !== projectId || node.deletedAt) {
      throw new HttpDomainError(404, "not_found", "File not found.");
    }
    const targetPath = normalizeProjectPath(newPath);
    if (node.path === targetPath) {
      const { r2Key: _r, deletedAt: _d, ...rest } = node;
      return rest;
    }
    if (node.kind === "folder" && targetPath.startsWith(`${node.path}/`)) {
      throw new HttpDomainError(
        400,
        "invalid_move",
        "Cannot move a folder inside itself.",
      );
    }

    const live = [...this.nodeMap.values()].filter(
      (n) => n.projectId === projectId && !n.deletedAt,
    );
    if (live.some((n) => n.path === targetPath)) {
      throw new HttpDomainError(
        409,
        "path_exists",
        `Destination '${targetPath}' already exists.`,
      );
    }

    const oldPrefix = `${node.path}/`;
    const now = new Date().toISOString();
    node.path = targetPath;
    node.updatedAt = now;

    if (node.kind === "folder") {
      for (const child of live) {
        if (child.path.startsWith(oldPrefix)) {
          child.path = `${targetPath}/${child.path.slice(oldPrefix.length)}`;
          child.updatedAt = now;
        }
      }
    }

    project.updatedAt = now;
    const { r2Key: _r, deletedAt: _d, ...rest } = node;
    return rest;
  }

  async saveNodeContent(
    userId: string,
    projectId: string,
    nodeId: string,
    input: { content: string; expectedVersion: number; force?: boolean },
  ): Promise<SaveContentOutcome> {
    const project = this.requireProject(userId, projectId);
    const node = this.nodeMap.get(nodeId);
    if (
      !node ||
      node.projectId !== projectId ||
      node.deletedAt ||
      node.kind !== "file" ||
      node.contentType !== "text"
    ) {
      throw new HttpDomainError(404, "not_found", "Text file not found.");
    }
    const sizeBytes = Buffer.byteLength(input.content, "utf8");
    if (sizeBytes > DEFAULT_LIMITS.maxTextFileBytes) {
      throw new HttpDomainError(
        413,
        "file_too_large",
        "Text file exceeds maximum allowed size.",
      );
    }

    if (!input.force && node.version !== input.expectedVersion) {
      const { r2Key: _r, deletedAt: _d, ...rest } = node;
      return {
        status: "conflict",
        node: rest,
        content: this.contentMap.get(nodeId) ?? "",
      };
    }

    const now = new Date().toISOString();
    node.version += 1;
    node.sizeBytes = sizeBytes;
    node.contentHash = sha256Hex(input.content);
    node.updatedAt = now;
    this.contentMap.set(nodeId, input.content);
    project.updatedAt = now;

    const { r2Key: _r, deletedAt: _d, ...rest } = node;
    return { status: "saved", node: rest, content: input.content };
  }

  async softDeleteNode(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<void> {
    const project = this.requireProject(userId, projectId);
    const node = this.nodeMap.get(nodeId);
    if (!node || node.projectId !== projectId || node.deletedAt) {
      throw new HttpDomainError(404, "not_found", "File not found.");
    }

    const now = new Date().toISOString();
    const deleted = new Set<string>([node.id]);
    node.deletedAt = now;
    node.updatedAt = now;

    if (node.kind === "folder") {
      const prefix = `${node.path}/`;
      for (const child of this.nodeMap.values()) {
        if (
          child.projectId === projectId &&
          !child.deletedAt &&
          child.path.startsWith(prefix)
        ) {
          child.deletedAt = now;
          child.updatedAt = now;
          deleted.add(child.id);
        }
      }
    }

    if (project.mainNodeId && deleted.has(project.mainNodeId)) {
      project.mainNodeId = null;
    }
    project.updatedAt = now;
  }

  async createImportedProject(
    userId: string,
    name: string,
    entries: BulkImportEntry[],
    mainFilePath: string | null,
  ): Promise<{ project: ProjectSummary; nodeCount: number }> {
    const now = new Date().toISOString();
    const project = {
      id: randomUUID(),
      ownerId: userId,
      name,
      engine: "tectonic" as Engine,
      mainNodeId: null as string | null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.projectMap.set(project.id, project);

    const idByPath = new Map<string, string>();
    const sorted = [...entries].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.path.localeCompare(b.path);
    });

    for (const entry of sorted) {
      const parentPath = getParentPath(entry.path);
      const id = randomUUID();
      idByPath.set(entry.path, id);
      this.nodeMap.set(id, {
        id,
        projectId: project.id,
        parentId: parentPath ? (idByPath.get(parentPath) ?? null) : null,
        path: entry.path,
        kind: entry.kind,
        contentType: entry.contentType,
        r2Key: entry.r2Key ?? null,
        sizeBytes: entry.sizeBytes,
        version: 1,
        contentHash:
          entry.contentType === "text"
            ? sha256Hex(entry.textContent ?? "")
            : null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      if (entry.contentType === "text") {
        this.contentMap.set(id, entry.textContent ?? "");
      }
      if (mainFilePath && entry.path === mainFilePath) {
        project.mainNodeId = id;
      }
    }

    return { project: this.toSummary(project), nodeCount: sorted.length };
  }

  async getAllNodesForExport(userId: string, projectId: string) {
    const project = this.requireProject(userId, projectId);
    const entries = [...this.nodeMap.values()]
      .filter((n) => n.projectId === projectId && !n.deletedAt)
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((n) => {
        const { r2Key, deletedAt: _d, ...node } = n;
        return {
          node,
          textContent:
            n.kind === "file" && n.contentType === "text"
              ? (this.contentMap.get(n.id) ?? "")
              : null,
          r2Key,
        };
      });
    return { project: this.toSummary(project), entries };
  }
}
