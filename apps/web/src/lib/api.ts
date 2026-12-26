import type {
  AiProposalRecord,
  AiUsageSummary,
  CompileJobRecord,
  CreateNodeInput,
  CreateProjectInput,
  ProjectNode,
  ProjectReplaceInput,
  ProjectSearchMatch,
  ProjectSummary,
  UpdateProjectInput,
  UpdateUserProfileInput,
  UserProfile,
  VersionConflictResponse,
} from "@lextera/shared";
import { WEB_ENV } from "./env";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
    public readonly payload?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (
    options.body &&
    !(options.body instanceof Blob) &&
    !(options.body instanceof ArrayBuffer) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${WEB_ENV.apiUrl}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    requestId?: string;
  };

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error ?? "request_failed",
      data.message ?? `Request failed (${res.status})`,
      data.requestId,
      data,
    );
  }

  return data as T;
}

export function fetchCurrentUser(token: string) {
  return apiRequest<{ requestId: string; user: UserProfile }>(
    "/v1/me",
    token,
  );
}

export function updateUserPreferences(
  token: string,
  payload: UpdateUserProfileInput,
) {
  return apiRequest<{ requestId: string; user: UserProfile }>(
    "/v1/me/preferences",
    token,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function fetchProjects(token: string) {
  return apiRequest<{ requestId: string; projects: ProjectSummary[] }>(
    "/v1/projects",
    token,
  );
}

export function createProject(token: string, payload: CreateProjectInput) {
  return apiRequest<{ requestId: string; project: ProjectSummary }>(
    "/v1/projects",
    token,
    { method: "POST", body: JSON.stringify(payload) },
  );
}

export function getProjectDetail(token: string, projectId: string) {
  return apiRequest<{
    requestId: string;
    project: ProjectSummary;
    nodes: ProjectNode[];
  }>(`/v1/projects/${projectId}`, token);
}

export function updateProject(
  token: string,
  projectId: string,
  payload: UpdateProjectInput,
) {
  return apiRequest<{ requestId: string; project: ProjectSummary }>(
    `/v1/projects/${projectId}`,
    token,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export function deleteProject(token: string, projectId: string) {
  return apiRequest<void>(`/v1/projects/${projectId}`, token, {
    method: "DELETE",
  });
}

export function importProjectZip(token: string, name: string, file: File) {
  const q = encodeURIComponent(name);
  return apiRequest<{
    requestId: string;
    project: ProjectSummary;
    importedEntries: number;
    mainFilePath: string | null;
  }>(`/v1/projects/import-zip?name=${q}`, token, {
    method: "POST",
    headers: { "Content-Type": "application/zip" },
    body: file,
  });
}

export async function exportProjectZip(
  token: string,
  projectId: string,
  fallbackName: string,
): Promise<void> {
  const res = await fetch(
    `${WEB_ENV.apiUrl}/v1/projects/${projectId}/export-zip`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new ApiError(res.status, "export_failed", "Failed to export ZIP.");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fallbackName.replace(/[^a-zA-Z0-9._-]+/g, "_") || "project"}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function createNode(
  token: string,
  projectId: string,
  payload: CreateNodeInput,
) {
  return apiRequest<{ requestId: string; node: ProjectNode }>(
    `/v1/projects/${projectId}/nodes`,
    token,
    { method: "POST", body: JSON.stringify(payload) },
  );
}

export function renameNode(
  token: string,
  projectId: string,
  nodeId: string,
  newPath: string,
) {
  return apiRequest<{ requestId: string; node: ProjectNode }>(
    `/v1/projects/${projectId}/nodes/${nodeId}`,
    token,
    { method: "PATCH", body: JSON.stringify({ newPath }) },
  );
}

export function deleteNode(
  token: string,
  projectId: string,
  nodeId: string,
) {
  return apiRequest<void>(
    `/v1/projects/${projectId}/nodes/${nodeId}`,
    token,
    { method: "DELETE" },
  );
}

export function getNodeContent(
  token: string,
  projectId: string,
  nodeId: string,
) {
  return apiRequest<{
    requestId: string;
    node: ProjectNode;
    content?: string;
    downloadUrl?: string;
  }>(`/v1/projects/${projectId}/nodes/${nodeId}/content`, token);
}

export async function saveNodeContent(
  token: string,
  projectId: string,
  nodeId: string,
  payload: { content: string; expectedVersion: number; force?: boolean },
): Promise<
  | { status: "saved"; node: ProjectNode }
  | { status: "conflict"; conflict: VersionConflictResponse }
> {
  try {
    const res = await apiRequest<{ requestId: string; node: ProjectNode }>(
      `/v1/projects/${projectId}/nodes/${nodeId}/content`,
      token,
      { method: "PUT", body: JSON.stringify(payload) },
    );
    return { status: "saved", node: res.node };
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && err.payload) {
      return {
        status: "conflict",
        conflict: err.payload as VersionConflictResponse,
      };
    }
    throw err;
  }
}

export function searchProject(
  token: string,
  projectId: string,
  query: string,
  caseSensitive = false,
) {
  const params = new URLSearchParams({
    q: query,
    caseSensitive: String(caseSensitive),
  });
  return apiRequest<{
    requestId: string;
    matches: ProjectSearchMatch[];
    truncated: boolean;
  }>(`/v1/projects/${projectId}/search?${params.toString()}`, token);
}

export function replaceInProject(
  token: string,
  projectId: string,
  payload: ProjectReplaceInput,
) {
  return apiRequest<{
    requestId: string;
    updated: Array<{
      nodeId: string;
      path: string;
      version: number;
      replacements: number;
    }>;
    conflicted: Array<{
      nodeId: string;
      path: string;
      currentVersion: number;
    }>;
  }>(`/v1/projects/${projectId}/replace`, token, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function triggerCompile(
  token: string,
  projectId: string,
  mode: "draft" | "full" = "full",
) {
  return apiRequest<{
    requestId: string;
    jobId: string;
    job: CompileJobRecord;
  }>(`/v1/projects/${projectId}/compile`, token, {
    method: "POST",
    body: JSON.stringify({ mode }),
  });
}

export function cancelCompile(
  token: string,
  projectId: string,
  jobId: string,
) {
  return apiRequest<{ requestId: string; job: CompileJobRecord }>(
    `/v1/projects/${projectId}/compile/${jobId}/cancel`,
    token,
    { method: "POST" },
  );
}

export function getLatestCompile(token: string, projectId: string) {
  return apiRequest<{
    requestId: string;
    job: CompileJobRecord | null;
    pdfUrl: string | null;
  }>(`/v1/projects/${projectId}/compile/latest`, token);
}

export function getCompileJob(
  token: string,
  projectId: string,
  jobId: string,
) {
  return apiRequest<{
    requestId: string;
    job: CompileJobRecord;
    pdfUrl: string | null;
  }>(`/v1/projects/${projectId}/compile/${jobId}`, token);
}

export async function fetchCompilePdfBytes(
  token: string,
  projectId: string,
  jobId: string,
): Promise<Uint8Array> {
  const res = await fetch(
    `${WEB_ENV.apiUrl}/v1/projects/${projectId}/compile/${jobId}/pdf`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  if (!res.ok) {
    throw new ApiError(res.status, "pdf_unavailable", "PDF unavailable.");
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function fetchCompileLogText(
  token: string,
  projectId: string,
  jobId: string,
): Promise<string> {
  const res = await fetch(
    `${WEB_ENV.apiUrl}/v1/projects/${projectId}/compile/${jobId}/log`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  if (!res.ok) return "";
  return res.text();
}

export function fetchAiUsage(token: string) {
  return apiRequest<{ requestId: string; usage: AiUsageSummary }>(
    "/v1/ai/usage",
    token,
  );
}

export function acceptAiProposal(
  token: string,
  projectId: string,
  proposalId: string,
  confirmDestructive = false,
) {
  return apiRequest<{
    requestId: string;
    proposal: AiProposalRecord;
    nodeId: string | null;
    compileJob: CompileJobRecord | null;
  }>(`/v1/projects/${projectId}/ai/proposals/${proposalId}/accept`, token, {
    method: "POST",
    body: JSON.stringify({ confirmDestructive }),
  });
}

export function rejectAiProposal(
  token: string,
  projectId: string,
  proposalId: string,
) {
  return apiRequest<{ requestId: string; proposal: AiProposalRecord }>(
    `/v1/projects/${projectId}/ai/proposals/${proposalId}/reject`,
    token,
    { method: "POST" },
  );
}
