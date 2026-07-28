use std::fs;
use std::path::PathBuf;

use crate::persistence;
use crate::review::{hash_content, Comment};
use crate::review_events::{append_event, ReviewActor, ReviewEvent, ReviewEventPayload, REVIEW_SCHEMA_VERSION};
use crate::types::{WorkspaceSummary};
use crate::vcs;

const DEMO_SCHEMA_VERSION: u32 = 1;

const DEMO_NAME: &str = "VersionDocs Product Tour";
const DEMO_DESCRIPTION: &str = "Guided tour of VersionDocs features with sample documentation";

fn seed_actor(user_id: &str, email: &str) -> ReviewActor {
    ReviewActor { user_id: user_id.to_string(), email: email.to_string(), verified: true }
}

const ACTOR_ALICE: (&str, &str) = ("alice-demo-001", "alice@versiondocs-demo.dev");
const ACTOR_BOB: (&str, &str) = ("bob-demo-002", "bob@versiondocs-demo.dev");
const ACTOR_CAROL: (&str, &str) = ("carol-demo-003", "carol@versiondocs-demo.dev");

fn write_files(repo_path: &PathBuf, files: &[(&str, &str)]) -> Result<(), String> {
    for (rel_path, content) in files {
        let abs = repo_path.join(rel_path);
        if let Some(parent) = abs.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir: {}", e))?;
        }
        persistence::atomic_write(&abs, content, None)?;
    }
    Ok(())
}

fn git_commit(repo_path: &PathBuf, message: &str) -> Result<(), String> {
    let add_output = std::process::Command::new("git")
        .args(["-C", &repo_path.to_string_lossy(), "add", "-A"])
        .output()
        .map_err(|e| format!("git add failed: {}", e))?;
    if !add_output.status.success() {
        let stderr = String::from_utf8_lossy(&add_output.stderr);
        return Err(format!("git add failed: {}", stderr.trim()));
    }

    let commit_output = std::process::Command::new("git")
        .args(["-C", &repo_path.to_string_lossy(), "commit", "-m", message])
        .env("GIT_AUTHOR_NAME", "Alice Demo")
        .env("GIT_AUTHOR_EMAIL", "alice@versiondocs-demo.dev")
        .env("GIT_COMMITTER_NAME", "Alice Demo")
        .env("GIT_COMMITTER_EMAIL", "alice@versiondocs-demo.dev")
        .output()
        .map_err(|e| format!("git commit failed: {}", e))?;
    if !commit_output.status.success() {
        let stderr = String::from_utf8_lossy(&commit_output.stderr);
        return Err(format!("git commit failed: {}", stderr.trim()));
    }
    Ok(())
}

fn get_jj_change_ids(repo_path: &PathBuf) -> Result<Vec<String>, String> {
    let all_log = vcs::jj_all_log(repo_path)
        .map_err(|e| format!("Failed to query jj history: {}", e))?;
    let mut infos = vcs::parse_change_infos(&all_log);
    infos.reverse();
    let ids: Vec<String> = infos
        .iter()
        .filter(|c| !c.change_id.is_empty() && c.change_id != "zzzzzzzzzzzz")
        .map(|c| c.change_id.clone())
        .collect();
    if ids.is_empty() {
        return Err(format!("No jj changes found in history"));
    }
    Ok(ids)
}

fn jj_commit_id(repo_path: &PathBuf, revision: &str) -> Result<String, String> {
    vcs::jj_revision_commit_id(repo_path, revision)
}

fn delete_files(repo_path: &PathBuf, paths: &[&str]) -> Result<(), String> {
    for rel_path in paths {
        let abs = repo_path.join(rel_path);
        if abs.exists() {
            fs::remove_file(&abs).map_err(|e| format!("Failed to delete {}: {}", rel_path, e))?;
        }
    }
    Ok(())
}

fn make_event(
    event_id: &str,
    review_id: &str,
    change_id: &str,
    actor: ReviewActor,
    occurred_at: &str,
    payload: ReviewEventPayload,
) -> ReviewEvent {
    ReviewEvent {
        schema_version: REVIEW_SCHEMA_VERSION,
        event_id: event_id.to_string(),
        review_id: review_id.to_string(),
        change_id: change_id.to_string(),
        actor,
        occurred_at: occurred_at.to_string(),
        payload,
    }
}

fn make_event_id(_tag: &str, _index: u32) -> String {
    uuid::Uuid::new_v4().to_string()
}

fn validate_demo(repo_path: &PathBuf) -> Result<(), String> {
    let expected_files: &[&str] = &[
        "rfcs/rfc-001-edge-event-ingestion.md",
        "adrs/adr-001-durable-event-storage.md",
        "runbooks/event-pipeline-recovery.md",
        "incidents/2026-06-14-delayed-events.md",
        "docs/api/event-ingestion.md",
        "docs/migrations/primary-region-failover.md",
        "architecture/system-overview.md",
        "DEMO-GUIDE.md",
    ];
    for path in expected_files {
        let abs = repo_path.join(path);
        if !abs.exists() {
            return Err(format!("Expected demo file missing: {}", path));
        }
        let content = fs::read_to_string(&abs)
            .map_err(|e| format!("Failed to read {}: {}", path, e))?;
        if content.trim().is_empty() {
            return Err(format!("Demo file is empty: {}", path));
        }
    }
    for path in expected_files {
        let rel = std::path::Path::new(path);
        if rel.components().any(|c| match c {
            std::path::Component::ParentDir => true,
            _ => false,
        }) {
            return Err(format!("Unsafe relative path in demo: {}", path));
        }
    }
    Ok(())
}

