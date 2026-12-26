import { z } from "zod";

export const CompileStatusSchema = z.enum([
  "queued",
  "preparing",
  "compiling",
  "success",
  "warning",
  "failed",
  "cancelled",
  "timeout",
]);
export type CompileStatus = z.infer<typeof CompileStatusSchema>;

export const EngineSchema = z.enum(["tectonic", "texlive"]);
export type Engine = z.infer<typeof EngineSchema>;

export const CompileModeSchema = z.enum(["draft", "full"]);
export type CompileMode = z.infer<typeof CompileModeSchema>;

export const TriggerCompileSchema = z.object({
  mode: CompileModeSchema.default("full"),
});
export type TriggerCompileInput = z.infer<typeof TriggerCompileSchema>;

export const ProjectRoleSchema = z.enum(["owner", "editor", "viewer"]);
export type ProjectRole = z.infer<typeof ProjectRoleSchema>;

export const NodeKindSchema = z.enum(["file", "folder"]);
export type NodeKind = z.infer<typeof NodeKindSchema>;

export const ContentTypeSchema = z.enum(["text", "binary"]);
export type ContentType = z.infer<typeof ContentTypeSchema>;

export const RevisionSourceSchema = z.enum([
  "autosave",
  "manual",
  "ai_accept",
  "restore",
]);
export type RevisionSource = z.infer<typeof RevisionSourceSchema>;

export const DiagnosticSeveritySchema = z.enum(["error", "warning", "info"]);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeveritySchema>;

export const CompileDiagnosticSchema = z.object({
  severity: DiagnosticSeveritySchema,
  file: z.string().nullable(),
  line: z.number().int().positive().nullable(),
  message: z.string(),
  missingPackage: z.string().nullable().default(null),
  raw: z.string(),
});
export type CompileDiagnostic = z.infer<typeof CompileDiagnosticSchema>;

export const ProposalActionSchema = z.enum(["edit", "create", "delete"]);
export type ProposalAction = z.infer<typeof ProposalActionSchema>;

export const ProposalStatusSchema = z.enum([
  "pending",
  "accepted",
  "rejected",
  "conflicted",
]);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const AiProposalPayloadSchema = z.object({
  targetPath: z.string().min(1),
  action: ProposalActionSchema,
  expectedVersion: z.number().int().nonnegative(),
  diffPatch: z.string(),
  proposedContent: z.string().nullable(),
  rationale: z.string().min(1),
  isDestructive: z.boolean().default(false),
});
export type AiProposalPayload = z.infer<typeof AiProposalPayloadSchema>;

export const ThemeSchema = z.enum(["light", "dark"]);
export type Theme = z.infer<typeof ThemeSchema>;

export const UserPreferencesSchema = z.object({
  theme: ThemeSchema.default("light"),
  aiDisclosureAcceptedAt: z.string().datetime().optional(),
});
export type UserPreferences = z.infer<typeof UserPreferencesSchema>;

export const UpdateUserProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  preferences: z
    .object({
      theme: ThemeSchema.optional(),
      acceptAiDisclosure: z.boolean().optional(),
    })
    .optional(),
});
export type UpdateUserProfileInput = z.infer<typeof UpdateUserProfileSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  firebaseUid: z.string(),
  email: z.string().email().nullable(),
  emailVerified: z.boolean(),
  displayName: z.string().nullable(),
  preferences: UserPreferencesSchema,
  planTier: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const ProjectSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  engine: EngineSchema,
  mainNodeId: z.string().uuid().nullable(),
  role: ProjectRoleSchema,
  updatedAt: z.string(),
  createdAt: z.string(),
});
export type ProjectSummary = z.infer<typeof ProjectSummarySchema>;

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  engine: EngineSchema.default("tectonic"),
  includeStarter: z.boolean().default(true),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  mainNodeId: z.string().uuid().nullable().optional(),
  engine: EngineSchema.optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export const ProjectNodeSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  parentId: z.string().uuid().nullable(),
  path: z.string(),
  kind: NodeKindSchema,
  contentType: ContentTypeSchema.nullable(),
  sizeBytes: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  contentHash: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectNode = z.infer<typeof ProjectNodeSchema>;

export const CreateNodeSchema = z.object({
  path: z.string().min(1).max(500),
  kind: NodeKindSchema,
  contentType: ContentTypeSchema.optional(),
  content: z.string().optional(),
});
export type CreateNodeInput = z.infer<typeof CreateNodeSchema>;

export const RenameNodeSchema = z.object({
  newPath: z.string().min(1).max(500),
});
export type RenameNodeInput = z.infer<typeof RenameNodeSchema>;

export const SaveNodeContentSchema = z.object({
  content: z.string(),
  expectedVersion: z.number().int().positive(),
  force: z.boolean().optional(),
});
export type SaveNodeContentInput = z.infer<typeof SaveNodeContentSchema>;

export const VersionConflictResponseSchema = z.object({
  error: z.literal("version_conflict"),
  message: z.string(),
  currentVersion: z.number().int().positive(),
  currentContent: z.string(),
  currentHash: z.string().nullable(),
  updatedAt: z.string(),
  requestId: z.string(),
});
export type VersionConflictResponse = z.infer<
  typeof VersionConflictResponseSchema
