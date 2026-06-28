# VersionDocs Concrete Product Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the existing VersionDocs prototype into the complete, reliable macOS development-build product defined in `docs/superpowers/specs/2026-06-28-concrete-product-design.md`.

**Architecture:** Keep React as an untrusted presentation layer and move authoritative persistence, identity, review, and repository behavior into focused Rust services. Use test-first vertical slices, SQLite for local-only state, portable append-only review JSON in Git, and a serialized operation boundary per workspace.

**Tech Stack:** Tauri 2, Rust, React 19, TypeScript, CodeMirror 6, Vitest, Testing Library, SQLite, Jujutsu, Git, Hono, Better Auth, PostgreSQL.

---

## File Structure

New Rust modules:

- `src-tauri/src/error.rs` — typed IPC-safe errors.
- `src-tauri/src/path.rs` — validated workspace-relative paths.
- `src-tauri/src/storage.rs` — SQLite registry, recovery, notification state.
- `src-tauri/src/persistence.rs` — atomic document writes and recovery journal.
- `src-tauri/src/process.rs` — checked, bounded external process execution.
- `src-tauri/src/review_events.rs` — versioned review event model and reducer.
- `src-tauri/src/sync.rs` — sync states and Git/Jujutsu orchestration.
- `src-tauri/src/identity.rs` — local and verified collaboration identity.

New renderer modules:

- `src/hooks/use-autosave.ts` — generation-aware autosave state machine.
- `src/lib/markdown-blocks.ts` — rendered-diff block model.
- `src/components/workspace/rendered-diff.tsx` — block/word rendered diff.
- `src/components/workspace/sync-status.tsx` — explicit sync state.
- `src/components/workspace/notification-center.tsx` — local notifications.

Test structure:

- Rust unit tests colocated with modules.
- `src-tauri/tests/` for repository integration tests.
- `src/**/*.test.ts(x)` for renderer tests.
- `server/src/**/*.test.ts` for service tests.

## Task 1: Test Foundations and Typed Errors

**Files:**
- Modify: `package.json`
- Modify: `server/package.json`
- Modify: `src-tauri/Cargo.toml`
- Create: `src/test/setup.ts`
- Create: `src-tauri/src/error.rs`
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 1: Add a failing Rust typed-error test**

```rust
#[test]
fn app_error_serializes_stable_code_and_safe_message() {
    let error = AppError::new(ErrorCode::InvalidPath, "Path is outside workspace");
    let value = serde_json::to_value(error).unwrap();
    assert_eq!(value["code"], "invalid_path");
    assert_eq!(value["message"], "Path is outside workspace");
}
```

- [ ] **Step 2: Verify the Rust test fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml app_error_serializes`
Expected: FAIL because `AppError` does not exist.

- [ ] **Step 3: Implement `AppError`, `ErrorCode`, conversions, and IPC serialization**

Use a camel/snake-stable serialized code enum, a safe message, optional
recovery action, and a generated correlation UUID. Do not serialize sources or
raw stderr.

- [ ] **Step 4: Add Vitest and Testing Library with one failing smoke test**

```ts
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Button } from "@/components/ui/button"

describe("test harness", () => {
  it("renders application components", () => {
    render(<Button>Save</Button>)
    expect(screen.getByRole("button", { name: "Save" })).toBeVisible()
  })
})
```

- [ ] **Step 5: Add server Vitest and configuration-test scripts**

Scripts must expose `test`, `test:watch`, `typecheck`, and `build`. The server
build emits `dist/` JavaScript and `start` runs `node dist/index.js`.

- [ ] **Step 6: Run all harnesses**

Run:

```bash
pnpm test --run
pnpm --dir server test --run
cargo test --manifest-path src-tauri/Cargo.toml
```

Expected: PASS with at least one real test in each applicable suite.

## Task 2: Safe Workspace Paths

**Files:**
- Create: `src-tauri/src/path.rs`
- Modify: `src-tauri/src/document.rs`
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 1: Write failing traversal and symlink tests**

```rust
#[test]
fn rejects_parent_traversal() {
    assert!(WorkspacePath::parse("../secret.md").is_err());
}

