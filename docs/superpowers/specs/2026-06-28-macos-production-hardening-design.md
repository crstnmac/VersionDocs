# VersionDocs macOS Production Hardening Design

**Status:** Approved architecture, pending written-spec review
**Date:** 2026-06-28
**Target:** Production-quality macOS desktop release

## 1. Objective

Ship VersionDocs as a reliable, secure, local-first macOS application for
editing and reviewing Markdown repositories. Local document access and editing
must work offline. Authentication is required only for identity-backed team
review and remote collaboration.

The existing React/Tauri application remains the product shell. Unsafe
prototype foundations are replaced incrementally so each workstream leaves a
working, testable application.

## 2. Release Invariants

A production release must satisfy all of these invariants:

1. A confirmed editor change survives app termination, process crashes, and
   write failures.
2. No application path operation can escape its registered workspace,
   including through symlinks or missing final path components.
3. Every external process failure is reported as failure; output is never
   parsed before exit-status validation.
4. Only one mutating repository operation runs per workspace at a time.
5. An approval identifies immutable repository content. Any subsequent content
   rewrite invalidates that approval.
6. The renderer cannot choose the authenticated author or reviewer identity.
7. Local workspaces remain readable and editable without the auth service.
8. Secrets are protected by macOS Keychain-backed storage and are absent from
   logs, repository files, renderer storage, and crash reports.
9. Destructive operations require explicit confirmation and have a recovery
   path where technically possible.
10. Signed production updates are accepted only after signature verification.

## 3. Architecture

### 3.1 Process boundaries

The React renderer owns presentation and ephemeral interaction state. It sends
typed product-level requests to the Rust core and never executes Git, `jj`, or
filesystem operations directly.

The Rust core owns:

- workspace registration and lifecycle;
- document persistence and crash recovery;
- repository operation serialization;
- the bundled `jj` process;
- review-state derivation and merge validation;
- local identity/session claims;
- credential access;
- structured diagnostics.

The hosted service owns:

- account registration and authentication;
- revocable sessions;
- team identity assertions used for review authorship;
- future hosted collaboration services.

It does not own local documents.

### 3.2 Local storage

SQLite replaces `workspaces.json` for application metadata. SQLite stores only
workspace registration, local preferences, recovery records, sync cursors, and
cached identity assertions. Documents and portable review data remain in Git.

Each workspace has an in-process actor guarded by an async mutex. Read-only
operations may run concurrently when they cannot observe a partially completed
mutation. Writes, VCS mutations, sync, restore, and merge are serialized.

### 3.3 Bundled Jujutsu

A pinned, checksummed `jj` binary is bundled as a Tauri sidecar for Apple
Silicon and Intel. Production code resolves only the bundled executable.
Development may explicitly opt into a system binary.

The process adapter:

- uses argument arrays without a shell;
- clears or controls protocol-affecting environment variables;
- applies timeouts;
- validates exit status before decoding output;
- returns typed failures with redacted stderr;
- validates expected output formats;
- records duration and operation name without document contents or secrets.

## 4. Reliability Core

### 4.1 Autosave state machine

The editor exposes these states:

`clean → dirty → saving → saved`

Failures transition to `save_failed` while preserving the dirty buffer. A later
successful save returns to `saved`.

After an edit:

1. The renderer immediately marks the document dirty.
2. A 500 ms trailing debounce requests a save.
3. The Rust core first records the latest buffer in the recovery store.
4. It atomically writes the document using a temporary sibling file, flush,
   rename, and directory sync where supported.
5. It snapshots the `jj` working copy and returns the persisted content hash.
6. The renderer marks the buffer saved only if the returned generation matches
   the current editor generation.
7. The recovery record is cleared after confirmed persistence.

Only one save is active per document. A newer generation queues behind an
active save rather than racing it.

Navigation, window close, suspend, and app shutdown request an immediate flush.
If a flush fails, navigation is blocked and the user can retry, discard, or
export the recovery buffer.

### 4.2 Recovery

On startup, the core compares recovery records with disk content hashes.
Different content is offered as a recoverable draft; it is never silently
overwritten. Recovery records include workspace ID, normalized relative path,
content, generation, timestamp, and last-known disk hash.

