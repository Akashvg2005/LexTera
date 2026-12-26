"use client";

import type { ProjectSummary } from "@lextera/shared";
import {
  Download,
  FileText,
  FolderPlus,
  LogOut,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  User as UserIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  createProject,
  deleteProject,
  exportProjectZip,
  fetchProjects,
  importProjectZip,
  updateProject,
} from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const {
    mode,
    loading,
    token,
    profile,
    emailVerified,
    profileError,
    refreshProfile,
    signOut,
  } = useAuth();

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!token) {
      router.replace("/login");
    } else if (!emailVerified) {
      router.replace("/verify-email");
    }
  }, [emailVerified, loading, router, token]);

  const loadProjects = useCallback(async () => {
    if (!token) return;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const data = await fetchProjects(token);
      setProjects(data.projects);
    } catch (err) {
      setProjectsError(
        err instanceof Error ? err.message : "Failed to load projects.",
      );
    } finally {
      setProjectsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!loading && token && emailVerified) {
      void loadProjects();
    }
  }, [emailVerified, loadProjects, loading, token]);

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    if (!token || !newProjectName.trim()) return;
    setCreating(true);
    setActionError(null);
    try {
      const { project } = await createProject(token, {
        name: newProjectName.trim(),
        engine: "tectonic",
        includeStarter: true,
      });
      setShowCreateModal(false);
      setNewProjectName("");
      router.push(`/projects/${project.id}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to create project.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleImportZip(file: File) {
    if (!token) return;
    setImporting(true);
    setActionError(null);
    try {
      const defaultName = file.name.replace(/\.zip$/i, "") || "Imported Project";
      const { project } = await importProjectZip(token, defaultName, file);
      setProjects((prev) => [project, ...prev]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "ZIP import failed.",
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRename(project: ProjectSummary) {
    if (!token) return;
    const next = window.prompt("Rename project:", project.name)?.trim();
    if (!next || next === project.name) return;
    setActionError(null);
    try {
      const { project: updated } = await updateProject(token, project.id, {
        name: next,
      });
      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Rename failed.");
    }
  }

  async function handleDelete(project: ProjectSummary) {
    if (!token) return;
    if (!window.confirm(`Delete "${project.name}"? (Soft delete)`)) return;
    setActionError(null);
    try {
      await deleteProject(token, project.id);
      setProjects((prev) => prev.filter((p) => p.id !== project.id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  if (loading || !token || !emailVerified) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400">
        Checking session...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Link href="/dashboard" aria-label="LexTera dashboard">
              <BrandLogo variant="compact" />
            </Link>
            {mode === "dev" && (
              <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                Dev Auth
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle />
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <UserIcon className="h-4 w-4" aria-hidden="true" />
                <span className="max-w-36 truncate">
                  {profile?.displayName ?? profile?.email ?? "Account"}
                </span>
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {profile?.displayName ?? "LexTera User"}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {profile?.email ?? profile?.firebaseUid}
                    </p>
                    <p className="mt-1 text-[11px] uppercase tracking-wider text-slate-400">
                      Plan: {profile?.planTier ?? "free"}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void signOut().then(() => router.replace("/login"));
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        {profileError && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
          >
            <span>Could not sync profile: {profileError}</span>
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="inline-flex items-center gap-1 rounded-md border border-red-400/50 px-2.5 py-1 text-xs font-medium"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Projects
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Private LaTeX workspaces with conflict-safe autosave and ZIP import/export.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportZip(file);
              }}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {importing ? "Importing..." : "Import ZIP"}
            </button>

            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              New project
            </button>
          </div>
        </div>

        <section className="mt-8">
          {projectsLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-32 animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900/60"
                />
              ))}
            </div>
          ) : projectsError ? (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 p-6 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
            >
              <p className="font-medium">Failed to load projects</p>
              <p className="mt-1">{projectsError}</p>
              <button
                type="button"
                onClick={() => void loadProjects()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-red-400/50 px-3 py-1.5 text-xs font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
            </div>
          ) : projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center dark:border-slate-700 dark:bg-slate-900/40">
              <FileText
                className="h-10 w-10 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
                No projects yet
              </h2>
              <p className="mt-1 max-w-sm text-sm text-slate-600 dark:text-slate-400">
                Create a new LaTeX project or import an existing `.zip` archive to start editing.
              </p>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <li
                  key={project.id}
                  className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/projects/${project.id}`}
                        className="truncate font-semibold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400"
                      >
                        {project.name}
                      </Link>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {project.engine}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Updated {new Date(project.updatedAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <Link
                      href={`/projects/${project.id}`}
                      className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Open project
                    </Link>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Export ${project.name} as ZIP`}
                        title="Export ZIP"
                        onClick={() =>
                          void exportProjectZip(token, project.id, project.name).catch(
                            (err) =>
                              setActionError(
                                err instanceof Error ? err.message : "Export failed.",
                              ),
                          )
                        }
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Rename ${project.name}`}
                        title="Rename"
                        onClick={() => void handleRename(project)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${project.name}`}
                        title="Delete"
                        onClick={() => void handleDelete(project)}
                        className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-project-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleCreateProject}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h2
              id="create-project-title"
              className="text-lg font-semibold text-slate-900 dark:text-white"
            >
              Create new project
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Starts with a compiling <code className="font-mono">main.tex</code> template.
            </p>
            <label
              htmlFor="new-project-name"
              className="mt-4 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Project name
            </label>
            <input
              id="new-project-name"
              type="text"
              required
              autoFocus
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="My Research Paper"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                {creating ? "Creating..." : "Create"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
