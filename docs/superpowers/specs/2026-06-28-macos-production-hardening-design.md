# VersionDocs macOS Production Design

**Status:** Approved architecture, pending written-spec review
**Date:** 2026-06-28
**Product source:** `docs/PRD.md` plus the user-supplied original Product Requirements Document
**Launch target:** Production macOS application

## 1. Product Definition

VersionDocs is a collaborative Markdown workspace for technical teams. It
combines a low-friction writing experience with Git-grade change tracking,
review, approval, history, restoration, and optional GitHub or GitLab sync.

The product vocabulary is:

- **Workspace:** a local Markdown repository.
- **Document:** a Markdown file or repository asset.
- **Draft:** a user-facing logical change backed by a `jj` change.
- **Review:** an immutable revision submitted to named reviewers.
- **Approve / Request Changes:** review decisions bound to submitted content.
- **Merge:** advance the workspace's main bookmark after policy validation.
- **History:** understandable document and workspace change history.
- **Restore:** create a new draft whose content comes from an earlier revision.
- **Sync:** exchange documents and portable review records through Git.

Users never need to understand staging, revsets, rebases, commit hashes, or Git
commands to complete the normal workflow.

## 2. Scope

### 2.1 Production launch features

The macOS release includes:

1. Local workspace creation and existing Git repository import.
2. Markdown and asset file tree with create, rename, move, trash, and restore.
3. CodeMirror Markdown editing, formatting commands, preview, Mermaid, images,
   tables, task lists, links, code blocks, and callout-compatible HTML.
4. Debounced autosave, crash recovery, external-change detection, and explicit
   persistence status.
5. User-facing drafts backed by `jj`.
6. Draft description, changed-file summary, raw diff, and rendered Markdown
   diff.
7. Review requests, reviewer assignment, block-anchored comments, change
   requests, approvals, approval invalidation, abandonment, and merge.
8. Workspace and document history with non-destructive restore.
9. Optional GitHub/GitLab-compatible Git remotes, fetch, push, incoming-change
   detection, authentication handling, and conflict presentation.
10. Workspace content search, review search, and actionable sync-time
    notifications.
11. Advisory Owner, Editor, Reviewer, and Viewer roles, with Git-host
    protection as the hard enforcement boundary.
12. Offline local editing and history access.
13. Identity-backed collaboration through the Better Auth service.
14. Signed, notarized, automatically updateable macOS distribution.

### 2.2 Explicit exclusions

The launch does not include simultaneous character-level multiplayer editing,
mobile clients, public documentation hosting, AI writing, SAML/SCIM, custom
enterprise policy languages, or a hosted document database.

## 3. Product and Safety Invariants

1. A confirmed edit is never lost during normal use, app termination, or
   recoverable process failure.
2. Local documents remain accessible without the auth service.
3. Every document-changing action belongs to a visible draft.
4. An approval authorizes one immutable submitted revision only.
5. Rewriting approved content invalidates prior approval.
6. Merge never silently overwrites local or remote changes.
7. Restore always creates a new draft and never rewrites history.
8. Review metadata remains portable, inspectable JSON inside the Git
   repository.
9. No filesystem operation can escape a registered workspace.
10. The renderer cannot claim another user's identity.
11. Secrets never enter repository data, renderer persistence, logs, command
    arguments, or crash reports.
12. All executable and update artifacts are signed and verified.

## 4. System Architecture

### 4.1 Components

#### React renderer

Owns presentation and ephemeral interaction state:

- workspace/dashboard UI;
- CodeMirror editor;
- preview and rendered diff presentation;
- review and comment interfaces;
- history, search, notifications, and settings;
- accessibility and keyboard interaction.

It calls typed product-level IPC commands. It never executes filesystem, Git,
or `jj` commands and never supplies authoritative identity fields.

#### Rust application core

Owns trusted local behavior:

- workspace registry and repository lifecycle;
- safe document and asset access;
- autosave, recovery, and filesystem watching;
- serialized VCS operations;
- bundled `jj` execution;
- review event storage and reduction;
- sync, merge, restore, and conflict validation;
- local/verified identity selection;
- Keychain access and diagnostics.