### 4.3 External changes

A filesystem watcher reports external create, modify, move, and delete events.
If the editor is clean, disk changes reload automatically. If dirty, the user
chooses between the local buffer, disk content, or a three-way comparison.

### 4.4 Destructive actions

Deleting a document moves it to an application trash area inside the workspace
before the VCS snapshot. Deleting a workspace removes only its registry entry
by default. Permanent repository deletion requires typing the workspace name
and succeeds only when filesystem deletion succeeds.

## 5. Filesystem Security

All document paths are relative, normalized paths represented by one validated
Rust type. Validation rejects absolute paths, parent traversal, NUL bytes,
reserved metadata segments, and platform prefixes.

For existing and new targets, the core resolves the closest existing ancestor,
rejects symlink traversal, opens the workspace directory first, and performs
operations relative to that trusted directory. Imported workspaces are
canonicalized and stored with a stable identity.

Markdown images are served only through an asset scope restricted to registered
workspace roots.

## 6. Version-Control and Sync Model

### 6.1 Change identity

Three identifiers are distinct:

- `change_id`: stable `jj` identity used in the product;
- `commit_id`: immutable Git/Jujutsu revision;
- `review_id`: immutable review lifecycle identifier.

UI and metadata never treat a stable change ID as proof of immutable content.

### 6.2 Review event storage

Review metadata is an append-only event stream stored on the dedicated
`versiondocs/reviews` bookmark and corresponding Git ref. It is not written
into the document change under review.

Events use versioned JSON and immutable UUIDs. Event types are:

- review requested;
- reviewer assigned or removed;
- comment created, edited, resolved, or reopened;
- changes requested;
- approval granted or revoked;
- review superseded;
- merged or abandoned.

Each integrity-sensitive event records the reviewed commit ID, tree hash, base
commit ID, actor ID/email, authenticated identity-assertion ID, and timestamp.
Derived review state is rebuilt deterministically. Concurrent events merge by
event ID rather than editing shared JSON objects.

### 6.3 Approval invalidation

Approval applies only to the exact commit ID and tree hash in the event. When a
change is rewritten, the UI shows prior approvals as superseded. Merge cannot
reuse them.

### 6.4 Sync state machine

Sync states are:

`offline`, `idle`, `fetching`, `incoming`, `conflicted`, `pushing`,
`authentication_required`, and `failed`.

Fetch never silently mutates an open dirty document. After fetch, the core
computes incoming document and review changes, updates sync cursors, and
surfaces conflicts. Remote URLs are restricted to approved HTTPS and SSH forms;
Git external transport helpers are disabled.

### 6.5 Merge transaction

Before merge, the core:

1. flushes pending document saves;
2. fetches the remote when connected;
3. resolves the current immutable commit and tree hash;
4. checks the approved commit/tree pair;
5. checks required reviewer identities and open change requests;
6. verifies the target bookmark and expected remote commit;
7. detects repository conflicts;
8. advances the local bookmark;
9. appends the merge event;
10. pushes with expected-remote-state protection.

A failure before push leaves a recoverable local operation. A remote race is
reported and requires revalidation rather than force-pushing.

## 7. Identity and Secrets

Local editing uses a device-local profile and does not require sign-in.
Identity-backed review requires a valid hosted session or an unexpired signed
offline identity assertion obtained during a prior session.

The renderer passes no author fields. Rust resolves the actor from its session
service and attaches the verified identity to review events.

The auth token, offline assertion, updater private material, and Git
credentials use macOS Keychain-backed storage. Stronghold may remain for
encrypted structured data, but its unlock secret must come from Keychain rather
than ordinary plugin storage.

Git authentication uses the system credential helper or a narrowly scoped
Keychain-backed askpass process. Credentials never appear in remote URLs or
command arguments.

## 8. Renderer and IPC Security

Production enables a restrictive CSP:

- bundled scripts and styles only;
- IPC endpoints required by Tauri;
- images from bundled assets, approved workspace assets, and safe data/blob
  forms needed by rendering;
- network connections only to the configured HTTPS auth/update hosts;
- no remote scripts.

Tauri capabilities list only the exact core and plugin permissions required by
the main window. Custom commands are registered in the application manifest.
IPC inputs have size limits and typed validation.

