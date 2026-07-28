# Product Requirements Document — VersionDocs

**Version:** 2.0 (revised for the Tauri desktop architecture)
**Last updated:** 2026-06-24
**Supersedes:** v1 (the original SaaS-oriented PRD)

---

## 0. Revision Notes (what changed from v1 and why)

v1 was written for a **hosted web SaaS** (Next.js + Node/Fastify + PostgreSQL + Redis + BullMQ). We have since committed to shipping VersionDocs as a **Tauri desktop application**, and the auth layer has already been built. This revision reconciles the document with that reality. The substantive changes:

1. **Architecture is desktop-first, local-VCS.** `jj`/Git and per-workspace repositories live on the user's machine. The heavy server-side repo orchestration (queue workers, repo storage, workspace sharding) in v1 §9.4/§10 is gone. (§10)
2. **A thin backend exists — but only for identity.** `server/` runs **Hono + Better Auth + PostgreSQL** for authentication. It is *not* the home of documents or version control. (§8.1, §10.4)
3. **Review state lives in the repository, not a central database.** Comments, reviews, and approvals are stored as versioned artifacts under `.versiondocs/` inside each workspace repo, and sync between users via Git push/fetch. This is the keystone decision that makes multi-user review work without a heavy backend. (§8.6, §8.7, §11)
4. **`jj` semantics are now modeled correctly.** Working-copy-is-a-commit, stable change IDs, first-class conflicts, operation-log-based restore, and "merge = move a bookmark + `jj git push`". (§8.5)
5. **Permissions are honestly scoped.** A desktop client cannot enforce access control on local files; roles are advisory in-app and enforced for real by the Git host (branch protection / CODEOWNERS). (§8.10, §9.3)
6. **The REST API is replaced by Tauri IPC commands** (plus the Better Auth HTTP endpoints on the backend). (§12)
7. **Comment anchoring is block/heading + content-hash**, not line numbers. (§8.7, §11)
8. **The §18 open questions are resolved** and folded into the spec. (§18)
9. **"Offline desktop app" is no longer a non-goal** — it is the product. (§3.3)

---

## 1. Overview

VersionDocs is a collaborative Markdown editor for technical teams that combines a modern writing experience with version-controlled review workflows powered by Jujutsu (`jj`) and Git-compatible repositories.

It is a **cross-platform desktop application** (macOS first) in which every workspace is a local `jj`/Git repository. Documents are plain Markdown files on disk; review activity is stored alongside them in the repo and shared through Git.

The product helps engineering, DevOps, platform, security, and product teams create, review, approve, and maintain technical documentation such as RFCs, ADRs, runbooks, incident reports, architecture notes, API docs, and migration plans.

Core value proposition:

> A Notion-like writing experience with Git-grade history, review, restore, and merge workflows — running locally, syncing through Git.

VersionDocs treats every meaningful update as a structured, reviewable, recoverable change, while hiding command-line complexity behind product concepts: **Draft, Review, Approve, Merge, Restore, History**.

---

## 2. Problem Statement

Technical teams depend on documentation, but existing tools force a tradeoff:

- **Notion / Confluence** — easy to write, weak at engineering-grade versioning, review, diffs, and Git integration.
- **Raw Git docs** — powerful, but hard for non-Git-heavy users (PMs, designers, support, QA, juniors).

Markdown documentation commonly suffers from poor collaboration, weak review workflows, unreadable diffs, unclear ownership, difficult rollback, comments fragmented across tools, and docs going stale because editing is too heavy.

VersionDocs solves this with an easy Markdown editor and structured review workflows, using `jj` locally for version control and Git for portability and sync.

---

## 3. Goals

### 3.1 Product Goals
1. Let technical teams write Markdown documents in a clean desktop editor.
2. Track every meaningful change locally using `jj`.
3. Provide simple review and approval workflows that sync through Git.
4. Provide Markdown preview and (eventually) rendered diffs.
5. Make history easy to understand and restore.
6. Sync with GitHub/GitLab without forcing users to learn Git commands.
7. Reduce documentation drift by making docs easy to update and review.

### 3.2 Business Goals
1. Ship a desktop MVP usable by individual engineers and small teams.
2. Validate demand for Git-compatible docs with better UX.
3. Position as a technical documentation **workflow** tool, not just an editor.
4. Create a foundation for future monetization (team sync services, hosted relays, enterprise).