#### Authentication service

Hono, Better Auth, and PostgreSQL provide:

- registration, sign-in, password reset, and email verification;
- revocable sessions;
- stable user IDs and verified collaboration identity;
- short-lived signed offline identity assertions.

The service does not store documents, drafts, comments, or repository history.

#### Git host

GitHub, GitLab, or another compatible host provides:

- remote repository storage;
- organization access control;
- branch protection and CODEOWNERS enforcement;
- collaboration transport.

### 4.2 Local application data

SQLite stores local-only data:

- registered workspace paths and IDs;
- UI settings;
- autosave recovery records;
- sync cursors and notification read state;
- cached search index metadata;
- schema and migration versions;
- non-secret identity cache metadata.

Documents and portable review history are not stored exclusively in SQLite.
The repository remains sufficient to read all documents and reconstruct review
history without VersionDocs.

### 4.3 Per-workspace actor

Every open workspace has one Rust actor/async mutex. It serializes document
writes, `jj` mutations, review-event writes, fetch, merge, restore, and push.
Safe reads may run concurrently only when they cannot observe a partial
transaction.

Long operations expose progress and cancellation. Cancellation ends at a safe
operation boundary and never kills a repository mutation mid-write.

## 5. Workspace Lifecycle

### 5.1 Create

Creating a workspace:

1. validates name and destination;
2. creates the repository directory;
3. initializes colocated Git and `jj`;
4. creates the default document folders;
5. writes versioned `.versiondocs/workspace.json`;
6. creates the review-event layout;
7. records the workspace transactionally in SQLite;
8. creates the initial main bookmark and working draft.

Failures roll back both filesystem and registry state.

### 5.2 Import

The user chooses an existing local Git repository or clones an HTTPS/SSH
remote. Import:

- verifies the directory and Git repository;
- checks for unsafe submodules, hooks, and external transport configuration;
- initializes colocated `jj` when absent;
- detects the default branch/bookmark;
- scans Markdown/assets without modifying tracked content;
- previews any VersionDocs metadata migration;
- registers only after validation succeeds.

### 5.3 Delete

“Remove workspace” unregisters it without deleting files. “Delete permanently”
requires typing the workspace name, displays the repository path and unsynced
state, and succeeds only after filesystem deletion succeeds.

## 6. Document Experience

### 6.1 File model

The visible tree includes Markdown and supported repository assets while hiding
`.git`, `.jj`, and managed `.versiondocs` internals. File operations reject
reserved names, invalid macOS names, duplicate targets, and paths outside the
workspace.

Delete moves content into a recoverable workspace trash draft. Permanent trash
emptying is explicit.

### 6.2 Editor

CodeMirror provides:

- Markdown syntax highlighting;
- undo/redo;
- headings, emphasis, links, lists, task lists, blockquotes, fenced code,
  tables, and formatting shortcuts;
- find/replace;
- line and document navigation;
- drag/drop or picker-based image insertion;
- keyboard-accessible save, preview, diff, and review actions.

Files larger than 1 MB display a warning and may disable expensive live
rendering while preserving editing.

### 6.3 Preview

Rust parses Markdown and sanitizes generated HTML. The renderer supports:

- headings, lists, tables, tasks, code, quotes, links, images, footnotes, and
  heading attributes;
- fenced Mermaid diagrams rendered with strict Mermaid security;
- repository-relative images through a workspace-scoped asset protocol;
- link confirmation for external protocols.

Preview rendering is generation-based: a stale asynchronous result cannot
replace newer content.

### 6.4 Autosave

Editor persistence states are:

`clean → dirty → saving → saved` and `save_failed`.

After 500 ms without input:

1. the renderer sends content, document generation, and last-known disk hash;
2. Rust records a recovery journal entry;
3. Rust compares the disk hash to detect external changes;
4. Rust writes a temporary sibling file, flushes, renames, and syncs the
   directory where supported;