#[cfg(unix)]
#[test]
fn rejects_new_file_below_symlinked_parent() {
    // workspace/link -> outside; link/new.md must be rejected even when new.md
    // does not exist.
}
```

- [ ] **Step 2: Verify both tests fail for the intended reason**

Run: `cargo test --manifest-path src-tauri/Cargo.toml path::tests`
Expected: FAIL because `WorkspacePath` is absent.

- [ ] **Step 3: Implement `WorkspacePath`**

It must reject empty paths, absolute paths, `..`, NUL, `.git`, `.jj`, and
managed `.versiondocs`, then validate the closest existing ancestor after
canonicalizing the workspace root.

- [ ] **Step 4: Replace every document string-path call with `WorkspacePath`**

IPC may deserialize a string, but validation occurs once at the command
boundary. Read, write, create, rename, delete, comment anchors, and asset paths
consume the validated type.

- [ ] **Step 5: Run path tests and Rust suite**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS, including symlink escape coverage.

## Task 3: SQLite Registry and Migration

**Files:**
- Create: `src-tauri/src/storage.rs`
- Modify: `src-tauri/src/workspace.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/src/storage.rs`

- [ ] **Step 1: Write failing migration tests**

```rust
#[test]
fn imports_json_manifest_once() {
    // Seed workspaces.json, open Storage twice, assert one workspace row.
}

#[test]
fn failed_import_keeps_source_manifest() {
    // Seed invalid entry, assert source remains and transaction has no rows.
}
```

- [ ] **Step 2: Verify migration tests fail**

Run: `cargo test --manifest-path src-tauri/Cargo.toml storage::tests`
Expected: FAIL because `Storage` is absent.

- [ ] **Step 3: Implement SQLite schema and transactional migration**

Tables:

```sql
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  canonical_repo_path TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE recovery_buffers (
  workspace_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  generation INTEGER NOT NULL,
  content TEXT NOT NULL,
  disk_hash TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, file_path)
);
CREATE TABLE notification_state (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  read_at TEXT,
  PRIMARY KEY (workspace_id, event_id)
);
```

- [ ] **Step 4: Route workspace CRUD through `Storage`**

Workspace removal unregisters by default. Permanent deletion is a distinct
command that returns an error unless filesystem deletion succeeds.

- [ ] **Step 5: Run storage and workspace tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS with idempotent migration.

## Task 4: Atomic Persistence and Recovery

**Files:**
- Create: `src-tauri/src/persistence.rs`
- Modify: `src-tauri/src/document.rs`
- Modify: `src-tauri/src/lib.rs`
- Create: `src/hooks/use-autosave.ts`
- Create: `src/hooks/use-autosave.test.ts`
- Modify: `src/hooks/use-documents.ts`
- Modify: `src/components/workspace/workspace-editor.tsx`

- [ ] **Step 1: Write failing Rust atomic-write tests**

Test successful replacement, injected pre-rename failure preserving old
content, permission preservation, and recovery record retention after failure.

- [ ] **Step 2: Implement atomic save transaction**

Input:

```rust
pub struct SaveDocumentRequest {
    pub workspace_id: String,
    pub path: WorkspacePath,
    pub content: String,
    pub generation: u64,
    pub expected_disk_hash: Option<String>,
}
```

Output includes generation, content hash, and immutable current commit/tree
identity. Record recovery before write and delete it only after persistence.

- [ ] **Step 3: Write failing renderer generation tests**

```ts
it("does not mark a newer edit saved when an older request completes", async () => {
  // Resolve generation 1 after generation 2 is dirty; state remains dirty.
})
```

- [ ] **Step 4: Implement `useAutosave`**

Use a 500 ms trailing debounce, one in-flight request, queued newest
generation, explicit `clean|dirty|saving|saved|save_failed`, retry, and `flush`.

- [ ] **Step 5: Add close/navigation flush and recovery UI**

File switches and workspace exit await `flush`. Failure presents Retry, Export
Recovery Copy, and Discard; errors are never swallowed.

- [ ] **Step 6: Run Rust and renderer tests**

Run:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
pnpm test --run
```

Expected: PASS with stale-generation and failure-injection coverage.

## Task 5: Workspace Actor and Checked Process Adapter

**Files:**
- Create: `src-tauri/src/process.rs`
- Create: `src-tauri/src/workspace_actor.rs`
- Modify: `src-tauri/src/vcs.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/src/process.rs`

- [ ] **Step 1: Write failing process tests**

```rust
#[test]
fn nonzero_exit_is_an_error_even_with_stdout() {}

#[test]
fn output_over_limit_is_rejected() {}

#[test]
fn stderr_is_redacted_from_serialized_error() {}
```

- [ ] **Step 2: Implement checked process execution**

Use argument arrays, controlled environment, exit validation, UTF-8 validation,
timeouts, output limits, correlation IDs, and redacted diagnostic logging.