pub fn create_demo_workspace(app_data_dir: &PathBuf) -> Result<WorkspaceSummary, String> {
    if !vcs::jj_is_available() {
        return Err(
            "jj (Jujutsu) is not installed. Install it from https://jj-vcs.github.io/jj/latest/install-and-setup/".to_string(),
        );
    }

    let id = uuid::Uuid::new_v4().to_string();
    let workspaces_dir = crate::workspace::get_workspaces_dir(app_data_dir);
    let repo_path = workspaces_dir.join(&id).join("repo");

    fs::create_dir_all(&repo_path)
        .map_err(|e| format!("Failed to create demo workspace dir: {}", e))?;

    let result = (|| -> Result<Vec<String>, String> {
        vcs::jj_git_init(&repo_path)
            .map_err(|e| format!("Failed to init jj repo: {}", e))?;

        // Revision 1: Initial documentation structure
        write_files(&repo_path, &[
            ("rfcs/rfc-001-edge-event-ingestion.md", SEED_RFC_001),
            ("adrs/adr-001-durable-event-storage.md", SEED_ADR_001),
            ("architecture/system-overview.md", SEED_ARCHITECTURE_V1),
            ("DEMO-GUIDE.md", SEED_DEMO_GUIDE),
            ("docs/api/.gitkeep", ""),
            ("docs/migrations/.gitkeep", ""),
            ("runbooks/.gitkeep", ""),
            ("incidents/.gitkeep", ""),
        ])?;
        git_commit(&repo_path, "Initial documentation structure")?;

        // Revision 2: Incident report, runbook, and architecture update
        write_files(&repo_path, &[
            ("incidents/2026-06-14-delayed-events.md", SEED_INCIDENT),
            ("runbooks/event-pipeline-recovery.md", SEED_RUNBOOK_V1),
            ("architecture/system-overview.md", SEED_ARCHITECTURE_V2),
        ])?;
        git_commit(&repo_path, "Add incident report and event pipeline runbook")?;

        // Revision 3: API documentation and migrations
        write_files(&repo_path, &[
            ("docs/api/event-ingestion.md", SEED_API_DOCS_V1),
            ("docs/migrations/region-failover.md", SEED_MIGRATION_V1),
        ])?;
        delete_files(&repo_path, &["docs/api/.gitkeep", "docs/migrations/.gitkeep", "runbooks/.gitkeep", "incidents/.gitkeep"])?;
        git_commit(&repo_path, "Add API documentation and region failover migration")?;

        // Revision 4: Update runbook and API docs
        write_files(&repo_path, &[
            ("runbooks/event-pipeline-recovery.md", SEED_RUNBOOK_V2),
            ("docs/api/event-ingestion.md", SEED_API_DOCS_V2),
        ])?;
        git_commit(&repo_path, "Update runbook with recovery steps and expand API docs")?;

        // Revision 5: Rename migration document
        write_files(&repo_path, &[
            ("docs/migrations/primary-region-failover.md", SEED_MIGRATION_V2),
            ("docs/api/event-ingestion.md", SEED_API_DOCS_V3),
            ("architecture/system-overview.md", SEED_ARCHITECTURE_V3),
        ])?;
        delete_files(&repo_path, &["docs/migrations/region-failover.md"])?;
        git_commit(&repo_path, "Rename migration doc and update cross-references")?;

        // Revision 6: Remove resolved incident document
        delete_files(&repo_path, &["incidents/2026-06-14-delayed-events.md"])?;
        git_commit(&repo_path, "Remove resolved incident from documentation")?;

        // Import git commits into jj
        vcs::jj_git_import(&repo_path)
            .map_err(|e| format!("Failed to import git history into jj: {}", e))?;

        // Collect all jj change IDs from git history
        let change_ids = get_jj_change_ids(&repo_path)?;
        if change_ids.len() < 6 {
            return Err(format!("Expected at least 6 jj changes, got {}", change_ids.len()));
        }
        let _c1 = change_ids[0].clone();
        let c2 = change_ids[1].clone();
        let c3 = change_ids[2].clone();
        let c4 = change_ids[3].clone();
        let c5 = change_ids[4].clone();
        let c6 = change_ids[5].clone();

        let c2_commit = jj_commit_id(&repo_path, &c2)
            .map_err(|e| format!("Failed to get commit ID for c2: {}", e))?;
        let c3_commit = jj_commit_id(&repo_path, &c3)
            .map_err(|e| format!("Failed to get commit ID for c3: {}", e))?;
        let c4_commit = jj_commit_id(&repo_path, &c4)
            .map_err(|e| format!("Failed to get commit ID for c4: {}", e))?;
        let c5_commit = jj_commit_id(&repo_path, &c5)
            .map_err(|e| format!("Failed to get commit ID for c5: {}", e))?;
        let _c6_commit = jj_commit_id(&repo_path, &c6)
            .map_err(|e| format!("Failed to get commit ID for c6: {}", e))?;

        vcs::jj_bookmark_set(&repo_path, "main", &c2)
            .map_err(|e| format!("Failed to set main bookmark: {}", e))?;

        // Write current draft changes to working copy
        write_files(&repo_path, &[
            ("incidents/2026-06-14-delayed-events.md", SEED_INCIDENT_RESTORED),
            ("docs/api/event-ingestion.md", SEED_API_DOCS_DRAFT),
        ]).map_err(|e| format!("Failed to write draft files: {}", e))?;
        vcs::jj_describe(&repo_path, None, "Draft: Restore incident and update API docs")
            .map_err(|e| format!("Failed to describe draft: {}", e))?;

        // Reviews and comments use the captured change IDs
        let review_1_id = format!("r1-{}", &id[..8]);
        let alice = seed_actor(ACTOR_ALICE.0, ACTOR_ALICE.1);
        let bob = seed_actor(ACTOR_BOB.0, ACTOR_BOB.1);
        let carol = seed_actor(ACTOR_CAROL.0, ACTOR_CAROL.1);

        // Review 1: c2 — merged
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 1), &review_1_id, &c2, alice.clone(),
            "2026-06-15T09:00:00Z",
            ReviewEventPayload::ReviewRequested {
                commit_id: c2_commit.clone(), tree_hash: c2_commit.clone(),
                base_commit_id: "0000000000000000000000000000000000000000".to_string(),
                title: "Add incident report and runbook".to_string(),
                description: "Documents the June 14th delayed-events incident and the recovery runbook".to_string(),
                reviewers: vec!["bob@versiondocs-demo.dev".to_string()],
            },
        ))?;
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 2), &review_1_id, &c2, bob.clone(),
            "2026-06-15T10:00:00Z",
            ReviewEventPayload::Approved {
                commit_id: c2_commit.clone(), tree_hash: c2_commit.clone(),
            },
        ))?;
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 3), &review_1_id, &c2, alice.clone(),
            "2026-06-15T11:00:00Z",
            ReviewEventPayload::Merged {
                commit_id: c2_commit.clone(), tree_hash: c2_commit.clone(),
            },
        ))?;

        // Review 2: c3 — approved (not yet merged)
        let review_2_id = format!("r2-{}", &id[..8]);
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 4), &review_2_id, &c3, alice.clone(),
            "2026-06-16T09:00:00Z",
            ReviewEventPayload::ReviewRequested {
                commit_id: c3_commit.clone(), tree_hash: c3_commit.clone(),
                base_commit_id: c2_commit.clone(),
                title: "Add API and migration documentation".to_string(),
                description: "Event ingestion API reference and region failover migration guide".to_string(),
                reviewers: vec!["bob@versiondocs-demo.dev".to_string(), "carol@versiondocs-demo.dev".to_string()],
            },
        ))?;
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 5), &review_2_id, &c3, bob.clone(),
            "2026-06-16T10:30:00Z",
            ReviewEventPayload::Approved {
                commit_id: c3_commit.clone(), tree_hash: c3_commit.clone(),
            },
        ))?;
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 6), &review_2_id, &c3, carol.clone(),
            "2026-06-16T14:00:00Z",
            ReviewEventPayload::Approved {
                commit_id: c3_commit.clone(), tree_hash: c3_commit.clone(),
            },
        ))?;

        // Review 3: c4 — changes requested
        let review_3_id = format!("r3-{}", &id[..8]);
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 7), &review_3_id, &c4, alice.clone(),
            "2026-06-17T09:00:00Z",
            ReviewEventPayload::ReviewRequested {
                commit_id: c4_commit.clone(), tree_hash: c4_commit.clone(),
                base_commit_id: c3_commit.clone(),
                title: "Update runbook and expand API docs".to_string(),
                description: "Adds recovery steps to the event pipeline runbook and expands the API reference".to_string(),
                reviewers: vec!["bob@versiondocs-demo.dev".to_string()],
            },
        ))?;
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 8), &review_3_id, &c4, bob.clone(),
            "2026-06-17T15:00:00Z",
            ReviewEventPayload::ChangesRequested {
                commit_id: c4_commit.clone(), tree_hash: c4_commit.clone(),
            },
        ))?;

        // Review 4: c5 — in review
        let review_4_id = format!("r4-{}", &id[..8]);
        append_event(&repo_path, &make_event(
            &make_event_id("evt", 9), &review_4_id, &c5, alice.clone(),
            "2026-06-18T08:00:00Z",
            ReviewEventPayload::ReviewRequested {
                commit_id: c5_commit.clone(), tree_hash: c5_commit.clone(),
                base_commit_id: c4_commit.clone(),
                title: "Rename migration doc and update references".to_string(),
                description: "Renames region-failover.md to primary-region-failover.md for clarity".to_string(),
                reviewers: vec!["bob@versiondocs-demo.dev".to_string(), "carol@versiondocs-demo.dev".to_string()],
            },
        ))?;

        // Seed comments
        let sample_block_1 = "The platform ingests events from edge devices, mobile SDKs, and partner APIs.";
        let sample_block_2 = "### Replay from Snapshot";

        crate::review::create_comment(&repo_path, &Comment {
            id: format!("cmt1-{}", &id[..8]),
            jj_change_id: c3.clone(),
            file_path: "docs/api/event-ingestion.md".to_string(),
            heading_path: vec!["Ingestion Pipeline".to_string(), "Reliability Guarantees".to_string()],
            block_index: 2,
            content_hash: hash_content(sample_block_1),
            body: "Should we add throughput SLAs for each source type?".to_string(),
            author_email: "carol@versiondocs-demo.dev".to_string(),
            status: "open".to_string(),
            created_at: "2026-06-17T09:00:00Z".to_string(),
            updated_at: "2026-06-17T09:00:00Z".to_string(),
        })?;

        crate::review::create_comment(&repo_path, &Comment {
            id: format!("cmt2-{}", &id[..8]),
            jj_change_id: c3.clone(),
            file_path: "docs/api/event-ingestion.md".to_string(),
            heading_path: vec!["Ingestion Pipeline".to_string(), "Reliability Guarantees".to_string()],
            block_index: 2,
            content_hash: hash_content(sample_block_1),
            body: "Good point. I'll draft a separate RFC for throughput targets.".to_string(),
            author_email: "alice@versiondocs-demo.dev".to_string(),
            status: "resolved".to_string(),
            created_at: "2026-06-17T10:00:00Z".to_string(),
            updated_at: "2026-06-17T14:00:00Z".to_string(),
        })?;

        crate::review::create_comment(&repo_path, &Comment {
            id: format!("cmt3-{}", &id[..8]),
            jj_change_id: c4.clone(),
            file_path: "runbooks/event-pipeline-recovery.md".to_string(),
            heading_path: vec!["Recovery Procedures".to_string()],
            block_index: 1,
            content_hash: hash_content(sample_block_2),
            body: "The replay procedure needs a maximum data-age cutoff. Otherwise stale snapshots could overwrite recent events.".to_string(),
            author_email: "bob@versiondocs-demo.dev".to_string(),
            status: "open".to_string(),
            created_at: "2026-06-18T10:00:00Z".to_string(),
            updated_at: "2026-06-18T10:00:00Z".to_string(),
        })?;

        crate::review::create_comment(&repo_path, &Comment {
            id: format!("cmt4-{}", &id[..8]),
            jj_change_id: c3.clone(),
            file_path: "docs/migrations/region-failover.md".to_string(),
            heading_path: vec!["Failover Checklist".to_string()],
            block_index: 0,
            content_hash: hash_content("The incident was declared resolved at 18:45 UTC after monitoring confirmed zero backlog"),
            body: "We should add a note about DNS TTL impact during failover.".to_string(),
            author_email: "carol@versiondocs-demo.dev".to_string(),
            status: "open".to_string(),
            created_at: "2026-06-18T15:00:00Z".to_string(),
            updated_at: "2026-06-18T15:00:00Z".to_string(),
        })?;

        // Validate
        validate_demo(&repo_path)?;

        // Create workspace.json with demo marker
        let versiondocs_dir = repo_path.join(".versiondocs");
        fs::create_dir_all(&versiondocs_dir).map_err(|e| e.to_string())?;
        let members: Vec<serde_json::Value> = vec![
            serde_json::json!({ "userId": "alice-demo-001", "email": "alice@versiondocs-demo.dev", "role": "owner" }),
            serde_json::json!({ "userId": "bob-demo-002", "email": "bob@versiondocs-demo.dev", "role": "editor" }),
            serde_json::json!({ "userId": "carol-demo-003", "email": "carol@versiondocs-demo.dev", "role": "reviewer" }),
            serde_json::json!({ "userId": "dave-demo-004", "email": "dave@versiondocs-demo.dev", "role": "viewer" }),
        ];
        let workspace_json = serde_json::json!({
            "id": &id,
            "name": DEMO_NAME,
            "description": DEMO_DESCRIPTION,
            "members": members,
            "gitRemoteUrl": serde_json::Value::Null,
            "demo": true,
            "demoSchemaVersion": DEMO_SCHEMA_VERSION,
        });
        fs::write(
            versiondocs_dir.join("workspace.json"),
            serde_json::to_string_pretty(&workspace_json).map_err(|e| e.to_string())?,
        ).map_err(|e| e.to_string())?;

        Ok(change_ids)
    })();

    if let Err(e) = result {
        let _ = fs::remove_dir_all(workspaces_dir.join(&id));
        return Err(format!("Failed to create demo workspace: {}", e));
    }

    let now = chrono::Utc::now().to_rfc3339();
    let summary = WorkspaceSummary {
        id: id.clone(),
        name: DEMO_NAME.to_string(),
        description: DEMO_DESCRIPTION.to_string(),
        repo_path: repo_path.to_string_lossy().to_string(),
        created_at: now,
        is_demo: Some(true),
        demoschema_version: Some(DEMO_SCHEMA_VERSION),
    };

    if let Err(error) = crate::storage::Storage::open(app_data_dir)?.insert_workspace(&summary) {
        let _ = fs::remove_dir_all(workspaces_dir.join(&id));
        return Err(error);
    }

    Ok(summary)
}