>;

export const CreateAssetUploadSchema = z.object({
  path: z.string().min(1).max(500),
  mimeType: z.string().trim().min(1).max(120).default("application/octet-stream"),
  sizeBytes: z.number().int().positive(),
});
export type CreateAssetUploadInput = z.infer<typeof CreateAssetUploadSchema>;

export const TEXT_FILE_EXTENSIONS = new Set([
  ".tex",
  ".bib",
  ".bst",
  ".cls",
  ".sty",
  ".def",
  ".cfg",
  ".fd",
  ".dtx",
  ".ins",
  ".txt",
  ".md",
  ".csv",
  ".tsv",
  ".json",
  ".yaml",
  ".yml",
  ".latexmkrc",
  ".gitignore",
]);

export function inferContentType(filePath: string): "text" | "binary" {
  const lower = filePath.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot === -1) return "text";
  const ext = lower.slice(dot);
  return TEXT_FILE_EXTENSIONS.has(ext) ? "text" : "binary";
}

export const ProjectSearchMatchSchema = z.object({
  nodeId: z.string().uuid(),
  path: z.string(),
  version: z.number().int().positive(),
  line: z.number().int().positive(),
  column: z.number().int().positive(),
  lineText: z.string(),
});
export type ProjectSearchMatch = z.infer<typeof ProjectSearchMatchSchema>;

export const ProjectReplaceSchema = z.object({
  query: z.string().min(1).max(500),
  replacement: z.string().max(1000),
  caseSensitive: z.boolean().default(false),
  nodeVersions: z.record(z.string().uuid(), z.number().int().positive()).optional(),
});
export type ProjectReplaceInput = z.infer<typeof ProjectReplaceSchema>;

export const CompileJobSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  requestedBy: z.string().uuid(),
  status: CompileStatusSchema,
  engine: EngineSchema,
  snapshotR2Key: z.string(),
  pdfR2Key: z.string().nullable(),
  logR2Key: z.string().nullable(),
  diagnostics: z.array(CompileDiagnosticSchema),
  durationMs: z.number().int().nonnegative().nullable(),
  queueWaitMs: z.number().int().nonnegative().nullable(),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type CompileJobRecord = z.infer<typeof CompileJobSchema>;

export const TERMINAL_COMPILE_STATUSES = new Set<CompileStatus>([
  "success",
  "warning",
  "failed",
  "cancelled",
  "timeout",
]);

export function isTerminalCompileStatus(status: CompileStatus): boolean {
  return TERMINAL_COMPILE_STATUSES.has(status);
}

export const AiChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  prompt: z.string().trim().min(1).max(8_000),
  activeFilePath: z.string().max(500).optional(),
  activeFileSelection: z.string().max(4_000).optional(),
  includeCompileLog: z.boolean().default(true),
  model: z.string().max(120).optional(),
});
export type AiChatRequest = z.infer<typeof AiChatRequestSchema>;

export const AiMessageSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  filesRead: z.array(z.string()),
  compileJobId: z.string().uuid().nullable(),
  createdAt: z.string(),
});
export type AiMessageRecord = z.infer<typeof AiMessageSchema>;

export const AiConversationSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  userId: z.string().uuid(),
  title: z.string(),
  createdAt: z.string(),
});
export type AiConversationRecord = z.infer<typeof AiConversationSchema>;

export const AiUsageSummarySchema = z.object({
  periodStart: z.string(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  requestCount: z.number().int().nonnegative(),
  monthlyLimitTokens: z.number().int().positive(),
  requestsPerMinuteLimit: z.number().int().positive(),
});
export type AiUsageSummary = z.infer<typeof AiUsageSummarySchema>;

export const AiProposalRecordSchema = z.object({
  id: z.string().uuid(),
  messageId: z.string().uuid(),
  nodeId: z.string().uuid().nullable(),
  targetPath: z.string(),
  action: ProposalActionSchema,
  expectedVersion: z.number().int().nonnegative(),
  diffPatch: z.string(),
  proposedContent: z.string().nullable(),
  rationale: z.string(),
  isDestructive: z.boolean(),
  status: ProposalStatusSchema,
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AiProposalRecord = z.infer<typeof AiProposalRecordSchema>;

export const AcceptProposalSchema = z.object({
  confirmDestructive: z.boolean().optional(),
});
export type AcceptProposalInput = z.infer<typeof AcceptProposalSchema>;

export const ProposalStatsSchema = z.object({
  pending: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
  conflicted: z.number().int().nonnegative(),
});
export type ProposalStats = z.infer<typeof ProposalStatsSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string(),
  version: z.string(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadinessDependencySchema = z.object({
  status: z.enum(["ok", "error", "disabled"]),
  latencyMs: z.number().nonnegative().optional(),
  detail: z.string().optional(),
});

export const ReadinessResponseSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  requestId: z.string(),
  checks: z.object({
    database: ReadinessDependencySchema,
    redis: ReadinessDependencySchema,
    storage: ReadinessDependencySchema,
  }),
});
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;