- [ ] **Step 3: Replace `run_jj` and `run_jj_capture`**

All parsing occurs after checked execution. Parse stable templates rather than
human-readable `jj` status messages.

- [ ] **Step 4: Add workspace serialization test**

Two mutating fake commands for one workspace must not overlap; commands for
different workspaces may proceed independently.

- [ ] **Step 5: Implement per-workspace actor/lock registry**

Every mutation command enters the same workspace guard.

- [ ] **Step 6: Run process/VCS tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS; no capture path can ignore nonzero status.

## Task 6: Bundled Jujutsu and Complete Draft/History Flows

**Files:**
- Create: `src-tauri/binaries/README.md`
- Create: `scripts/fetch-jj-sidecar.sh`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `src-tauri/src/vcs.rs`
- Create: `src-tauri/tests/vcs_workflow.rs`
- Modify: `src/components/workspace/changes-view.tsx`
- Modify: `src/components/workspace/history-view.tsx`

- [ ] **Step 1: Write failing fake-`jj` workflow tests**

Cover initialize, current change, new draft, describe, diff, abandon,
history, and non-destructive restore.

- [ ] **Step 2: Add pinned sidecar acquisition with checksums**

The script accepts a pinned version and architecture, verifies SHA-256, and
places the executable at Tauri's required target-triple filename. Production
resolution never searches arbitrary `PATH`.

- [ ] **Step 3: Implement stable template parsing**

Return typed change, commit, tree, author, timestamp, parent, bookmark, and
conflict fields.

- [ ] **Step 4: Complete Changes and History UI**

Expose progress, typed errors, confirmation for abandon/restore, conflict
states, and per-document history.

- [ ] **Step 5: Run workflow tests and builds**

Run:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
pnpm build
```

Expected: PASS with fake executable; optional real-sidecar test documents its
skip condition.

## Task 7: Preview and Rendered Diff

**Files:**
- Modify: `src/components/workspace/markdown-preview.tsx`
- Create: `src/lib/markdown-blocks.ts`
- Create: `src/lib/markdown-blocks.test.ts`
- Create: `src/components/workspace/rendered-diff.tsx`
- Modify: `src/components/workspace/diff-viewer.tsx`
- Modify: `src/index.css`

- [ ] **Step 1: Write failing preview generation tests**

Old Markdown/Mermaid promises resolving after a newer generation must not
replace the new preview. Invalid Mermaid displays a local error without
breaking surrounding Markdown.

- [ ] **Step 2: Make preview rendering generation-safe**

Use one final React-owned HTML snapshot; sanitize Markdown in Rust and Mermaid
SVG/links before insertion. Lazy-load Mermaid.

- [ ] **Step 3: Write failing block matcher tests**

Cover inserted/removed paragraphs, heading moves, lists, tables, code, and an
ambiguous match that explicitly requests raw fallback.

- [ ] **Step 4: Implement block and inline rendered diff**

Match by heading path, normalized content, and order. Never guess on ambiguous
structure.

- [ ] **Step 5: Add Raw/Rendered tabs and accessibility semantics**

- [ ] **Step 6: Run renderer tests and build**

Run: `pnpm test --run && pnpm build`
Expected: PASS with Mermaid and ambiguity regressions.

## Task 8: Portable Review Events

**Files:**
- Create: `src-tauri/src/review_events.rs`
- Modify: `src-tauri/src/review.rs`
- Modify: `src-tauri/src/types.rs`
- Modify: `src-tauri/src/lib.rs`
- Create: `src-tauri/tests/review_workflow.rs`

- [ ] **Step 1: Write failing reducer tests**

Cover request, assign, comment lifecycle, request changes, approval,
resubmission, approval invalidation, tombstones, and shuffled event-order
determinism.

- [ ] **Step 2: Implement versioned event schema**

```rust
pub struct ReviewEvent {
    pub schema_version: u16,
    pub event_id: Uuid,
    pub review_id: Uuid,
    pub change_id: String,
    pub commit_id: Option<String>,
    pub tree_hash: Option<String>,
    pub actor: VerifiedActor,
    pub occurred_at: DateTime<Utc>,
    pub payload: ReviewEventPayload,
}
```

- [ ] **Step 3: Implement append-only persistence**

Write one atomic JSON file per event under
`.versiondocs/reviews/events/{event-id}.json`. Validate filename/event ID and
schema on read. Never accept actor identity from the renderer.

- [ ] **Step 4: Implement legacy migration**

Convert old changes/comments into legacy events. Unverifiable approvals are
visible but cannot authorize merge.

- [ ] **Step 5: Run review tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS with deterministic state and invalidation.

## Task 9: Review UI and Merge Transaction

**Files:**
- Modify: `src/lib/ipc.ts`
- Modify: `src/components/workspace/review-panel.tsx`
- Modify: `src/components/workspace/comment-thread.tsx`
- Modify: `src/components/workspace/changes-view.tsx`
- Test: corresponding `*.test.tsx`

- [ ] **Step 1: Write failing UI policy tests**

Approval is unavailable to unassigned actors; merge is unavailable for stale
approval, open change request, conflict, or moved base.

- [ ] **Step 2: Replace email-authority IPC parameters**

Commands accept review/comment intent only. Rust attaches `VerifiedActor`.

- [ ] **Step 3: Implement block anchors and outdated state**

Anchor uses file, heading path, block index, selection, block hash, and
neighbor hashes.

- [ ] **Step 4: Implement merge preflight and transaction**

Flush, fetch when connected, validate commit/tree and approvals, check base and
remote state, detect conflicts, move bookmark, append merge event, and push
with expected state. Never force-push.

- [ ] **Step 5: Run review UI and Rust integration tests**

Run: `pnpm test --run && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS for stale approval and remote race.