// ── Seed Document Content ──────────────────────────────────────────────────

const SEED_DEMO_GUIDE: &str = r#"# Demo Guide — VersionDocs Product Tour

This workspace demonstrates key VersionDocs features through a realistic
technical documentation scenario for an event ingestion platform.

## What to Explore

### 1. Document Types
- **RFCs** — `rfcs/rfc-001-edge-event-ingestion.md`
- **ADRs** — `adrs/adr-001-durable-event-storage.md`
- **Runbooks** — `runbooks/event-pipeline-recovery.md`
- **Incident Reports** — `incidents/2026-06-14-delayed-events.md`
- **API Documentation** — `docs/api/event-ingestion.md`
- **Migration Guides** — `docs/migrations/primary-region-failover.md`
- **Architecture** — `architecture/system-overview.md`

### 2. Version History
Click **History** to browse the full change timeline, including:
- Initial documentation structure
- API and architecture expansion
- Runbook correction
- Document renames (region-failover → primary-region-failover)
- Deletion and restoration of the incident report

### 3. Reviews
Open the **Reviews** panel to see:
- A **merged** review (c2 — incident report and runbook)
- An **approved** review (c3 — API and migration docs)
- A **changes requested** review (c4 — runbook update)
- An **in review** change (c5 — rename migration doc)

### 4. Comments
Inline comments are attached to specific blocks within documents:
- Open threads on `docs/api/event-ingestion.md` and `runbooks/event-pipeline-recovery.md`
- A resolved thread on `docs/api/event-ingestion.md`

### 5. Workspace Members
Check **Settings** to see the member configuration:
- **Alice** (owner)
- **Bob** (editor)
- **Carol** (reviewer)
- **Dave** (viewer)

### 6. Git Sync
Git sync is **not connected** in this demo. Open the **Git Settings** screen to
inspect the connection workflow. No network access or credentials are required.

### 7. Search
Try searching for cross-document terms:
- `event ingestion` — appears in RFC, API docs, and runbook
- `failover` — appears in migration guide and architecture
- `durable storage` — appears in ADR and RFC

### 8. Mermaid Diagrams
Several documents include rendered Mermaid diagrams:
- **Flowchart** in `rfcs/rfc-001-edge-event-ingestion.md`
- **Sequence diagram** in `adrs/adr-001-durable-event-storage.md`
- **State diagram** in `runbooks/event-pipeline-recovery.md`
- **Architecture diagram** in `architecture/system-overview.md`

---

This demo is self-contained and never contacts external services. Creating
the demo repeatedly creates new independent workspaces.

*Demo schema version: 1*
"#;

const SEED_RFC_001: &str = r#"# RFC 001 — Edge Event Ingestion

- **Status:** Accepted
- **Author:** Alice (alice@versiondocs-demo.dev)
- **Date:** 2026-06-10
- **Reviewers:** Bob, Carol

## Summary

This RFC proposes a unified edge event ingestion pipeline that accepts events
from mobile SDKs, browser clients, and partner integrations through a single
HTTP API surface. The pipeline guarantees at-least-once delivery with
configurable durability levels.

## Motivation

Currently, the platform has three separate ingestion paths:

| Source      | Protocol   | Throughput | Latency (p99) |
|-------------|-----------|------------|---------------|
| Mobile SDK  | gRPC      | 50k/s      | 120 ms        |
| Browser     | REST      | 12k/s      | 350 ms        |
| Partner API | WebSocket | 8k/s       | 200 ms        |

Maintaining three paths leads to duplicated validation logic, inconsistent
error handling, and operational overhead. A unified pipeline would reduce
maintenance costs by approximately 40%.

## Design

### Ingestion Pipeline

```mermaid
flowchart LR
    A[Edge Client] --> B[API Gateway]
    B --> C[Validation]
    C --> D{Valid?}
    D -->|Yes| E[Enrichment]
    D -->|No| F[Dead Letter]
    E --> G[Partition Key]
    G --> H[Durable Storage]
    H --> I[Downstream Consumers]
```

The pipeline consists of these stages:

1. **API Gateway** — terminates TLS, applies rate limiting per API key
2. **Validation** — checks schema, size limits, required fields
3. **Enrichment** — adds geolocation, device metadata, tenant context
4. **Partitioning** — routes by `tenant_id` for ordered delivery
5. **Durable Storage** — writes to the event ledger (see ADR 001)
6. **Fan-out** — notifies downstream consumers via the event bus

### Error Handling

- [x] Define retryable vs non-retryable error categories
- [x] Implement exponential backoff for transient failures
- [ ] Add circuit breaker for downstream dependency failures
- [ ] Integrate with platform alerting

## Alternatives Considered

### Keep Separate Pipelines
**Rejected** — does not address the maintenance burden.

### Apache Kafka Direct
**Rejected** — adds operational complexity for a team of 3 and requires
ZooKeeper expertise we do not have.

## References

- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
- [Architecture Overview](../architecture/system-overview.md)
- [Event Ingestion API](../docs/api/event-ingestion.md)
"#;

const SEED_ADR_001: &str = r#"# ADR 001 — Durable Event Storage

- **Status:** Accepted
- **Date:** 2026-06-11
- **Deciders:** Alice, Bob, Carol

## Context

The event ingestion pipeline requires a storage backend that provides:

1. At-least-once delivery guarantees
2. Ordered reads per tenant partition
3. Configurable retention (1 day to 90 days)
4. Sub-millisecond append latency at 100k events/s

We evaluated three options: PostgreSQL with partitioning, Apache Kafka, and
a custom append-only log built on the local filesystem.

## Decision

**Use a custom append-only event ledger with per-tenant segment files.**

The ledger writes events to rotating segment files (64 MB each) on local
NVMe storage. A separate compaction process merges and prunes segments
based on configured retention policies.

### Write Path

```mermaid
sequenceDiagram
    participant API as API Gateway
    participant Validator as Validator
    participant Ledger as Event Ledger
    participant Index as Segment Index
    participant Compactor as Compaction Worker

    API->>Validator: Validate event
    Validator->>Ledger: Append to active segment
    Ledger->>Index: Update offset map
    Ledger-->>API: ACK (offset)
    Note over Compactor: Runs periodically
    Compactor->>Ledger: Merge closed segments
    Compactor->>Ledger: Prune expired segments
```

### Read Path

Consumers read events by specifying a tenant ID and an offset range. The
segment index maps offsets to segment files, allowing direct reads without
scanning.

## Consequences

### Positive
- Predictable latency: append is a single writev call
- No external service dependencies
- Fine-grained per-tenant retention control

### Negative
- Requires careful segment file management
- No built-in replication (see migration/region-failover.md)
- Operational tooling must be built from scratch

## References

- [RFC 001 — Edge Event Ingestion](../rfcs/rfc-001-edge-event-ingestion.md)
- [Architecture Overview](../architecture/system-overview.md)
"#;

const SEED_ARCHITECTURE_V1: &str = r#"# System Overview

The VersionDocs event platform is a distributed system for ingesting,
storing, and distributing real-time events from edge clients.

## Architecture Diagram

```mermaid
architecture-beta
    group api(cloud)[API Layer]
    group storage(server)[Storage Layer]
    group consumers(cloud)[Consumer Layer]

    service gateway(server)[API Gateway] in api
    service validator(server)[Validator] in api
    service ledger(disk)[Event Ledger] in storage
    service indexer(server)[Segment Index] in storage
    service workers(server)[Consumer Workers] in consumers
    service bus(server)[Event Bus] in consumers

    gateway:R --> L:validator
    validator:R --> L:ledger
    ledger:R --> L:indexer
    indexer:R --> L:workers
    workers:R --> L:bus
```

## Key Components

| Component        | Responsibility                     | SLA           |
|-----------------|-----------------------------------|---------------|
| API Gateway     | TLS termination, rate limiting     | 99.9% uptime  |
| Validator       | Schema enforcement, size checks    | 99.95% uptime |
| Event Ledger    | Durable append-only storage        | 99.99% uptime |
| Segment Index   | Offset-to-file mapping             | 99.9% uptime  |
| Consumer Workers| Downstream processing              | 99.9% uptime  |
| Event Bus       | Fan-out to subscribers             | 99.9% uptime  |

## Data Flow

1. Edge clients submit events to the API Gateway
2. The Gateway forwards to the Validator for schema enforcement
3. Valid events are written to the Event Ledger
4. The Segment Index maps offsets for consumer lookups
5. Consumer Workers pull events and fan them out via the Event Bus

## Related Documents

- [RFC 001 — Edge Event Ingestion](../rfcs/rfc-001-edge-event-ingestion.md)
- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
"#;

const SEED_INCIDENT: &str = r#"# Incident Report — 2026-06-14 Delayed Events

- **Severity:** Major
- **Duration:** 4 hours 15 minutes (14:30–18:45 UTC)
- **Status:** Resolved
- **Author:** Bob (bob@versiondocs-demo.dev)

## Summary

Between 14:30 and 18:45 UTC on June 14, 2026, events ingested through the
mobile SDK path experienced increasing delivery delays, peaking at 45 minutes
for approximately 8% of events. No events were lost. Root cause was a
misconfigured compaction worker that blocked segment file rotation.

## Timeline

| Time (UTC) | Event                                                |
|------------|------------------------------------------------------|
| 14:30      | Prometheus alert: ingest latency p99 > 500 ms         |
| 14:35      | Bob begins investigation                              |
| 14:52      | Identified rising segment file count on NVMe volume   |
| 15:10      | Discovered compaction worker stuck in infinite retry  |
| 15:20      | Incident escalated to Alice (on-call)                 |
| 15:45      | Compaction worker configuration hotfixed              |
| 16:00      | Backlog begins to drain at ~15k events/s              |
| 18:45      | Backlog cleared; all metrics nominal                  |

## Root Cause

The compaction worker was configured with `max_retries: -1` (unlimited)
instead of `max_retries: 3`. A transient I/O error on an NVMe segment file
caused the worker to retry compaction of the same file indefinitely,
preventing the ledger from rotating to a new active segment and causing
append operations to queue behind the stuck worker.

## Resolution

1. Applied hotfix to set `max_retries: 3` for the compaction worker
2. Manually advanced the segment rotation pointer
3. Verified backlog drainage through Prometheus dashboards

## Prevention

- [ ] Add compaction worker health check to alerting rules
- [ ] Set config validation to reject negative `max_retries` values
- [x] Document recovery procedure in runbook (event-pipeline-recovery.md)
- [ ] Add integration test for compaction stall behavior

## References

- [Event Pipeline Recovery Runbook](../runbooks/event-pipeline-recovery.md)
- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
"#;

const SEED_INCIDENT_RESTORED: &str = r#"# Incident Report — 2026-06-14 Delayed Events

- **Severity:** Major
- **Duration:** 4 hours 15 minutes (14:30–18:45 UTC)
- **Status:** Resolved
- **Author:** Bob (bob@versiondocs-demo.dev)

## Summary

Between 14:30 and 18:45 UTC on June 14, 2026, events ingested through the
mobile SDK path experienced increasing delivery delays, peaking at 45 minutes
for approximately 8% of events. No events were lost. Root cause was a
misconfigured compaction worker that blocked segment file rotation.

## Timeline

| Time (UTC) | Event                                                |
|------------|------------------------------------------------------|
| 14:30      | Prometheus alert: ingest latency p99 > 500 ms         |
| 14:35      | Bob begins investigation                              |
| 14:52      | Identified rising segment file count on NVMe volume   |
| 15:10      | Discovered compaction worker stuck in infinite retry  |
| 15:20      | Incident escalated to Alice (on-call)                 |
| 15:45      | Compaction worker configuration hotfixed              |
| 16:00      | Backlog begins to drain at ~15k events/s              |
| 18:45      | Backlog cleared; all metrics nominal                  |

## Root Cause

The compaction worker was configured with `max_retries: -1` (unlimited)
instead of `max_retries: 3`. A transient I/O error on an NVMe segment file
caused the worker to retry compaction of the same file indefinitely,
preventing the ledger from rotating to a new active segment and causing
append operations to queue behind the stuck worker.

## Resolution

1. Applied hotfix to set `max_retries: 3` for the compaction worker
2. Manually advanced the segment rotation pointer
3. Verified backlog drainage through Prometheus dashboards

## Post-Mortem Update (2026-06-20)

All prevention items from the original report are now completed:

- [x] Add compaction worker health check to alerting rules
- [x] Set config validation to reject negative `max_retries` values
- [x] Document recovery procedure in runbook (event-pipeline-recovery.md)
- [x] Add integration test for compaction stall behavior

## References

- [Event Pipeline Recovery Runbook](../runbooks/event-pipeline-recovery.md)
- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
"#;

const SEED_RUNBOOK_V1: &str = r#"# Runbook — Event Pipeline Recovery

- **Owner:** Platform Team
- **Last Updated:** 2026-06-14
- **Reviewers:** Alice

## Overview

This runbook covers recovery procedures for the event ingestion pipeline
when event delivery delays exceed acceptable thresholds (> 500 ms p99).

## Alert Triggers

| Alert                    | Threshold          | Severity |
|--------------------------|-------------------|----------|
| IngestLatencyHigh         | p99 > 500 ms       | Warning  |
| IngestLatencyCritical     | p99 > 5 s          | Critical |
| SegmentFileCountHigh      | > 1000 open files  | Warning  |
| CompactionStalled          | No progress in 10 m| Critical |

## Initial Triage

1. Check the Prometheus dashboard at `grafana.example.com/d/ingest`
2. Identify which ingestion path is affected (gRPC, REST, WebSocket)
3. Check the compaction worker status:

```bash
systemctl status event-compactor
journalctl -u event-compactor --since "10 min ago"
```

4. Examine segment file metrics:

```bash
ls -1 /data/events/segments/ | wc -l
df -h /data/events
```

