# Demo Workspace Design

## Objective

Add an in-app **Create Demo Workspace** action that creates a deterministic,
offline-capable VersionDocs product tour. The demo must exercise real product
data paths and repository behavior rather than substituting UI mock data.

## User Experience

The workspace dashboard includes a secondary **Create Demo Workspace** action.
Activating it creates a new workspace named **VersionDocs Product Tour** and
opens it. A progress state prevents duplicate activation while creation runs.
Failures leave no registered or partially created workspace and produce an
actionable error.

Each generated workspace is independent. Creating the demo repeatedly creates
new isolated workspaces and never changes an existing workspace.

The repository root contains `DEMO-GUIDE.md`, which maps each sample artifact
and seeded change to the product feature it demonstrates.

## Seeded Documentation

The demo contains realistic technical-team documents:

- `rfcs/rfc-001-edge-event-ingestion.md`
- `adrs/adr-001-durable-event-storage.md`
- `runbooks/event-pipeline-recovery.md`
- `incidents/2026-06-14-delayed-events.md`
- `docs/api/event-ingestion.md`
- `docs/migrations/region-failover.md`
- `architecture/system-overview.md`

Together they exercise headings, tables, task lists, fenced code, links,
admonition-style blockquotes, and cross-document search terms. Mermaid samples
include flowchart, sequence, state, and architecture-oriented diagrams using
syntax supported by the installed renderer.

## Repository History

The seed service creates genuine `jj`/Git history, including:

- initial documentation structure;
- an API and architecture expansion;
- a runbook correction;
- a renamed document;
- a deletion represented in history;
- a later restoration;
- one current open draft with visible additions and removals.

All repository mutations use the checked process layer. Commit/change IDs are
queried using explicit templates rather than parsed from human-readable output.
No network access is required.

## Reviews and Comments

Historical reviews are stored through the same append-only review event format
as normal reviews. Seeded streams cover:

- merged;
- approved;
- changes requested;
- in review.

Events bind approvals to actual seeded commit IDs and tree identifiers. Demo
actors use stable names and emails and are visibly identified as seeded
historical identities. Seeded identity data is display-only: it never creates
an authenticated session and cannot authorize new review actions.

Comments include open and resolved threads anchored to a file, heading path,
block index, and content hash. Seeded comment state uses the production comment
storage model available at implementation time.

## Workspace Metadata

The workspace includes owner, editor, reviewer, and viewer examples. Git sync
is represented as not connected so the demo never contacts an external host or
stores a fake credential. `DEMO-GUIDE.md` directs the user to the Git settings
screen to inspect the connection workflow.

Workspace metadata includes a `demo: true` marker and schema version so future
seed revisions can be recognized without changing ordinary workspaces.

## Architecture

A Rust `demo` module owns deterministic seed definitions and orchestration.
The Tauri command `workspace_create_demo` performs:

1. create an isolated workspace directory;
2. initialize its repository and metadata;
3. write the first document snapshot atomically;
4. create the planned repository revisions;
5. append review and comment history;
6. validate the resulting demo;
7. register the workspace in SQLite only after validation succeeds.

The dashboard calls the command through a typed IPC wrapper. Seed content stays
in focused Rust constants or bundled fixture files; it is not embedded in the
React component.

## Failure Handling

Creation is transactional from the registry's perspective. Until validation
passes, the workspace is not visible in SQLite. Any failure removes only the
new demo directory. Existing workspaces and external repositories are never
deleted.

The command fails early when `jj` is unavailable and returns a specific,
user-facing prerequisite message.

## Validation and Tests

Rust tests cover:

- the complete expected file manifest;
- valid Markdown/Mermaid fixture presence;
- metadata schema and demo marker;
- safe relative paths;
- deterministic review reduction;
- current approval/commit binding;
- comment anchor hashes;
- registry insertion only after successful validation;
- partial-failure cleanup.

Frontend tests cover the dashboard action, progress/disabled state, success
navigation, and surfaced errors. Integration verification creates a demo,
queries real history/diffs/reviews/search, and confirms no network remote is
configured.

## Non-goals

- impersonating demo reviewers;
- bypassing hosted authentication;
- connecting to or pushing a real Git remote;
- bundling release/notarization work;
- modifying an existing user workspace.