### 3.3 Non-Goals for MVP
- Full real-time multiplayer editing
- AI writing assistant
- Complex diagram editing
- Advanced Git branching UI
- Full GitHub pull-request automation
- Complex enterprise permissions
- Public documentation hosting / custom domains
- Mobile editing experience
- Cross-workspace global search

> Note: a desktop app is now the **target**, not a non-goal (v1 listed "offline desktop app" as excluded — that line is removed).

---

## 4. Target Users

Unchanged from v1 in substance. Primary: **Software Engineers** (RFCs, ADRs, API docs, migration plans, architecture notes), **DevOps/SRE** (runbooks, incident reports), **Platform/Infra** (standards, onboarding). Secondary: **Product Managers**, **QA**, **Security**, **Engineering Managers**.

The desktop model shifts the *initial* sweet spot toward individual engineers and small co-located teams who already use Git hosting (see §18 Q10).

---

## 5. Personas

Unchanged: **Arjun** (Senior Backend Engineer), **Meera** (SRE/DevOps), **Riya** (Technical PM), **Daniel** (Engineering Manager). See v1 for full detail; their needs and frustrations are unaffected by the architecture change, except that Riya's "doesn't want to use Git directly" goal is served by the desktop app abstracting Git/`jj` behind product verbs.

---

## 6. Product Positioning

### 6.1 One-Line
VersionDocs is a Git-compatible, **local-first desktop** Markdown editor for technical teams that need reviewable, recoverable, trustworthy documentation.

### 6.2 Taglines
- Technical docs with reviewable history
- Notion-like writing, Git-grade history
- RFCs, runbooks, and architecture docs without Git pain
- Local-first docs that sync through Git

### 6.3 Core Differentiator
A structured documentation **workflow** tool — Markdown-first writing, review workflows, rendered diffs, Git-compatible storage, `jj`-powered history, restore/undo, and team ownership — that runs on your machine and stores review activity *in the repo itself*, so everything is portable and syncs through Git.

---

## 7. User Stories

The v1 user stories (§7.1–7.12) remain valid as product behavior. The acceptance criteria below are amended only where the desktop / in-repo model changes them.

- **7.1 Workspace Management** — Creating a workspace initializes a **local** `jj`/Git repo with the default folder structure; members are tracked in-repo and (for sync) on the Git host.
- **7.2 Document Creation / 7.3 Editing / 7.4 Draft Changes** — A "draft" is the current `jj` working-copy change; auto-save snapshots into it (no separate save step needed — see §8.5). Multiple concurrent drafts on one document are allowed (separate `jj` changes/bookmarks).
- **7.5 Diff View** — Raw Markdown diff in MVP; rendered Markdown diff is a later differentiator (§8.4, Risk §17.3).
- **7.6 Review Request / 7.8 Approval** — Review requests, reviewer assignments, and approvals are written as versioned artifacts under `.versiondocs/` and shared via Git. Approval gating is an in-app convention; hard enforcement is via the Git host (§8.10).
- **7.7 Comments** — Anchored to a Markdown **block/heading + content hash**, not line numbers, so they survive edits. Stored in-repo, never inserted into the document body.
- **7.9 Merge** — "Merge" moves the workspace's `main` bookmark to include the approved change and (if connected) `jj git push`es it. `jj`'s first-class conflicts mean a merge never corrupts workspace state.
- **7.10 History / 7.11 Restore** — Backed by `jj log` and the `jj` operation log; restore creates a *new* change rather than overwriting.
- **7.12 Git Sync** — Connect a Git remote; push merged changes and review artifacts; fetch others' work. Optional, but it is the channel through which multi-user collaboration happens.

---

## 8. Functional Requirements

### 8.1 Authentication — **(built)**

Authentication uses **Better Auth**, running on the `server/` backend (Hono + PostgreSQL). Status: implemented.

- **MVP:** email + password. `requireEmailVerification: false` until an email sender is configured.
- **Client:** the Tauri app uses the Better Auth **`bearer` plugin** (cookies are unreliable in the `tauri://` webview origin). The server returns the session token in the `set-auth-token` header; the client stores it in the **encrypted Tauri Stronghold vault** and sends `Authorization: Bearer <token>`.
- **Identity feeds version control:** the authenticated user's name/email become the `jj`/Git author identity and the author of review artifacts.
- **Future:** GitHub login (natural for this audience; also seeds the Git-sync identity), Google login, magic link, SSO/SAML, SCIM.