5. `jj` snapshots the working copy;
6. Rust returns persisted content and revision hashes;
7. the renderer clears dirty state only for the matching generation;
8. the journal entry is removed.

One save runs per document. Newer generations queue behind it. Navigation,
window close, suspend, and app shutdown flush immediately. Failed flushes
present Retry, Export Recovery Copy, or Discard.

### 6.5 Crash and conflict recovery

At launch, recovery records are compared with disk hashes. Divergent buffers
are offered for recovery and are never applied silently.

A filesystem watcher detects external modification, rename, creation, and
deletion. Clean documents reload. Dirty documents offer local, disk, and
three-way comparison choices.

## 7. Safe Filesystem Boundary

All IPC paths use a validated relative-path Rust type. It rejects:

- absolute paths and platform prefixes;
- `..`, NUL, and empty terminal names;
- `.git`, `.jj`, and managed `.versiondocs` access;
- symlink traversal;
- paths whose closest existing ancestor escapes the canonical workspace.

Operations open the trusted workspace directory and resolve relative to it.
Existing and not-yet-existing destinations receive the same ancestor and
symlink validation. Atomic writes preserve permissions and avoid following a
swapped symlink.

Asset serving is enabled only for registered workspace roots.

## 8. Draft and Version-Control Model

### 8.1 Identifiers

- **Change ID:** stable logical draft identity shown to users.
- **Commit ID:** immutable submitted repository revision.
- **Tree hash:** immutable content identity.
- **Review ID:** stable review lifecycle identity.

Stable `jj` change IDs are never used alone as proof of approved content.

### 8.2 Bundled `jj`

Pinned Apple Silicon and Intel `jj` binaries ship as signed Tauri sidecars.
Production resolves only the bundled executable. Development may opt into a
supported system binary.

The process adapter:

- never invokes a shell;
- checks exit status before parsing;
- validates stdout format and UTF-8;
- applies timeouts and output limits;
- disables external Git transport helpers;
- redacts credentials, paths, and document content from diagnostics;
- returns typed errors and operation IDs.

### 8.3 Draft workflow

The current working copy is the active draft. Creating a draft runs `jj new`
and records a user-facing title. The Changes view shows author, description,
changed files, sync state, review state, and conflicts.

Abandon requires confirmation and explains affected descendants. Draft
description changes are separate from document autosave state.

## 9. Diff Experience

### 9.1 Raw diff

The raw view presents file-grouped additions, deletions, renames, and binary
asset changes. It supports keyboard navigation and large-diff truncation with
explicit expansion.

### 9.2 Rendered Markdown diff

The rendered view parses before/after Markdown into block-level structures and
matches blocks using heading path, normalized content, and order. It displays:

- inserted and removed blocks;
- inline word changes for comparable text blocks;
- table row/cell changes;
- code blocks as source diffs;
- changed image references;
- Mermaid source changes with before/after previews.

Ambiguous structural matches fall back to raw diff rather than presenting a
misleading rendered comparison.

## 10. Portable Review Model

### 10.1 Repository layout

Portable metadata remains JSON under `.versiondocs/`:

```text
.versiondocs/
  workspace.json
  schema.json
  reviews/
    events/
      {event-id}.json
```

Events are committed through a dedicated `versiondocs/reviews` bookmark/ref so
review activity does not mutate the document draft being reviewed. It remains
inside the same Git repository and travels through ordinary Git fetch/push.

### 10.2 Events

Append-only event types:

- review requested or resubmitted;
- reviewer assigned or removed;
- comment created, edited, resolved, reopened, or deleted;
- changes requested or dismissed;
- approval granted or revoked;
- review superseded;
- merged or abandoned.

Each event has a schema version, UUID, review ID, stable change ID, immutable
commit/tree identity where applicable, actor user ID/email, timestamp, and
event-specific payload.

Derived state is rebuilt deterministically. Independent concurrent events merge
by filename/event ID. Corrections append events; they do not rewrite history.

### 10.3 Review submission

Requesting review:

1. flushes pending saves;
2. resolves immutable commit and tree identity;
3. records the base revision;
4. validates assigned reviewers and workspace membership;
5. appends the review event;
6. creates a fresh author draft if further editing continues;
7. offers to sync the review metadata.

### 10.4 Comments

Comments anchor to file path, heading path, block index, selected text when
present, and normalized block hash. Re-anchoring uses exact hash, then heading
and neighboring-block context. Uncertain matches are marked outdated.

Comment authorship comes from the Rust identity service. Comment deletion is a
tombstone event so synchronized history remains deterministic.

### 10.5 Decisions and invalidation

Reviewer actions are allowed only for assigned reviewers with verified
identity. Approval records the submitted commit ID and tree hash. Any
resubmission or content rewrite supersedes it. Open change requests prevent
merge.

### 10.6 Merge

Merge:

1. flushes saves and fetches when online;
2. confirms the reviewed immutable revision still exists;
3. recomputes and matches its tree hash;
4. validates approvals, roles, and open threads;
5. checks the base and current main bookmark;
6. detects conflicts and remote movement;
7. advances the local bookmark;
8. appends the merge event;
9. pushes with expected-remote-state protection when requested.

Remote races never force-push. A failed push leaves a visible, recoverable local
merge state.

## 11. History and Restore

History combines `jj log`, operation-log data, review events, and file changes
into a user-facing timeline. It supports workspace history and per-document
history.

Restore previews the selected revision, creates a new draft, restores selected
documents or the workspace tree into it, and describes the source revision.
The original revision and current main remain unchanged.

## 12. Git Sync

### 12.1 Connection

Supported remote forms are explicit HTTPS and SSH Git URLs. Credentials in URLs
and Git `ext` transports are rejected. The user verifies the remote before the
first push.

### 12.2 Authentication

Git uses the macOS credential helper or a narrow Keychain-backed askpass
process. Tokens and keys never cross the renderer or appear in process
arguments.

### 12.3 State machine

Sync states are:

`offline`, `not_connected`, `idle`, `fetching`, `incoming`, `conflicted`,
`ahead`, `behind`, `diverged`, `pushing`, `authentication_required`, and
`failed`.

Fetch never overwrites dirty buffers. It imports remote Git state into `jj`,
derives incoming documents and review events, refreshes notifications, and
surfaces conflicts. Push previews bookmarks and review metadata being
published.

## 13. Search, Notifications, and Ownership

### 13.1 Search

Workspace search covers filenames, Markdown titles, headings, and content.
Results include a safe Unicode-aware snippet and navigate to the matching
document/heading. Review filters cover status, reviewer, author, and unresolved
comments.

The initial implementation may scan in Rust; SQLite FTS is introduced when
measured workspace size requires it. Search excludes VCS and managed metadata
unless explicitly searching reviews.

### 13.2 Notifications

After fetch, new review requests, assignments, comments, change requests,
approvals, superseded approvals, conflicts, and merges become local
notifications. Read state is device-local SQLite data. No push backend is
required for launch.

### 13.3 Roles

Owner, Editor, Reviewer, and Viewer roles gate product actions and communicate
intent. The app clearly states that local filesystem access cannot be revoked.
For connected repositories, setup checks explain Git-host membership,
CODEOWNERS, and branch-protection requirements.

## 14. Identity and Offline Behavior

Users can create, import, edit, diff, search, inspect history, and restore local
workspaces without an account.

Identity-backed review and team sync require a valid Better Auth session or an
unexpired signed offline identity assertion from a prior session. The assertion
contains user ID, verified email, issue/expiry times, and key ID. Rust validates
it and supplies authoritative actor identity to review commands.

The renderer never sends `authorEmail` or `reviewerEmail` as an authority claim.

## 15. Secrets and Application Security

Auth tokens, offline assertions, and Git credentials use macOS Keychain-backed
storage. Stronghold may store encrypted structured values, but its unlock secret
comes from Keychain rather than ordinary plugin storage.

Production enables a restrictive CSP:

- bundled scripts/styles only;
- required Tauri IPC endpoints;
- approved HTTPS auth/update hosts;
- workspace-scoped image assets and necessary safe data/blob images;
- no remote scripts or arbitrary frames.