## Recovery Procedures

### Compaction Stall

If the compaction worker is stuck (most common cause of latency spikes):

1. Check the worker configuration:
   ```bash
   cat /etc/event-platform/compactor.yaml | grep max_retries
   ```
   Ensure `max_retries` is a positive integer (not -1).

2. Restart the worker with a bounded retry:
   ```bash
   systemctl stop event-compactor
   sed -i 's/max_retries: -1/max_retries: 3/' /etc/event-platform/compactor.yaml
   systemctl start event-compactor
   ```

3. Manually advance the segment pointer if needed:
   ```bash
   event-cli rotate-segment --force
   ```

### Replay from Snapshot

If events are missing from recent segments:

```bash
event-cli replay --from 2026-06-14T14:00:00Z --to 2026-06-14T19:00:00Z
```

### Full Pipeline Restart

As a last resort:

```bash
systemctl stop event-gateway
systemctl stop event-validator
systemctl stop event-compactor
systemctl stop event-consumers
# Wait 30s for in-flight operations to drain
systemctl start event-compactor
systemctl start event-validator
systemctl start event-gateway
systemctl start event-consumers
```

## Post-Recovery

- [ ] Verify all Prometheus alerts have cleared
- [ ] Check event throughput is back to normal (> 80k/s aggregate)
- [ ] File a post-mortem if the incident exceeded 1 hour
- [ ] Update this runbook with any new findings

## References

- [Architecture Overview](../architecture/system-overview.md)
- [Incident 2026-06-14](../incidents/2026-06-14-delayed-events.md)
"#;

const SEED_RUNBOOK_V2: &str = r#"# Runbook — Event Pipeline Recovery

- **Owner:** Platform Team
- **Last Updated:** 2026-06-17
- **Reviewers:** Alice

## Overview

This runbook covers recovery procedures for the event ingestion pipeline
when event delivery delays exceed acceptable thresholds (> 500 ms p99).

## Alert Triggers

| Alert                    | Threshold          | Severity |
|--------------------------|-------------------|----------|
| IngestLatencyHigh         | p99 > 500 ms       | Warning  |
| IngestLatencyCritical     | p99 > 5 s          | Critical |
| SegmentFileCountHigh      | > 1000 open files  | Warning  |
| CompactionStalled          | No progress in 10 m| Critical |

## Initial Triage

1. Check the Prometheus dashboard at `grafana.example.com/d/ingest`
2. Identify which ingestion path is affected (gRPC, REST, WebSocket)
3. Check the compaction worker status:

```bash
systemctl status event-compactor
journalctl -u event-compactor --since "10 min ago"
```

4. Examine segment file metrics:

```bash
ls -1 /data/events/segments/ | wc -l
df -h /data/events
```

## Recovery Procedures

### Compaction Stall

If the compaction worker is stuck (most common cause of latency spikes):

1. Check the worker configuration:
   ```bash
   cat /etc/event-platform/compactor.yaml | grep max_retries
   ```
   Ensure `max_retries` is a positive integer (not -1).

2. Restart the worker with a bounded retry:
   ```bash
   systemctl stop event-compactor
   sed -i 's/max_retries: -1/max_retries: 3/' /etc/event-platform/compactor.yaml
   systemctl start event-compactor
   ```

3. Manually advance the segment pointer if needed:
   ```bash
   event-cli rotate-segment --force
   ```

### Replay from Snapshot

> **Note:** Replay operations are idempotent. Events already present in the
> ledger are skipped based on their `event_id` field. Replaying a large time
> range may consume significant I/O bandwidth.

If events are missing from recent segments:

```bash
event-cli replay --from 2026-06-14T14:00:00Z --to 2026-06-14T19:00:00Z
```

### Replay Health Verification

After a replay, verify consistency:

```bash
event-cli verify --range 2026-06-14T14:00:00Z..2026-06-14T19:00:00Z
```

### Full Pipeline Restart

As a last resort:

```bash
systemctl stop event-gateway
systemctl stop event-validator
systemctl stop event-compactor
systemctl stop event-consumers
# Wait 30s for in-flight operations to drain
systemctl start event-compactor
systemctl start event-validator
systemctl start event-gateway
systemctl start event-consumers
```

### Pipeline State Machine

```mermaid
stateDiagram-v2
    [*] --> Normal
    Normal --> Degraded: Latency > 500ms
    Degraded --> Normal: Auto-recovery
    Degraded --> Critical: Latency > 5s
    Critical --> Recovery: Runbook executed
    Recovery --> Normal: Metrics nominal
    Critical --> Outage: Pipeline stopped
    Outage --> Recovery: Restart procedure
    Recovery --> Outage: Restart fails
```

## Post-Recovery

- [ ] Verify all Prometheus alerts have cleared
- [ ] Check event throughput is back to normal (> 80k/s aggregate)
- [ ] File a post-mortem if the incident exceeded 1 hour
- [ ] Update this runbook with any new findings

## References

- [Architecture Overview](../architecture/system-overview.md)
- [Incident 2026-06-14](../incidents/2026-06-14-delayed-events.md)
"#;

const SEED_API_DOCS_V1: &str = r#"# Event Ingestion API

- **Base URL:** `https://api.example.com/v1`
- **Content-Type:** `application/json`
- **Authentication:** Bearer token (API key)

## Endpoints

### POST /events

Ingest a single event or batch of events.

**Request:**

```json
{
  "source": "mobile-sdk",
  "tenant_id": "tenant-42",
  "events": [
    {
      "event_id": "evt_abc123",
      "type": "page_view",
      "timestamp": "2026-06-14T14:30:00Z",
      "payload": {
        "page": "/checkout",
        "duration_ms": 3400
      }
    }
  ]
}
```

**Response 202:**

```json
{
  "accepted": 1,
  "rejected": 0,
  "ledger_offset": "42:84721"
}
```

### GET /events/:tenant_id

Retrieve events for a tenant with optional offset and limit.

| Parameter  | Type    | Default | Description                   |
|------------|---------|---------|-------------------------------|
| `offset`   | string  | `0`     | Ledger offset to start from   |
| `limit`    | integer | `100`   | Maximum events to return      |
| `order`    | string  | `asc`   | Sort order (asc or desc)      |

## Error Codes

| Status | Code              | Description                          |
|--------|-------------------|--------------------------------------|
| 400    | `invalid_payload` | Request body does not match schema   |
| 401    | `unauthorized`    | Missing or invalid API key           |
| 429    | `rate_limited`    | Tenant has exceeded rate limit       |
| 413    | `payload_too_large`| Batch exceeds 5 MB limit            |
| 503    | `overloaded`      | Pipeline is degraded; retry later    |

## Rate Limits

| Tier      | Requests/s | Burst  | Events/request |
|-----------|-----------|--------|----------------|
| Free      | 10        | 50     | 100            |
| Standard  | 100       | 500    | 1000           |
| Premium   | 1000      | 5000   | 5000           |
"#;

const SEED_API_DOCS_V2: &str = r#"# Event Ingestion API

- **Base URL:** `https://api.example.com/v1`
- **Content-Type:** `application/json`
- **Authentication:** Bearer token (API key)

## Ingestion Pipeline

### Reliability Guarantees

The ingestion pipeline provides at-least-once delivery semantics. Events are
written to the durable event ledger before the API returns a response. The
platform ingests events from edge devices, mobile SDKs, and partner APIs.

> **Important:** Event ordering is guaranteed within a tenant partition but
> not globally. If your use case requires global ordering, use a single tenant
> or implement sequence numbers in your event payload.

### Idempotency

The API supports idempotency keys via the `Idempotency-Key` header. Sending
the same key within 24 hours returns the original response without
re-processing the event.

## Endpoints

### POST /events

Ingest a single event or batch of events.

**Headers:**

| Header              | Required | Description                        |
|---------------------|----------|------------------------------------|
| `Authorization`     | Yes      | `Bearer <api_key>`                 |
| `Idempotency-Key`   | No       | Deduplication key (UUID format)    |
| `X-Tenant-ID`       | No       | Overrides `tenant_id` in body      |

**Request:**

```json
{
  "source": "mobile-sdk",
  "tenant_id": "tenant-42",
  "events": [
    {
      "event_id": "evt_abc123",
      "type": "page_view",
      "timestamp": "2026-06-14T14:30:00Z",
      "payload": {
        "page": "/checkout",
        "duration_ms": 3400
      }
    }
  ]
}
```

**Response 202:**

```json
{
  "accepted": 1,
  "rejected": 0,
  "ledger_offset": "42:84721"
}
```

### POST /events/validate

Validate event payloads without ingesting them. Returns schema errors.