> Why a backend at all on a "desktop" app: Better Auth is server-side and cannot run inside Tauri's Rust process, so the desktop app is a *client* of a small auth service. This is the only mandatory server dependency.

### 8.2 Workspace

Each workspace = one local repository. Supports: name, description, members (advisory roles, see §8.10), local repo path, optional Git remote, file tree, change history.

Default folders:
```
docs/
rfcs/
adrs/
runbooks/
incidents/
architecture/
.versiondocs/        # review metadata (managed by the app)
```

### 8.3 Document Editor

Markdown editing, preview, auto-save (snapshots into the `jj` working copy), file rename/move/delete, formatting shortcuts, code blocks, tables. Images and other non-Markdown assets are stored in-repo (§18 Q8).

**Editor decision:** **CodeMirror 6** (source-Markdown) for the MVP. Rationale: it aligns with the Git/diff mental model and makes raw + rendered diffs tractable. A WYSIWYG/"Notion-like" surface (ProseMirror/Milkdown, as used in the sibling `meeting-notes` app) is a strong future option but is deferred to avoid fighting the diff model early. *(Reversible decision; flagged in Risk §17.3.)*

### 8.4 Markdown Preview

Headings, paragraphs, lists, tables, code/inline code, links, images, blockquotes, rules. HTML in Markdown must be sanitized (§9.3). Future: Mermaid, callouts, custom components, API-reference blocks, and **rendered Markdown diff**.

### 8.5 Version Control Layer (`jj`)

A Rust-side service wraps the `jj` CLI and exposes safe, product-level operations over Tauri IPC. **The frontend never executes raw `jj`/Git.** `jj` realities this layer relies on:

- **The working copy is a commit.** Every save auto-snapshots into the current change; there is no staging area and little notion of "unsaved." Starting a new logical change = `jj new`.
- **Change IDs are stable** across rewrites (unlike Git commit hashes) — they are the durable key we store and reference.
- **Conflicts are first-class** — recorded in commits, never blocking. This satisfies "merge failures must not corrupt state" (§9.2) and de-risks conflict handling.
- **Operation log = time travel.** `jj op log` / `jj undo` / `jj op restore` back History and Restore.
- **"Merge" = move the `main` bookmark** to include the change, then `jj git push` the bookmark. No GitHub-style merge commits for the linear docs flow.

Required operations (exposed as IPC commands): init workspace repo, create change (`jj new`), read/write file, status, diff, describe change, set bookmark / submit for review, merge (advance `main`), log/history, restore version, `jj git push`, `jj git fetch`, import existing Git repo (colocate `jj`).

### 8.6 Review Workflow

Statuses: `Draft → In Review → Changes Requested → In Review → Approved → Merged`, plus `Draft/In Review → Abandoned`.

Review state (requests, assignments, approvals) is stored as **versioned JSON artifacts under `.versiondocs/`** in the workspace repo and shared via Git push/fetch. Implications:

- Multi-user review is **eventually consistent**: you see others' comments/approvals after you fetch. This is acceptable and is surfaced clearly in the UI (sync status, "N new on remote").
- No central database is required for collaboration; the repo *is* the source of truth, and everything is portable and exportable by construction (§9.5).

### 8.7 Comments

A comment includes: author (identity), body, file path, **block anchor** (heading path + block index + content hash of the anchored text), change ID, status, created/updated timestamps. Statuses: `open`, `resolved`, `deleted`.

- Comments are stored under `.versiondocs/`, never inserted into the document body.
- **Block/content-hash anchoring** (not line numbers) keeps comments attached as the document evolves; if the anchored content changes materially, the comment is marked *outdated* rather than silently mis-pointing.

### 8.8 Notifications

- **MVP:** **sync-time, in-app** notifications — when the user fetches/syncs, the app surfaces new review requests, comments, approvals, and merges discovered in the repo. There is no push channel in the MVP (no always-on server for it).
- **Future:** an optional backend relay (email/Slack/Teams/GitHub) — this is a natural second use of the existing `server/` backend if real-time push is desired.