## Task 10: Git Sync State Machine

**Files:**
- Create: `src-tauri/src/sync.rs`
- Modify: `src-tauri/src/vcs.rs`
- Modify: `src-tauri/src/lib.rs`
- Create: `src/components/workspace/sync-status.tsx`
- Modify: `src/components/workspace/git-sync-panel.tsx`
- Test: Rust sync tests and renderer sync tests

- [ ] **Step 1: Write failing URL and state-transition tests**

Reject credentials in URLs, `ext::`, local/file transports, and malformed SSH.
Cover offline, ahead, behind, diverged, conflict, auth-required, and remote
race transitions.

- [ ] **Step 2: Implement remote validation and controlled Git environment**

Allow explicit HTTPS and SSH only; set allowed protocol environment and disable
hooks/external helpers for imported repositories.

- [ ] **Step 3: Implement fetch/status/push orchestration**

Fetch never replaces dirty buffers. Push previews affected bookmarks and review
events and uses expected remote state.

- [ ] **Step 4: Implement sync status UI**

Show state, last successful fetch, incoming counts, progress, and actionable
error/recovery controls.

- [ ] **Step 5: Run sync suites**

Run: `cargo test --manifest-path src-tauri/Cargo.toml && pnpm test --run`
Expected: PASS for all state transitions and unsafe remotes.

## Task 11: Search and Notifications

**Files:**
- Modify: `src-tauri/src/document.rs`
- Modify: `src-tauri/src/storage.rs`
- Create: `src-tauri/src/notifications.rs`
- Modify: `src/components/workspace/search-bar.tsx`
- Create: `src/components/workspace/notification-center.tsx`
- Test: Rust and renderer tests

- [ ] **Step 1: Write failing Unicode snippet tests**

Queries around multibyte characters must never slice at invalid UTF-8
boundaries. Empty queries return no results.

- [ ] **Step 2: Implement bounded workspace search**

Search filenames, titles, headings, and content; cap file size, result count,
and snippet length. Exclude managed metadata from document search.

- [ ] **Step 3: Write failing notification cursor tests**

Only newly fetched review events create notifications; repeated fetches do not
duplicate them; read state is device-local.

- [ ] **Step 4: Implement notification derivation and UI**

