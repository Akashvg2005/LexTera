# LexTera

**An AI-native LaTeX workspace for the web.**

LexTera helps students, researchers, and writers create, edit, and compile LaTeX documents in the browser. An AI assistant understands the whole project, proposes changes for review, and never edits your files without your approval. The compiled PDF appears beside the source.

> **Status:** Pre-release. Under active development. Requirements are in draft (v1.0).

---

## Why LexTera

LaTeX produces excellent documents, but it is hard to use. The learning curve is steep, compile errors are cryptic, multi-file projects are awkward, and help is scattered across forums and documentation. Existing online editors compile documents but offer little intelligent assistance. LexTera aims to reduce the time spent on syntax, tables, equations, and debugging so that users can focus on writing.

## Features

### Project workspace
- Create projects from scratch or from starter templates (planned)
- Folders and multi-file projects with a designated main file
- Autosave with conflict detection, so concurrent edits are never silently overwritten
- Import a ZIP project and export your project as a ZIP at any time
- Standard LaTeX projects, so your work is never locked in

### Editor
- Monaco-based editor with LaTeX syntax highlighting and autocomplete for common commands and environments
- Multiple tabs with state preserved across files
- Search and replace within a file and across the project
- Document outline that follows sections and labels
- Light and dark themes, with keyboard shortcuts for compile, save, and search

### Compilation
- Compile on request from an immutable source snapshot
- Tectonic engine running in isolated, non-root workers with a pinned package bundle
- PDF preview with PDF.js
- Logs with errors and warnings linked to source lines
- Job states from queued through success, warning, failed, cancelled, or timeout

### AI assistant
- Project-aware context built from the main file, outline, relevant files, bibliography, recent conversation, and compile logs
- Generate LaTeX from a description, including equations and tables
- Explain LaTeX syntax and the current file
- Diagnose compile errors and propose fixes
- Streaming responses that show which files the assistant read

### Reviewable AI edits
- The assistant returns structured proposals, not silent edits
- Each proposal shows a diff against the target file
- Accept or reject each change individually
- Accepting checks the expected file version; if the file has changed, the proposal fails safely
- Destructive operations require explicit confirmation
- Every accepted change triggers a compile, and results are shown before any success is claimed

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend hosting | Vercel |
| Editor | Monaco Editor |
| PDF preview | PDF.js |
| API and workers | Google Cloud Run |
| Authentication | Firebase Authentication, Firebase App Check |
| Database | PostgreSQL, Redis |
| Asset and snapshot storage | Cloudflare R2 |
| LaTeX compilation | Tectonic with a pinned package bundle |
| AI models | Provider-independent, server-side only |

## Architecture and security principles

- **Server-side AI.** All model calls run on the backend. Provider keys never reach the browser.
- **Controlled data access.** The AI reaches project data only through defined backend tools. It has no filesystem, shell, or direct database access.
- **Isolated compilation.** Compile jobs run in non-root workers with CPU and memory limits, execution timeouts, and no network access. Workspaces are cleaned up after every job.
- **Authorization on every request.** Firebase tokens are verified on the backend. Private projects cannot be reached by guessing IDs.
- **Private storage.** Storage URLs are short-lived and generated only after authorization.
- **Untrusted uploads.** Imported projects are treated as untrusted input.
- **Cost controls.** Monthly AI token budgets, per-minute request limits, and output-token caps per request.

## Getting started

Setup instructions will be published once the Phase 0 foundation is complete. Environment setup and open decisions are tracked in the Phase 0 document listed below.

## Documentation

- **Product Requirements Document (PRD):** what LexTera does and why
- **Engineering Specification v1.0:** architecture, database design, API, and roadmap
- **Phase 0 Setup and Open Decisions:** environment setup and the Phase 0 checklist

## Roadmap

| Phase | Focus |
| --- | --- |
| 0 | Foundation and infrastructure connections |
| 1 | Authentication and dashboard |
| 2 | Project and file management, autosave, ZIP import and export |
| 3 | Editor workspace |
| 4 | Compilation engine |
| 5 | AI assistant |
| 6 | AI editing and validation |

Launch requires all P0 requirements to pass their acceptance criteria. P1 and P2 features follow once P0 is complete.

### Planned after v1
- Named project versions and restore
- Starter template gallery
- Usage dashboards and plan quotas
- Sharing with viewer and editor roles
- Real-time collaboration
- Diagram generation from the AI assistant

## Non-goals for v1

- Real-time multi-user collaboration
- Native mobile applications (the web app is responsive but desktop-first)
- Self-hosting
- Installing packages outside the supported bundle
- Desktop sync
- Full feature parity with established LaTeX platforms

## Browser support

Latest two versions of Chrome, Firefox, Safari, and Edge.

## Contributing

Contribution guidelines will be added before the project opens to external contributors.

## License

To be determined.