### 8.9 Search

- **MVP:** search file names, document titles, and document content **within the current workspace** (local index).
- **Future:** semantic search, search by author/status, stale-doc search, unresolved-comment search.

### 8.10 Permissions / Roles

Roles — **Owner, Editor, Reviewer, Viewer** — define in-app capabilities and intent (who *should* review/merge). 

**Honest enforcement boundary:** a desktop client cannot prevent a user who has the repo on disk from editing files or running Git. Therefore:
- In-app, roles gate UI affordances and the review convention (e.g. "merge needs approval").
- **Real enforcement is delegated to the Git host** — branch protection on `main`, required reviews, and CODEOWNERS. The app helps configure these.

This replaces v1's implication that the client enforces access control.

---

## 9. Non-Functional Requirements

### 9.1 Performance
Document open < 1s for typical files; instant typing; diff < 3s for normal docs; file tree < 1s for workspaces under 1,000 files; warn on files > 1 MB. (All local operations — easily met on desktop.)

### 9.2 Reliability
No lost edits on app restart (working-copy auto-snapshot + Stronghold-persisted session); auto-save failures visible; VCS operations atomic at the product level; **merges never corrupt state** (`jj` first-class conflicts); restore is non-destructive (new change).

### 9.3 Security
- **Path-traversal protection:** all file paths crossing the IPC boundary into the Rust core must be validated to stay within the workspace root.
- **Tauri capability scoping:** the `fs`/`store`/`stronghold` permissions are allow-listed in `src-tauri/capabilities/`.
- **Markdown rendering sanitizes HTML.**
- **Secrets at rest:** session tokens and Git credentials are stored in the **encrypted Stronghold vault**, not plaintext. (Note: the vault password is currently kept via plugin-store; tying it to an OS keychain/passphrase is a hardening follow-up.)
- **Auth transport:** bearer tokens over the backend; `trustedOrigins` and CORS `exposeHeaders` whitelist only known app origins.
- Audit-relevant actions are recorded in the `jj` operation log and the in-repo review artifacts.

> Removed from v1: "users can only access workspaces they belong to" as a *client-enforced* guarantee — on desktop, access equals filesystem access. Multi-user access control is a Git-host concern (§8.10).

### 9.4 Scalability
Per-machine, single-user runtime; "scale" is about repo size and sync, not concurrent server load. Targets: workspaces of 1,000–10,000 Markdown files; Git sync handling typical team docs repos. No queue workers, repo sharding, or object storage required for the MVP. (A future team-sync/relay service would reintroduce server scaling concerns — out of scope here.)

### 9.5 Portability
Portability is now intrinsic: documents are plain Markdown files; the workspace is a standard Git repo; review metadata is committed JSON under `.versiondocs/`. Export = the repo itself (or `git archive`/ZIP). Nothing proprietary is required to read the docs or the review history.

---

## 10. Technical Architecture

### 10.1 High-Level

```
┌─────────────────────────────────────────────────────────┐
│  VersionDocs Desktop App (Tauri)                         │
│                                                          │
│  React + Vite + Tailwind/shadcn UI                       │
│    • CodeMirror editor / Markdown preview                │
│    • Auth client (Better Auth, bearer + Stronghold)      │
│            │ Tauri IPC                                    │
│  Rust core │                                             │
│    • WorkspaceService    • DocumentService               │
│    • VersionControlService (jj wrapper)                  │
│    • ReviewService (reads/writes .versiondocs/)          │
└───────────┬───────────────────────────────┬─────────────┘
            │ local filesystem               │ HTTPS (auth only)
            ▼                                 ▼
   per-workspace jj + git repos      Thin Backend (server/)
            │                          Hono + Better Auth + Postgres
            ▼
   Git remote (GitHub/GitLab)  ◄── sync (push/fetch): docs + review state
```

### 10.2 Stack

**Desktop app:** Tauri 2 · React 19 · Vite · TypeScript · Tailwind v4 + shadcn · CodeMirror 6 · a Markdown renderer (sanitized). VCS via the system `jj` binary invoked from Rust.

**Backend (`server/`, auth only):** Node · TypeScript · **Hono** · **Better Auth** · **PostgreSQL** (`pg`). Deployable as a small container.