- [ ] **Step 5: Run search/notification tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml && pnpm test --run`
Expected: PASS, including non-ASCII content.

## Task 12: Offline Identity and Keychain Secrets

**Files:**
- Create: `src-tauri/src/identity.rs`
- Modify: `src/lib/secure-store.ts`
- Modify: `src/lib/auth-storage.ts`
- Modify: `src/App.tsx`
- Modify: `server/src/auth.ts`
- Test: Rust, renderer, and server tests

- [ ] **Step 1: Write failing offline-start tests**

No network/session still opens the local dashboard. Review actions require a
verified actor; local editing does not.

- [ ] **Step 2: Implement local profile and verified actor service**

Rust owns actor resolution. Signed offline assertions include user ID, verified
email, issue/expiry, and key ID.

- [ ] **Step 3: Replace plugin-store vault password**

Use macOS Keychain for Stronghold unlock secret and sensitive tokens. Disable
`localStorage` fallback in production builds.

- [ ] **Step 4: Update auth UX**

Sign-in becomes “Enable collaboration”; expired identity blocks review/sync but
not local documents.

- [ ] **Step 5: Run offline/security tests**

Run:

```bash
pnpm test --run
pnpm --dir server test --run
cargo test --manifest-path src-tauri/Cargo.toml
```

Expected: PASS with offline local access.

## Task 13: Roles, CSP, IPC, and Server Hardening

**Files:**
- Modify: `src-tauri/capabilities/default.json`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `src-tauri/build.rs`
- Modify: `server/src/auth.ts`
- Modify: `server/src/index.ts`
- Create: `server/src/config.ts`
- Create: `server/src/config.test.ts`
- Modify: `.gitignore`

- [ ] **Step 1: Write failing production configuration tests**

Missing secret/database/public URL fails startup; production trusted origins
contain no localhost; registration is invite-only without email delivery.

- [ ] **Step 2: Implement validated server config**

Use explicit environment parsing, bounded pool, database-backed rate limiting,
graceful shutdown, liveness, and database-aware readiness.

- [ ] **Step 3: Add restrictive CSP and least-privilege capabilities**

Allow only bundled assets, Tauri IPC, workspace image assets, and configured
auth host. Register explicit custom command manifest.

- [ ] **Step 4: Add IPC input bounds and advisory roles**

Validate string lengths, collection counts, document size, and role values in
Rust. UI explains Git-host enforcement.

- [ ] **Step 5: Add repository-level `.env` ignores and resolve dependency audit**

Upgrade or override the vulnerable server transitive dependency until
`pnpm --dir server audit --prod --audit-level high` exits successfully.

- [ ] **Step 6: Run all security and build checks**

Expected: no high/critical advisories and all suites pass.

## Task 14: External Changes, Accessibility, and Performance

**Files:**
- Create: `src-tauri/src/watcher.rs`
- Modify: `src/components/workspace/workspace-editor.tsx`
- Modify: `src/index.css`
- Test: watcher, accessibility, and performance fixtures

- [ ] **Step 1: Write watcher conflict tests**

Clean buffers reload; dirty buffers preserve local content and present local,
disk, and compare choices.

- [ ] **Step 2: Implement watcher and conflict UI**

- [ ] **Step 3: Add accessibility tests**

Primary controls have accessible names, keyboard paths, visible focus, reduced
motion, and live save/sync announcements.

- [ ] **Step 4: Add measured performance fixtures**

Test 1 MB document warning, 1,000-file tree, bounded search, lazy Mermaid, and
generation cancellation.

- [ ] **Step 5: Run complete renderer/Rust suites**

Expected: PASS without unhandled promise rejections or warnings.

## Task 15: Product Qualification and Documentation

**Files:**
- Create: `.github/workflows/ci.yml`
- Create: `docs/development.md`
- Create: `docs/user-guide.md`
- Create: `docs/recovery.md`
- Create: `docs/git-host-setup.md`
- Modify: `README.md`

- [ ] **Step 1: Add CI quality workflow**

Run locked installs, formatting, type checks, Rust/renderer/server tests,
optimized builds, dependency audits, secret scanning, and schema drift checks.
No signing, notarization, updater, or release publication is included.

- [ ] **Step 2: Write developer and user documentation**

Document setup, bundled `jj`, auth collaboration, offline behavior, backups,
recovery, Git-host protection, troubleshooting, and known release-deferred
work.

- [ ] **Step 3: Run the complete verification matrix**

```bash
pnpm install --frozen-lockfile
pnpm test --run
pnpm build
CI=true pnpm --dir server install --frozen-lockfile
pnpm --dir server test --run
pnpm --dir server typecheck
pnpm --dir server build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
pnpm audit --prod --audit-level high
pnpm --dir server audit --prod --audit-level high
```

Expected: every command exits 0.

- [ ] **Step 4: Execute end-to-end acceptance checklist**

Create/import, edit/autosave/recover, preview/Mermaid, raw/rendered diff,
review/comment/change-request/resubmit/approve/merge, fetch/push/remote race,
search/notifications, history/restore, offline relaunch, and permanent-delete
confirmation must all pass.

- [ ] **Step 5: Record release-only deferred scope**

Developer ID signing, sidecar signing, universal distribution artifacts, DMG,
notarization, Gatekeeper, updater, telemetry policy, and clean-machine
distribution remain explicitly deferred.