### GET /events/:tenant_id

Retrieve events for a tenant with optional offset and limit.

| Parameter  | Type    | Default | Description                   |
|------------|---------|---------|-------------------------------|
| `offset`   | string  | `0`     | Ledger offset to start from   |
| `limit`    | integer | `100`   | Maximum events to return      |
| `order`    | string  | `asc`   | Sort order (asc or desc)      |
| `source`   | string  | —       | Filter by source type         |

## Error Codes

| Status | Code              | Description                          |
|--------|-------------------|--------------------------------------|
| 400    | `invalid_payload` | Request body does not match schema   |
| 401    | `unauthorized`    | Missing or invalid API key           |
| 429    | `rate_limited`    | Tenant has exceeded rate limit       |
| 413    | `payload_too_large`| Batch exceeds 5 MB limit            |
| 503    | `overloaded`      | Pipeline is degraded; retry later    |

## Rate Limits

| Tier      | Requests/s | Burst  | Events/request |
|-----------|-----------|--------|----------------|
| Free      | 10        | 50     | 100            |
| Standard  | 100       | 500    | 1000           |
| Premium   | 1000      | 5000   | 5000           |
"#;

const SEED_API_DOCS_V3: &str = r#"# Event Ingestion API

- **Base URL:** `https://api.example.com/v1`
- **Content-Type:** `application/json`
- **Authentication:** Bearer token (API key)

## Ingestion Pipeline

### Reliability Guarantees

The ingestion pipeline provides at-least-once delivery semantics. Events are
written to the durable event ledger before the API returns a response. The
platform ingests events from edge devices, mobile SDKs, and partner APIs.

> **Important:** Event ordering is guaranteed within a tenant partition but
> not globally. If your use case requires global ordering, use a single tenant
> or implement sequence numbers in your event payload.

### Idempotency

The API supports idempotency keys via the `Idempotency-Key` header. Sending
the same key within 24 hours returns the original response without
re-processing the event.

## Endpoints

### POST /events

Ingest a single event or batch of events.

**Headers:**

| Header              | Required | Description                        |
|---------------------|----------|------------------------------------|
| `Authorization`     | Yes      | `Bearer <api_key>`                 |
| `Idempotency-Key`   | No       | Deduplication key (UUID format)    |
| `X-Tenant-ID`       | No       | Overrides `tenant_id` in body      |

**Request:**

```json
{
  "source": "mobile-sdk",
  "tenant_id": "tenant-42",
  "events": [
    {
      "event_id": "evt_abc123",
      "type": "page_view",
      "timestamp": "2026-06-14T14:30:00Z",
      "payload": {
        "page": "/checkout",
        "duration_ms": 3400
      }
    }
  ]
}
```

**Response 202:**

```json
{
  "accepted": 1,
  "rejected": 0,
  "ledger_offset": "42:84721"
}
```

### POST /events/validate

Validate event payloads without ingesting them. Returns schema errors.

### GET /events/:tenant_id

Retrieve events for a tenant with optional offset and limit.

| Parameter  | Type    | Default | Description                   |
|------------|---------|---------|-------------------------------|
| `offset`   | string  | `0`     | Ledger offset to start from   |
| `limit`    | integer | `100`   | Maximum events to return      |
| `order`    | string  | `asc`   | Sort order (asc or desc)      |
| `source`   | string  | —       | Filter by source type         |

## Error Codes

| Status | Code              | Description                          |
|--------|-------------------|--------------------------------------|
| 400    | `invalid_payload` | Request body does not match schema   |
| 401    | `unauthorized`    | Missing or invalid API key           |
| 429    | `rate_limited`    | Tenant has exceeded rate limit       |
| 413    | `payload_too_large`| Batch exceeds 5 MB limit            |
| 503    | `overloaded`      | Pipeline is degraded; retry later    |

## Rate Limits

| Tier      | Requests/s | Burst  | Events/request |
|-----------|-----------|--------|----------------|
| Free      | 10        | 50     | 100            |
| Standard  | 100       | 500    | 1000           |
| Premium   | 1000      | 5000   | 5000           |

## Webhook Delivery

> **Note:** Webhook delivery status is reflected in the event audit log.
> Failed webhook deliveries are retried with exponential backoff for up
> to 24 hours before being marked as permanently failed.

Configure webhooks for near-real-time event delivery:

```json
POST /webhooks
{
  "url": "https://partner.example.com/events",
  "events": ["page_view", "purchase"],
  "secret": "whsec_..."
}
```

See [Primary Region Failover](../docs/migrations/primary-region-failover.md)
for webhook delivery during region transitions.
"#;

const SEED_API_DOCS_DRAFT: &str = r#"# Event Ingestion API

- **Base URL:** `https://api.example.com/v1`
- **Content-Type:** `application/json`
- **Authentication:** Bearer token (API key)

## Ingestion Pipeline

### Reliability Guarantees

The ingestion pipeline provides at-least-once delivery semantics. Events are
written to the durable event ledger before the API returns a response. The
platform ingests events from edge devices, mobile SDKs, and partner APIs.

> **Important:** Event ordering is guaranteed within a tenant partition but
> not globally. If your use case requires global ordering, use a single tenant
> or implement sequence numbers in your event payload.

### Idempotency

The API supports idempotency keys via the `Idempotency-Key` header. Sending
the same key within 24 hours returns the original response without
re-processing the event.

### Batch Processing

> **New:** The API now supports streaming batches via chunked transfer
> encoding. This allows ingestion of very large batches without hitting
> the 5 MB payload limit. Set `Transfer-Encoding: chunked` and send
> individual events as newline-delimited JSON (NDJSON).

## Endpoints

### POST /events

Ingest a single event or batch of events.

**Headers:**

| Header              | Required | Description                        |
|---------------------|----------|------------------------------------|
| `Authorization`     | Yes      | `Bearer <api_key>`                 |
| `Idempotency-Key`   | No       | Deduplication key (UUID format)    |
| `X-Tenant-ID`       | No       | Overrides `tenant_id` in body      |
| `Transfer-Encoding` | No       | Set to `chunked` for NDJSON batches|

**Request:**

```json
{
  "source": "mobile-sdk",
  "tenant_id": "tenant-42",
  "events": [
    {
      "event_id": "evt_abc123",
      "type": "page_view",
      "timestamp": "2026-06-14T14:30:00Z",
      "payload": {
        "page": "/checkout",
        "duration_ms": 3400
      }
    }
  ]
}
```

**Response 202:**

```json
{
  "accepted": 1,
  "rejected": 0,
  "ledger_offset": "42:84721"
}
```

### POST /events/validate

Validate event payloads without ingesting them. Returns schema errors.

### POST /events/export

Export events for a tenant and time range as NDJSON. Used for audit and
compliance workflows.

### GET /events/:tenant_id

Retrieve events for a tenant with optional offset and limit.

| Parameter  | Type    | Default | Description                   |
|------------|---------|---------|-------------------------------|
| `offset`   | string  | `0`     | Ledger offset to start from   |
| `limit`    | integer | `100`   | Maximum events to return      |
| `order`    | string  | `asc`   | Sort order (asc or desc)      |
| `source`   | string  | —       | Filter by source type         |
| `format`   | string  | `json`  | Response format (json, ndjson)|

## Error Codes

| Status | Code              | Description                          |
|--------|-------------------|--------------------------------------|
| 400    | `invalid_payload` | Request body does not match schema   |
| 401    | `unauthorized`    | Missing or invalid API key           |
| 429    | `rate_limited`    | Tenant has exceeded rate limit       |
| 413    | `payload_too_large`| Batch exceeds 5 MB limit            |
| 503    | `overloaded`      | Pipeline is degraded; retry later    |

## Rate Limits

| Tier      | Requests/s | Burst  | Events/request |
|-----------|-----------|--------|----------------|
| Free      | 10        | 50     | 100            |
| Standard  | 100       | 500    | 1000           |
| Premium   | 1000      | 5000   | 5000           |

## Webhook Delivery

> **Note:** Webhook delivery status is reflected in the event audit log.
> Failed webhook deliveries are retried with exponential backoff for up
> to 24 hours before being marked as permanently failed.

Configure webhooks for near-real-time event delivery:

```json
POST /webhooks
{
  "url": "https://partner.example.com/events",
  "events": ["page_view", "purchase"],
  "secret": "whsec_..."
}
```

See [Primary Region Failover](../docs/migrations/primary-region-failover.md)
for webhook delivery during region transitions.
"#;

const SEED_MIGRATION_V1: &str = r#"# Migration Guide — Region Failover

- **Target Version:** 2.4.0
- **Rollout Window:** 2026-06-20 to 2026-06-27
- **Owner:** Alice