**Local storage:** the filesystem (repos) + Tauri Stronghold (secrets) + optional local SQLite/Tauri-store for caches and notification read-state.

> Note: v1's Redis/BullMQ/object-storage/Next.js stack is removed — none are needed for the desktop MVP.

### 10.3 Repository Structure

One repo per workspace (§18 Q1), colocated `jj` + Git:
```
~/Library/Application Support/VersionDocs/workspaces/{workspace_id}/repo/
  .git/
  .jj/
  .versiondocs/
    workspace.json          # name, description, members (advisory), settings
    changes/{changeId}.json # review request, status, reviewers
    comments/{id}.json      # block-anchored comments
  docs/  rfcs/  adrs/  runbooks/  incidents/  architecture/
```

### 10.4 Services

- **WorkspaceService (Rust):** create workspace, init repo, manage `.versiondocs/workspace.json`, list files, read documents, settings.
- **DocumentService (Rust):** create/update/rename/delete docs, render Markdown (sanitized), local search.
- **VersionControlService (Rust):** the *only* place that shells out to `jj`/Git. Init, change CRUD, diff, merge (advance bookmark), restore, `jj git push/fetch`, import. Strict command allow-list; every op recorded.
- **ReviewService (Rust/TS):** create review requests, assignments, approvals, and comments as `.versiondocs/` artifacts; compute review status; diff local vs fetched state.
- **Auth (backend):** Better Auth on `server/` — the only networked dependency.
- **NotificationService (app):** derive sync-time notifications from newly-fetched review artifacts; future backend relay.

---

## 11. Data Model

Two stores, by purpose:

### 11.A Identity — PostgreSQL (Better Auth, on the backend) — **(exists)**
Better Auth manages and migrates these: `user`, `session`, `account`, `verification`. Do not hand-edit; manage via `pnpm run auth:migrate`. The app only consumes the authenticated identity (id, name, email).

### 11.B Review & workspace state — in-repo JSON under `.versiondocs/` (versioned, Git-synced)

These replace v1's server-side `workspaces`, `documents`, `changes`, `change_files`, `review_requests`, `review_assignments`, `comments`, `operations`, `notifications` tables. Much of the "changes/operations" data is **derived from `jj` itself** (change IDs, status via bookmarks, history via `jj log`/op log) rather than duplicated.

```jsonc
// .versiondocs/workspace.json
{ "id": "...", "name": "...", "description": "...",
  "members": [{ "userId": "...", "email": "...", "role": "owner|editor|reviewer|viewer" }],
  "gitRemoteUrl": "...|null" }

// .versiondocs/changes/{jjChangeId}.json
{ "jjChangeId": "...", "title": "...", "description": "...",
  "authorEmail": "...", "status": "draft|in_review|changes_requested|approved|merged|abandoned",
  "bookmark": "...", "reviewers": [{ "email": "...", "status": "pending|approved|changes_requested|dismissed" }],
  "createdAt": "...", "updatedAt": "...", "mergedAt": "...|null" }

// .versiondocs/comments/{id}.json
{ "id": "...", "jjChangeId": "...", "filePath": "...",
  "anchor": { "headingPath": ["…"], "blockIndex": 3, "contentHash": "sha256:…" },
  "body": "...", "authorEmail": "...", "status": "open|resolved|deleted",
  "createdAt": "...", "updatedAt": "..." }
```

Notes: identifiers reference `jj` **change IDs** (stable), not Git/revision hashes; `base_revision` from v1 is dropped (anchor to change IDs/bookmarks). Local-only state (caches, notification read-state, UI prefs) lives in app storage, never the repo.

---

## 12. Interface (replaces v1's REST API)

### 12.A Tauri IPC commands (app ↔ Rust core)
Command-style, not HTTP. Indicative surface:

```
workspace_create | workspace_list | workspace_get | workspace_update | workspace_delete
workspace_members_list | workspace_members_set

document_tree | document_read | document_create | document_write
document_rename | document_delete | document_render | document_search

change_create | change_list | change_get | change_describe
change_abandon | change_merge | change_diff

review_request | review_approve | review_request_changes
comment_list | comment_create | comment_update | comment_resolve | comment_delete

history_list | version_get | document_restore

git_connect | git_fetch | git_push | git_status | git_import
```