Markdown HTML is sanitized in Rust. Mermaid receives only fenced diagram text,
renders with strict security settings, and produces no clickable unsafe URLs.

Production builds disable browser-development fallbacks that place tokens in
`localStorage`.

## 9. Hosted Auth Service

The server is compiled to JavaScript and deployed as a minimal non-root
container behind TLS with managed PostgreSQL.

Production configuration:

- rejects missing secrets and database URLs at startup;
- contains no localhost trusted origins;
- enables database-backed rate limiting;
- trusts only the deployed proxy/IP headers;
- uses bounded connection pools and graceful shutdown;
- runs migrations as a separate release step;
- exposes liveness and database-aware readiness endpoints;
- emits structured, redacted logs;
- supports secret rotation and session revocation;
- has automated backups and restore testing.

Email verification and password reset must be operational before unrestricted
public registration. Until then, registration is invite-only.

## 10. Testing Strategy

### 10.1 Rust

Unit tests cover path validation, symlink escape attempts, atomic writes,
recovery transitions, process exit handling, output parsing, event reduction,
approval invalidation, and merge preconditions.

Integration tests use temporary repositories and a fake `jj` executable.
Separate opt-in tests exercise the bundled real binary.

### 10.2 Renderer

Vitest and Testing Library cover autosave generations, save failures,
navigation blocking, offline startup, sync states, destructive confirmation,
and Markdown/Mermaid rendering.

### 10.3 Server

Tests cover configuration rejection, CORS, registration policy, authentication,
rate limiting, health/readiness, and graceful database failure.

### 10.4 End-to-end

macOS end-to-end tests cover workspace creation, crash recovery, external file
changes, review invalidation, sync conflict handling, offline editing, and
updater signature rejection.

CI runs formatting, linting, type checking, unit/integration tests, dependency
audits, secret scanning, license checks, and reproducible release builds.

## 11. macOS Distribution

CI produces universal or paired Apple Silicon/Intel artifacts from pinned
toolchains. The app and bundled sidecars are signed with Developer ID,
notarized, stapled, and verified with `codesign`, `spctl`, and notarization
checks.

The updater plugin accepts only signed manifests and artifacts from the
configured HTTPS endpoint. Releases support staged rollout and rollback by
withholding a bad manifest. Crash reporting and telemetry are opt-in, redact
paths/content, and never capture document bodies.

## 12. Migration

On first upgraded launch:

1. Back up `workspaces.json`.
2. Import valid workspace records into SQLite transactionally.
3. Canonicalize and validate repository paths.
4. Detect old `.versiondocs` review files.
5. Convert them into append-only legacy-import events bound to the current
   commit when determinable.
6. Mark unverifiable historical approvals as legacy and non-merge-authorizing.
7. Leave original repository metadata untouched until migration validation
   succeeds.

Migration is idempotent and records its schema version. Failure leaves the old
application data usable.

## 13. Delivery Workstreams

Implementation is split into these sequential, independently releasable
workstreams:

1. Test harness and typed core errors.
2. Atomic persistence, autosave, recovery, and safe deletion.
3. Safe paths, workspace registry migration, and operation serialization.
4. Bundled `jj`, validated process execution, and sync state machine.
5. Immutable review event model and merge transaction.
6. Local/offline identity, Keychain secrets, CSP, and IPC hardening.
7. Auth service hardening, CI, signing, notarization, updater, and release
   verification.

Each workstream requires its tests to pass before the next begins. Existing
prototype behavior may be migrated, but no compatibility path may weaken the
release invariants.

## 14. Production Acceptance Criteria

The release candidate is acceptable only when:

- all release invariants have automated coverage;
- repeated crash-injection tests lose no confirmed edit;
- symlink and traversal tests cannot escape a workspace;
- every review approval is invalidated by a subsequent rewrite;
- offline launch and editing work without the hosted service;
- remote races cannot cause force pushes or silent overwrites;
- dependency audits contain no unresolved high or critical advisories;
- the app, sidecars, DMG, and updater artifacts pass signature verification;
- a clean macOS machine can install, launch, update, edit offline, sync, review,
  and recover from a simulated crash.