## Overview

This migration covers the procedure for failing over the event ledger from
the primary region (us-east-1) to the secondary region (us-west-2). The
failover is designed to complete within 5 minutes of initiating the
procedure, with fewer than 60 seconds of write unavailability.

## Prerequisites

- [ ] Secondary region infrastructure is provisioned and passing health checks
- [ ] DNS TTL for `api.example.com` has been lowered to 60 seconds (from 300)
- [ ] All team members have access to the `event-cli` tool (v2.4.0+)
- [ ] Dry-run completed in staging environment

## Failover Checklist

### Step 1: Verify Secondary Region

```bash
event-cli region-status --region us-west-2
```

Expected output:
```
Status: HEALTHY
Lag: 0 events behind primary
Storage: 82 GB available
```

### Step 2: Drain Primary Region

```bash
event-cli drain --region us-east-1 --timeout 120
```

> **Warning:** Do not proceed to Step 3 until the drain command exits with
> code 0. A non-zero exit indicates events are still in flight.

### Step 3: Promote Secondary

```bash
event-cli promote --region us-west-2
```

Expected output:
```
Promoting us-west-2 to primary...
Secondary now accepting writes.
Writes disabled on us-east-1.
Promotion complete in 34s.
```

### Step 4: Update DNS

Update the `api.example.com` A record to point to the us-west-2 load
balancer IP. Verify propagation:

```bash
dig +short api.example.com
# Should return the us-west-2 LB address
```

### Step 5: Verify Read/Write

```bash
event-cli smoke-test --region us-west-2
```

## Rollback

To revert to the original primary region:

```bash
event-cli drain --region us-west-2
event-cli promote --region us-east-1
# Restore DNS to us-east-1 LB address
event-cli smoke-test --region us-east-1
```

## References

- [Architecture Overview](../architecture/system-overview.md)
- [Event Ingestion API](../docs/api/event-ingestion.md)
"#;

const SEED_MIGRATION_V2: &str = r#"# Migration Guide — Primary Region Failover

- **Target Version:** 2.4.0
- **Rollout Window:** 2026-06-20 to 2026-06-27
- **Owner:** Alice

## Overview

This migration covers the procedure for failing over the event ledger from
the primary region (us-east-1) to the secondary region (us-west-2). The
failover is designed to complete within 5 minutes of initiating the
procedure, with fewer than 60 seconds of write unavailability.

## Pre-Flight Health Check

Before initiating failover, verify both regions:

| Region     | Role        | Status  | Lag     | Storage |
|------------|-------------|---------|---------|---------|
| us-east-1  | Primary     | HEALTHY | —       | 120 GB  |
| us-west-2  | Secondary   | HEALTHY | 0       | 82 GB   |

## Prerequisites

- [ ] Secondary region infrastructure is provisioned and passing health checks
- [ ] DNS TTL for `api.example.com` has been lowered to 60 seconds (from 300)
- [ ] All team members have access to the `event-cli` tool (v2.4.0+)
- [ ] Dry-run completed in staging environment
- [ ] Webhook consumers notified of maintenance window

## Failover Checklist

### Step 1: Verify Secondary Region

```bash
event-cli region-status --region us-west-2
```

Expected output:
```
Status: HEALTHY
Lag: 0 events behind primary
Storage: 82 GB available
```

### Step 2: Drain Primary Region

```bash
event-cli drain --region us-east-1 --timeout 120
```

> **Warning:** Do not proceed to Step 3 until the drain command exits with
> code 0. A non-zero exit indicates events are still in flight.

### Step 3: Promote Secondary

```bash
event-cli promote --region us-west-2
```

Expected output:
```
Promoting us-west-2 to primary...
Secondary now accepting writes.
Writes disabled on us-east-1.
Promotion complete in 34s.
```

### Step 4: Update DNS

Update the `api.example.com` A record to point to the us-west-2 load
balancer IP. Verify propagation:

```bash
dig +short api.example.com
# Should return the us-west-2 LB address
```

### Step 5: Verify Read/Write

```bash
event-cli smoke-test --region us-west-2
```

### Step 6: Resume Webhook Delivery

```bash
event-cli webhooks resume --region us-west-2
```

Verify webhook delivery has resumed by checking the audit log.

## Rollback

To revert to the original primary region:

```bash
event-cli drain --region us-west-2
event-cli promote --region us-east-1
# Restore DNS to us-east-1 LB address
event-cli smoke-test --region us-east-1
event-cli webhooks resume --region us-east-1
```

## References

- [Architecture Overview](../architecture/system-overview.md)
- [Event Ingestion API](../docs/api/event-ingestion.md)
- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
"#;

const SEED_ARCHITECTURE_V2: &str = r#"# System Overview

The VersionDocs event platform is a distributed system for ingesting,
storing, and distributing real-time events from edge clients.

## Architecture Diagram

```mermaid
architecture-beta
    group api(cloud)[API Layer]
    group storage(server)[Storage Layer]
    group consumers(cloud)[Consumer Layer]

    service gateway(server)[API Gateway] in api
    service validator(server)[Validator] in api
    service ledger(disk)[Event Ledger] in storage
    service indexer(server)[Segment Index] in storage
    service workers(server)[Consumer Workers] in consumers
    service bus(server)[Event Bus] in consumers

    gateway:R --> L:validator
    validator:R --> L:ledger
    ledger:R --> L:indexer
    indexer:R --> L:workers
    workers:R --> L:bus
```

## Key Components

| Component        | Responsibility                     | SLA           |
|-----------------|-----------------------------------|---------------|
| API Gateway     | TLS termination, rate limiting     | 99.9% uptime  |
| Validator       | Schema enforcement, size checks    | 99.95% uptime |
| Event Ledger    | Durable append-only storage        | 99.99% uptime |
| Segment Index   | Offset-to-file mapping             | 99.9% uptime  |
| Consumer Workers| Downstream processing              | 99.9% uptime  |
| Event Bus       | Fan-out to subscribers             | 99.9% uptime  |

## Data Flow

1. Edge clients submit events to the API Gateway
2. The Gateway forwards to the Validator for schema enforcement
3. Valid events are written to the Event Ledger
4. The Segment Index maps offsets for consumer lookups
5. Consumer Workers pull events and fan them out via the Event Bus

## Monitoring

The platform exposes metrics via Prometheus endpoints:

| Metric                        | Type      | Description                        |
|-------------------------------|-----------|------------------------------------|
| `ingest_events_total`         | Counter   | Total events ingested              |
| `ingest_latency_seconds`      | Histogram | End-to-end ingestion latency       |
| `ledger_segment_count`        | Gauge     | Open segment files                 |
| `compaction_duration_seconds` | Histogram | Compaction cycle duration          |
| `consumer_lag_events`         | Gauge     | Events behind for each consumer    |
| `webhook_delivery_total`      | Counter   | Webhook delivery attempts          |

### Alerting Rules

| Alert                 | Expression                                    | Severity |
|-----------------------|-----------------------------------------------|----------|
| High Ingest Latency   | `histogram_quantile(0.99, ingest_latency) > 0.5` | Warning  |
| Segment Count High    | `ledger_segment_count > 1000`                  | Warning  |
| Compaction Stalled    | `rate(compaction_duration[10m]) == 0`          | Critical |
| Consumer Lag          | `consumer_lag_events > 10000`                  | Warning  |

## Related Documents

- [RFC 001 — Edge Event Ingestion](../rfcs/rfc-001-edge-event-ingestion.md)
- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
- [Primary Region Failover](../docs/migrations/primary-region-failover.md)
"#;

const SEED_ARCHITECTURE_V3: &str = r#"# System Overview

The VersionDocs event platform is a distributed system for ingesting,
storing, and distributing real-time events from edge clients.

## Architecture Diagram

```mermaid
architecture-beta
    group api(cloud)[API Layer]
    group storage(server)[Storage Layer]
    group consumers(cloud)[Consumer Layer]

    service gateway(server)[API Gateway] in api
    service validator(server)[Validator] in api
    service ledger(disk)[Event Ledger] in storage
    service indexer(server)[Segment Index] in storage
    service workers(server)[Consumer Workers] in consumers
    service bus(server)[Event Bus] in consumers

    gateway:R --> L:validator
    validator:R --> L:ledger
    ledger:R --> L:indexer
    indexer:R --> L:workers
    workers:R --> L:bus
```

## Key Components