Tauri capabilities grant only required commands and plugin operations to the
main webview. Custom commands are allow-listed in the application manifest.
IPC inputs have explicit type, length, collection-count, and content limits.

Browser-development token fallback is disabled in production. Markdown HTML,
URLs, image references, and Mermaid output receive defense-in-depth
sanitization.

## 16. Hosted Service

The auth service is compiled JavaScript in a minimal non-root container behind
TLS with managed PostgreSQL.

It:

- rejects missing/unsafe production configuration at startup;
- separates development and production origin lists;
- contains no production localhost origin;
- uses database-backed rate limits;
- trusts only configured reverse-proxy IP headers;
- uses bounded database pools and graceful shutdown;
- runs migrations as an explicit deployment step;
- exposes liveness and database-aware readiness;
- produces structured, redacted logs;
- supports secret rotation and session revocation;
- has automated backup and restore tests.

Public registration requires email verification and password reset. Before
email delivery is operational, registration is invite-only.

## 17. Performance and Accessibility

Targets:

- typical document open below 1 second;
- typing never waits on preview, disk, network, or `jj`;
- preview refresh below 500 ms after debounce for typical documents;
- typical diff below 3 seconds;
- file tree below 1 second for 1,000 files;
- usable workspaces up to 10,000 Markdown files;
- all primary workflows keyboard accessible;
- semantic labels, visible focus, contrast, reduced-motion support, and screen
  reader announcements for save/sync state.

Expensive work runs outside React render and is cancellable or generation-based.
Mermaid and rendered-diff code are lazily loaded.

## 18. Data Migration

Migration is transactional and idempotent:

1. back up `workspaces.json`;
2. import valid registry records into SQLite;
3. canonicalize and validate workspace paths;
4. inspect legacy `.versiondocs/changes` and `comments`;
5. convert them into append-only legacy-import events;
6. bind events to immutable revisions when determinable;
7. mark unverifiable historical approvals as non-authorizing legacy records;
8. preserve original files until validation and user-confirmed cleanup;
9. record schema version and migration result.

Failure leaves existing workspace files usable.

## 19. Error Handling and Diagnostics

All core operations return typed error codes, safe user messages, optional
recovery actions, and correlation IDs. Raw stderr, database errors, tokens,
remote credentials, and document contents do not cross into user-visible or
telemetry logs.

Expected states such as offline, conflict, authentication expiry, remote race,
and external file modification have dedicated UI rather than generic errors.

Crash reporting and product telemetry are opt-in. Paths are reduced to
non-identifying workspace/file categories, and document bodies are never
captured.

## 20. Test Strategy

### 20.1 Rust unit tests

Cover:

- path normalization and symlink escapes;
- atomic writes and injected failures;
- save generations and recovery transitions;
- process failure/status/output validation;
- review-event validation and deterministic reduction;
- approval invalidation;
- merge and sync preconditions;
- URL/protocol restrictions;
- migrations.

### 20.2 Rust integration tests

Temporary repositories and fake executables cover VCS workflows, cancellation,
timeouts, concurrent operations, fetch/push races, conflicts, review refs,
history, restore, and workspace import. Opt-in tests exercise each bundled real
`jj` binary.

### 20.3 Renderer tests

Vitest and Testing Library cover editor state, autosave, recovery prompts,
preview/Mermaid generations, raw/rendered diffs, review actions, invalidated
approvals, search, notifications, sync states, offline launch, accessibility,
and destructive confirmations.

### 20.4 Server tests

Cover configuration rejection, trusted origins, registration policy,
authentication, session revocation, identity assertions, rate limiting,
health/readiness, and database failures.

### 20.5 End-to-end tests

On macOS:

- create/import workspace;
- edit and recover after forced termination;
- handle external changes;
- submit, comment, request changes, resubmit, approve, and merge;
- invalidate approval after rewriting content;
- fetch/push and resolve a simulated remote race;
- search and restore;
- launch and edit offline;
- reject an invalid updater signature.