### 12.B Auth HTTP endpoints (app ↔ backend, Better Auth) — **(exists)**
```
POST /api/auth/sign-up/email
POST /api/auth/sign-in/email
POST /api/auth/sign-out
GET  /api/auth/get-session
GET  /health
```

---

## 13. UX Requirements

Largely as v1. Primary navigation: **Workspace · Documents · Changes · Reviews · History · Settings.**

- **Document page:** left file tree · center CodeMirror editor · right preview / comments / metadata · top bar Save·Diff·Request Review. Plus a **sync status** affordance (ahead/behind remote, last fetch).
- **Change review page:** title, author, status, reviewers, changed files, raw diff (rendered diff later), comments, Approve / Request Changes / Merge.
- **History page:** timeline of merged changes (from `jj log`), author, timestamp, changed files, summary, View diff, Restore.
- **Empty states:** no documents / no reviews / **not connected to Git** ("Connect a Git remote to sync your docs and collaborate"). Auth has a sign-in / sign-up screen (built).

---

## 14. MVP Scope

### 14.1 Must-have
1. **Authentication (Better Auth, email/password) — DONE**
2. Workspace creation + local repo init (`jj`)
3. File tree
4. Markdown document CRUD
5. Markdown editor (CodeMirror) + preview
6. Auto-save (working-copy snapshot)
7. Change description
8. Raw Markdown diff
9. Review request + reviewer assignment (in-repo artifacts)
10. Comments (block-anchored, in-repo)
11. Approve / Request changes
12. Merge (advance `main` bookmark)
13. Document history (`jj log` / op log)
14. Restore previous version (new change)
15. Advisory roles
16. Git remote connect + push/fetch (incl. review artifacts)
17. Path-traversal & HTML-sanitization hardening

### 14.2 Exclusions
Real-time multiplayer; Slack/Teams/email push; GitHub PR creation; AI assistant; advanced/global search; SSO; audit-log UI; public publishing; mobile; Mermaid; branch visualization; full conflict-resolution UI; backend notification relay.

---

## 15. Future Features
Real-time collaboration (Yjs, snapshotting into `jj`); GitHub PR integration (create PR from approved change, import repos, GitHub App auth); AI documentation assistant; documentation-health dashboard; enterprise (SSO/SAML, SCIM, audit logs, self-hosting, custom roles, approval policies); optional **team-sync/notification relay** service (the scalable-server story, if/when push and presence are needed).

---

## 16. Success Metrics

### 16.1 Activation (recalibrated for desktop / possibly single-user first)
Install → create workspace → create first doc → first change merged → (if collaborating) first Git remote connected.
Target: **40% of installs merge one change within 7 days**; among teams, first review approved within 14 days.

### 16.2 Engagement
WAU; docs edited/week; review requests; comments; changes merged; restores; **sync events (push/fetch)**.

### 16.3 Quality
% docs with owners; % reviewed in last 90 days; time-to-review; time-to-merge; unresolved comments; abandoned drafts.

### 16.4 Retention
Team retention at 4/8 weeks; weekly active workspaces; docs per workspace; merged changes per workspace.

---

## 17. Key Risks

- **17.1 Users won't understand `jj`** — hide it entirely behind Draft/Review/Merge/Restore; advanced VCS optional. (Mitigated by §8.5 product framing.)
- **17.2 Conflicts** — `jj`'s first-class conflicts make this far less scary than v1 assumed: merges don't block or corrupt; surface conflicts as a normal, recoverable state. No document locking (§18 Q6).
- **17.3 Differentiation / headline features** — the **rendered Markdown diff** is the high-value, high-effort differentiator and needs its own spike; the **CodeMirror-vs-WYSIWYG** choice (§8.3) pulls against the "Notion-like" promise and may need revisiting.
- **17.4 `jj` CLI wrapper fragility** — centralize in VersionControlService, strict allow-list, integration tests per workflow, record operations; never expose raw command execution.
- **17.5 Eventual-consistency of in-repo review state** — comments/approvals only appear after fetch; mitigate with clear sync status and "new on remote" prompts. A backend relay (future) can add immediacy if needed.

---

## 18. Open Questions — **resolved**