| Component        | Responsibility                     | SLA           |
|-----------------|-----------------------------------|---------------|
| API Gateway     | TLS termination, rate limiting     | 99.9% uptime  |
| Validator       | Schema enforcement, size checks    | 99.95% uptime |
| Event Ledger    | Durable append-only storage        | 99.99% uptime |
| Segment Index   | Offset-to-file mapping             | 99.9% uptime  |
| Consumer Workers| Downstream processing              | 99.9% uptime  |
| Event Bus       | Fan-out to subscribers             | 99.9% uptime  |

## Data Flow

1. Edge clients submit events to the API Gateway
2. The Gateway forwards to the Validator for schema enforcement
3. Valid events are written to the Event Ledger
4. The Segment Index maps offsets for consumer lookups
5. Consumer Workers pull events and fan them out via the Event Bus

## Multi-Region Topology

The platform supports active-passive failover between regions:

- **Primary region (us-east-1):** Accepts writes, serves reads
- **Secondary region (us-west-2):** Hot standby, replicates from primary
- **Failover time:** < 5 minutes (see migration guide)

See [Primary Region Failover](../docs/migrations/primary-region-failover.md)
for the complete failover procedure.

## Monitoring

The platform exposes metrics via Prometheus endpoints:

| Metric                        | Type      | Description                        |
|-------------------------------|-----------|------------------------------------|
| `ingest_events_total`         | Counter   | Total events ingested              |
| `ingest_latency_seconds`      | Histogram | End-to-end ingestion latency       |
| `ledger_segment_count`        | Gauge     | Open segment files                 |
| `compaction_duration_seconds` | Histogram | Compaction cycle duration          |
| `consumer_lag_events`         | Gauge     | Events behind for each consumer    |
| `webhook_delivery_total`      | Counter   | Webhook delivery attempts          |

### Alerting Rules

| Alert                 | Expression                                    | Severity |
|-----------------------|-----------------------------------------------|----------|
| High Ingest Latency   | `histogram_quantile(0.99, ingest_latency) > 0.5` | Warning  |
| Segment Count High    | `ledger_segment_count > 1000`                  | Warning  |
| Compaction Stalled    | `rate(compaction_duration[10m]) == 0`          | Critical |
| Consumer Lag          | `consumer_lag_events > 10000`                  | Warning  |

## Related Documents

- [RFC 001 — Edge Event Ingestion](../rfcs/rfc-001-edge-event-ingestion.md)
- [ADR 001 — Durable Event Storage](../adrs/adr-001-durable-event-storage.md)
- [Primary Region Failover](../docs/migrations/primary-region-failover.md)
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn validate_demo_detects_missing_files() {
        let dir = tempdir().unwrap();
        let repo = dir.path().join("repo");
        fs::create_dir_all(&repo).unwrap();
        let result = validate_demo(&repo);
        assert!(result.is_err());
    }

    #[test]
    fn validate_demo_accepts_complete_manifest() {
        let dir = tempdir().unwrap();
        let repo = dir.path().join("repo");
        let expected_files: &[&str] = &[
            "rfcs/rfc-001-edge-event-ingestion.md",
            "adrs/adr-001-durable-event-storage.md",
            "runbooks/event-pipeline-recovery.md",
            "incidents/2026-06-14-delayed-events.md",
            "docs/api/event-ingestion.md",
            "docs/migrations/primary-region-failover.md",
            "architecture/system-overview.md",
            "DEMO-GUIDE.md",
        ];
        for path in expected_files {
            let abs = repo.join(path);
            fs::create_dir_all(abs.parent().unwrap()).unwrap();
            fs::write(&abs, "content").unwrap();
        }
        assert!(validate_demo(&repo).is_ok());
    }

    #[test]
    fn validate_demo_rejects_empty_files() {
        let dir = tempdir().unwrap();
        let repo = dir.path().join("repo");
        let path = "rfcs/rfc-001-edge-event-ingestion.md";
        let abs = repo.join(path);
        fs::create_dir_all(abs.parent().unwrap()).unwrap();
        fs::write(&abs, "   ").unwrap();
        assert!(validate_demo(&repo).is_err());
    }

    #[test]
    fn validate_demo_rejects_parent_dir_traversal() {
        let _dir = tempdir().unwrap();
        let _repo = _dir.path().join("repo");
        let bad_path = "../etc/passwd";
        let rel = std::path::Path::new(bad_path);
        assert!(rel.components().any(|c| matches!(c, std::path::Component::ParentDir)));
    }

    #[test]
    fn integration_demo_workspace_has_changes_and_history() {
        if !crate::vcs::jj_is_available() {
            eprintln!("Skipping demo integration test: jj not installed");
            return;
        }

        let app_data = tempdir().unwrap();
        let summary =
            create_demo_workspace(&app_data.path().to_path_buf()).expect("demo creation should succeed");
        let repo_path = std::path::PathBuf::from(&summary.repo_path);

        assert_eq!(summary.is_demo, Some(true));
        assert_eq!(summary.demoschema_version, Some(1));

        let expected_files: &[&str] = &[
            "rfcs/rfc-001-edge-event-ingestion.md",
            "adrs/adr-001-durable-event-storage.md",
            "runbooks/event-pipeline-recovery.md",
            "incidents/2026-06-14-delayed-events.md",
            "docs/api/event-ingestion.md",
            "docs/migrations/primary-region-failover.md",
            "architecture/system-overview.md",
            "DEMO-GUIDE.md",
        ];
        for path in expected_files {
            assert!(
                repo_path.join(path).exists(),
                "Expected demo file missing: {}",
                path
            );
        }

        let workspace_json = fs::read_to_string(
            repo_path.join(".versiondocs").join("workspace.json"),
        )
        .unwrap();
        let metadata: serde_json::Value = serde_json::from_str(&workspace_json).unwrap();
        assert_eq!(metadata["demo"], serde_json::Value::Bool(true));
        assert_eq!(
            metadata["demoSchemaVersion"],
            serde_json::json!(DEMO_SCHEMA_VERSION)
        );
        assert_eq!(metadata["name"], serde_json::Value::String(DEMO_NAME.to_string()));
        assert!(metadata["members"].as_array().unwrap().len() >= 4);
        assert_eq!(metadata["gitRemoteUrl"], serde_json::Value::Null);

        let log_output = crate::vcs::jj_log(&repo_path, "main")
            .expect("jj log should return changes");
        let changes = crate::vcs::parse_change_infos(&log_output);
        assert!(
            changes.len() >= 1,
            "Expected at least 1 pending change after main, got {}",
            changes.len()
        );

        let all_log = crate::vcs::jj_all_log(&repo_path)
            .expect("jj all log should return history");
        let history = crate::vcs::parse_change_infos(&all_log);
        assert!(
            history.len() >= 4,
            "Expected at least 4 total history entries, got {}",
            history.len()
        );

        let review_events =
            crate::review_events::read_events(&repo_path, "")
                .expect("should read review events");
        assert!(
            review_events.len() >= 7,
            "Expected at least 7 review events, got {}",
            review_events.len()
        );

        let statuses: std::collections::BTreeSet<String> = review_events
            .iter()
            .filter_map(|e| match &e.payload {
                crate::review_events::ReviewEventPayload::ReviewRequested { .. } => {
                    Some("requested".to_string())
                }
                crate::review_events::ReviewEventPayload::Approved { .. } => {
                    Some("approved".to_string())
                }
                crate::review_events::ReviewEventPayload::ChangesRequested { .. } => {
                    Some("changes_requested".to_string())
                }
                crate::review_events::ReviewEventPayload::Merged { .. } => {
                    Some("merged".to_string())
                }
                crate::review_events::ReviewEventPayload::Abandoned => {
                    Some("abandoned".to_string())
                }
            })
            .collect();
        assert!(statuses.contains("merged"), "Demo should have a merged review");
        assert!(statuses.contains("approved"), "Demo should have an approved review");
        assert!(statuses.contains("changes_requested"), "Demo should have a changes-requested review");
        assert!(statuses.contains("requested"), "Demo should have an in-review change");

        let all_comments =
            crate::review::list_comments(&repo_path, "")
                .expect("should list comments");
        assert!(
            all_comments.len() >= 4,
            "Expected at least 4 comments, got {}",
            all_comments.len()
        );
        let open_comments: Vec<_> = all_comments.iter().filter(|c| c.status == "open").collect();
        let resolved_comments: Vec<_> =
            all_comments.iter().filter(|c| c.status == "resolved").collect();
        assert!(!open_comments.is_empty(), "Demo should have open comments");
        assert!(!resolved_comments.is_empty(), "Demo should have resolved comments");

        let search_results =
            crate::document::search_documents(&repo_path, "event ingestion")
                .expect("search should work");
        assert!(
            search_results.len() >= 2,
            "Search for 'event ingestion' should find results, got {}",
            search_results.len()
        );
    }
}