## 21. CI and Dependency Governance

Pull-request CI runs:

- formatting and linting;
- TypeScript type checks;
- Rust unit/integration tests;
- renderer/server tests;
- production builds;
- dependency vulnerability audits;
- secret scanning;
- license policy checks;
- generated schema drift checks.

High or critical vulnerabilities block release. Dependencies and toolchains are
pinned through lockfiles and approved build-script policy. Renovation updates
run through the same test suite.

## 22. macOS Packaging and Updates

Release CI builds signed Apple Silicon and Intel artifacts or a verified
universal bundle. It bundles the matching signed `jj` sidecar, creates a DMG,
notarizes and staples it, then verifies:

- nested and top-level code signatures;
- hardened runtime and entitlements;
- Gatekeeper acceptance;
- notarization ticket;
- clean-machine installation and launch.

The updater accepts only signed manifests and artifacts from the configured
HTTPS endpoint. Releases support staged rollout. Rollback means withdrawing the
bad manifest and publishing a higher-version fixed artifact; automatic
downgrade is not attempted.

## 23. Feature-to-PRD Traceability

| PRD requirement | Design section | Release evidence |
|---|---|---|
| Workspace create/import | §5 | Integration and E2E tests |
| Markdown CRUD and assets | §6 | Renderer/Rust/E2E tests |
| Autosave and no lost edits | §6.4–6.5 | Crash-injection E2E |
| Every edit belongs to a change | §8 | Repository integration tests |
| Preview and Mermaid | §6.3 | Generation/security tests |
| Raw and rendered diff | §9 | Fixture and accessibility tests |
| Review requests/reviewers | §10 | Event reduction and E2E |
| Block comments | §10.4 | Anchor/outdated-comment tests |
| Approve/request changes | §10.5 | Identity/invalidation tests |
| Merge | §10.6 | Remote-race and policy tests |
| History and restore | §11 | Non-destructive restore tests |
| GitHub/GitLab sync | §12 | Fetch/push/conflict tests |
| Search and notifications | §13 | Search/event-cursor tests |
| Permissions/ownership | §13.3 | Role and Git-host setup tests |
| Offline use | §14 | Offline launch E2E |
| Unsafe path prevention | §7 | Symlink/traversal tests |
| Hidden VCS complexity | §§1, 8, 12 | Usability acceptance |
| Production macOS delivery | §22 | Signing/notarization checks |

## 24. Release Acceptance

VersionDocs is production-ready only when:

1. Every traceability row has passing automated evidence.
2. Repeated forced-termination tests lose no confirmed edit.
3. Symlink, path, remote-protocol, and IPC abuse tests cannot escape their
   boundaries.
4. Rewriting submitted content invalidates approval.
5. A remote race cannot force-push or silently overwrite work.
6. Local editing and recovery work without network or authentication.
7. A clean machine can install, launch, create/import, edit, preview, diff,
   review, merge, sync, search, restore, update, and relaunch.
8. There are no unresolved high or critical dependency advisories.
9. The app, sidecar, DMG, and updater artifacts pass signature, Gatekeeper, and
   notarization verification.
10. Documentation covers onboarding, backups, recovery, Git-host setup,
    security reporting, privacy, and release rollback.

## 25. Delivery Workstreams

Implementation proceeds in this order:

1. Test foundations, typed errors, and SQLite registry.
2. Safe paths, atomic persistence, autosave, recovery, trash, and file watcher.
3. Bundled `jj`, workspace actor, draft/history/restore, and repository import.
4. Preview hardening plus raw and rendered diffs.
5. Portable review events, block comments, decisions, and merge validation.
6. Git authentication, sync state machine, conflicts, search, and
   notifications.
7. Offline identity, Keychain secrets, roles, CSP, IPC, and auth-service
   hardening.
8. Accessibility/performance validation, CI, signed packaging, notarization,
   updater, documentation, and clean-machine release qualification.

Each workstream must leave the app buildable and its new invariants covered.
Later work cannot weaken an earlier safety invariant for compatibility.