| # | Question | Decision |
|---|----------|----------|
| 1 | Repo per workspace vs project | **One repo per workspace.** |
| 2 | Git sync required or optional | **Optional**, but it is the only multi-user sync channel (single-user until connected). |
| 3 | Import existing GitHub Markdown repos | **Yes, early** — colocate `jj` over an existing Git repo. |
| 4 | Comment anchoring | **Block/heading + content hash** (not line numbers). |
| 5 | Merges require approval by default | **Advisory in-app default**, hard-enforced via Git-host branch protection. |
| 6 | Lock docs during review | **No locks** — `jj` first-class conflicts make them unnecessary. |
| 7 | Multiple drafts per doc | **Yes** — multiple `jj` changes/bookmarks. |
| 8 | Non-Markdown assets (images) | **Yes, stored in-repo.** |
| 9 | Review metadata: DB-only or in-repo | **In-repo** (`.versiondocs/`), synced via Git. *(Keystone.)* |
| 10 | First target customer | **Solo-leaning engineers writing RFCs/ADRs**, expanding to small teams. |

---

## 19. Suggested MVP Build Plan

### Phase 0 — Foundation scaffolding — **DONE**
Tailwind + shadcn; **Better Auth** (email/password) backend in `server/`; Tauri bearer + Stronghold session storage.

### Phase 1 — Workspaces & editing
Workspace creation + `jj` repo init; file tree; Markdown CRUD; CodeMirror editor + preview; auto-save (working-copy snapshot).
> Outcome: a signed-in user can create a workspace and edit Markdown docs locally.

### Phase 2 — Versioning
VersionControlService (`jj` wrapper); change description; raw diff; history (`jj log` / op log).
> Outcome: edits are tracked as versioned changes with visible history.

### Phase 3 — Review workflow (in-repo)
Review requests, reviewers, block-anchored comments, approve / request changes, merge (advance bookmark) — all as `.versiondocs/` artifacts.
> Outcome: a team can review and merge documentation changes.

### Phase 4 — Restore & Git sync
Restore previous version; Git remote connect; push/fetch of docs **and** review artifacts; sync status.
> Outcome: docs are recoverable and collaboration works through Git.

### Phase 5 — Polish
Rendered diff; sync-time notifications; empty states; local search; error handling; path/HTML security hardening.
> Outcome: MVP usable by small technical teams.

---

## 20. Acceptance Criteria for MVP Launch

1. A user can sign in (Better Auth). **(done)**
2. A user can create a workspace (local `jj` repo).
3. A user can create and edit Markdown documents.
4. Edits are tracked as `jj` changes (working-copy snapshots).
5. A user can view a raw diff for a change.
6. A user can request review and assign reviewers.
7. A reviewer can comment (block-anchored).
8. A reviewer can approve.
9. An approved change can be merged (bookmark advanced).
10. Merged history is visible (`jj log`).
11. A previous version can be restored via a new change.
12. Advisory roles are reflected in the UI.
13. A workspace can connect to Git and push/fetch docs + review state.
14. Path access is sanitized; rendered HTML is sanitized; secrets are in Stronghold.
15. The product is usable without knowing `jj` or Git commands.

---

## 21. Example End-to-End Flow

1. Criston signs in (Better Auth).
2. Creates workspace `Platform Docs` → local `jj`/Git repo initialized.
3. Creates `rfcs/rfc-001-docling-pdf-tagging-api.md` and writes the RFC.
4. Auto-save snapshots into the working-copy change; a draft exists.
5. Opens the diff view (raw Markdown).
6. Requests review from the backend team; a `.versiondocs/changes/{id}.json` artifact is written.
7. Connects the workspace to GitHub and pushes; reviewers fetch.
8. A reviewer comments on a section (block-anchored, committed under `.versiondocs/`) and pushes.
9. Criston fetches, sees the comment, updates the doc.
10. Reviewer fetches, approves; pushes the approval.
11. Criston merges — `main` bookmark advances to include the change.
12. `jj git push` updates the remote; the merge appears in history (`jj log`).

---

## 22. Product Summary

VersionDocs helps technical teams write, review, approve, and maintain Markdown documentation with confidence — as a **local-first desktop app** with the simplicity of a collaborative editor and the safety of version control.

The MVP focuses on: Markdown editing · working-copy changes · review workflow · diffs · merge · history · restore · Git sync. Version-control complexity is hidden behind product verbs; review activity lives in the repo and travels through Git; the only server dependency is authentication.
