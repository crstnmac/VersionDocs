use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use crate::persistence;

pub const REVIEW_SCHEMA_VERSION: u16 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewActor {
    pub user_id: String,
    pub email: String,
    pub verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ReviewEventPayload {
    ReviewRequested {
        commit_id: String,
        tree_hash: String,
        base_commit_id: String,
        title: String,
        description: String,
        reviewers: Vec<String>,
    },
    Approved {
        commit_id: String,
        tree_hash: String,
    },
    ChangesRequested {
        commit_id: String,
        tree_hash: String,
    },
    Abandoned,
    Merged {
        commit_id: String,
        tree_hash: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewEvent {
    pub schema_version: u16,
    pub event_id: String,
    pub review_id: String,
    pub change_id: String,
    pub actor: ReviewActor,
    pub occurred_at: String,
    pub payload: ReviewEventPayload,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReviewStatus {
    InReview,
    ChangesRequested,
    Approved,
    Merged,
    Abandoned,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewState {
    pub review_id: String,
    pub change_id: String,
    pub commit_id: Option<String>,
    pub tree_hash: Option<String>,
    pub base_commit_id: Option<String>,
    pub title: String,
    pub description: String,
    pub author_email: String,
    pub created_at: String,
    pub updated_at: String,
    pub reviewers: BTreeSet<String>,
    pub approved_by: BTreeSet<String>,
    pub changes_requested_by: BTreeSet<String>,
    pub status: ReviewStatus,
}

pub fn reduce_events(events: &[ReviewEvent]) -> Result<ReviewState, String> {
    if events.is_empty() {
        return Err("Review has no events".to_string());
    }

    let mut ordered = events.to_vec();
    ordered.sort_by(|left, right| {
        left.occurred_at
            .cmp(&right.occurred_at)
            .then_with(|| left.event_id.cmp(&right.event_id))
    });

    let first = &ordered[0];
    let mut state = ReviewState {
        review_id: first.review_id.clone(),
        change_id: first.change_id.clone(),
        commit_id: None,
        tree_hash: None,
        base_commit_id: None,
        title: String::new(),
        description: String::new(),
        author_email: first.actor.email.clone(),
        created_at: first.occurred_at.clone(),
        updated_at: first.occurred_at.clone(),
        reviewers: BTreeSet::new(),
        approved_by: BTreeSet::new(),
        changes_requested_by: BTreeSet::new(),
        status: ReviewStatus::InReview,
    };

    for event in ordered {
        if event.schema_version != REVIEW_SCHEMA_VERSION {
            return Err(format!(
                "Unsupported review event schema {}",
                event.schema_version
            ));
        }
        if event.review_id != state.review_id || event.change_id != state.change_id {
            return Err("Review event identity does not match stream".to_string());
        }
        state.updated_at = event.occurred_at.clone();

        match event.payload {
            ReviewEventPayload::ReviewRequested {
                commit_id,
                tree_hash,
                base_commit_id,
                title,
                description,
                reviewers,
            } => {
                state.commit_id = Some(commit_id);
                state.tree_hash = Some(tree_hash);
                state.base_commit_id = Some(base_commit_id);
                state.title = title;
                state.description = description;
                state.reviewers = reviewers.into_iter().collect();
                state.approved_by.clear();
                state.changes_requested_by.clear();
                state.status = ReviewStatus::InReview;
            }
            ReviewEventPayload::Approved {
                commit_id,
                tree_hash,
            } => {
                validate_decision(&state, &event.actor, &commit_id, &tree_hash)?;
                state.changes_requested_by.remove(&event.actor.email);
                state.approved_by.insert(event.actor.email);
                state.status = if !state.reviewers.is_empty()
                    && state
                        .reviewers
                        .iter()
                        .all(|email| state.approved_by.contains(email))
                {
                    ReviewStatus::Approved
                } else {
                    ReviewStatus::InReview
                };
            }
            ReviewEventPayload::ChangesRequested {
                commit_id,
                tree_hash,
            } => {
                validate_decision(&state, &event.actor, &commit_id, &tree_hash)?;
                state.approved_by.remove(&event.actor.email);
                state.changes_requested_by.insert(event.actor.email);
                state.status = ReviewStatus::ChangesRequested;
            }
            ReviewEventPayload::Merged {
                commit_id,
                tree_hash,
            } => {
                if state.status != ReviewStatus::Approved {
                    return Err("Review cannot merge without current approvals".to_string());
                }
                if state.commit_id.as_deref() != Some(&commit_id)
                    || state.tree_hash.as_deref() != Some(&tree_hash)
                {
                    return Err("Merge content does not match approved content".to_string());
                }
                state.status = ReviewStatus::Merged;
            }
            ReviewEventPayload::Abandoned => state.status = ReviewStatus::Abandoned,
        }
    }

    Ok(state)
}

fn validate_decision(
    state: &ReviewState,
    actor: &ReviewActor,
    commit_id: &str,
    tree_hash: &str,
) -> Result<(), String> {
    if !actor.verified {
        return Err("Review decision requires verified identity".to_string());
    }
    if !state.reviewers.contains(&actor.email) {
        return Err("Actor is not assigned to this review".to_string());
    }
    if state.commit_id.as_deref() != Some(commit_id)
        || state.tree_hash.as_deref() != Some(tree_hash)
    {
        return Err("Review decision content is stale".to_string());
    }
    Ok(())
}

fn events_dir(repo_path: &Path) -> PathBuf {
    repo_path
        .join(".versiondocs")
        .join("reviews")
        .join("events")
}

pub fn append_event(repo_path: &Path, event: &ReviewEvent) -> Result<(), String> {
    uuid::Uuid::parse_str(&event.event_id)
        .map_err(|_| "Review event ID must be a UUID".to_string())?;
    if event.schema_version != REVIEW_SCHEMA_VERSION {
        return Err("Cannot write unsupported review event schema".to_string());
    }

    let directory = events_dir(repo_path);
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Failed to create review event directory: {error}"))?;
    let path = directory.join(format!("{}.json", event.event_id));
    if path.exists() {
        return Err("Review event already exists".to_string());
    }
    let json = serde_json::to_string_pretty(event)
        .map_err(|error| format!("Failed to serialize review event: {error}"))?;
    persistence::atomic_write(&path, &json, None).map(|_| ())
}

pub fn read_events(repo_path: &Path, review_id: &str) -> Result<Vec<ReviewEvent>, String> {
    let directory = events_dir(repo_path);
    if !directory.exists() {
        return Ok(Vec::new());
    }

    let mut events = Vec::new();
    for entry in fs::read_dir(directory)
        .map_err(|error| format!("Failed to read review event directory: {error}"))?
    {
        let entry = entry.map_err(|error| format!("Failed to read review event: {error}"))?;
        let path = entry.path();
        if path.extension().and_then(|extension| extension.to_str()) != Some("json") {
            continue;
        }
        let content = fs::read_to_string(&path)
            .map_err(|error| format!("Failed to read review event file: {error}"))?;
        let event: ReviewEvent = serde_json::from_str(&content)
            .map_err(|error| format!("Invalid review event JSON: {error}"))?;
        let file_id = path
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("");
        if file_id != event.event_id {
            return Err("Review event filename does not match event ID".to_string());
        }
        if review_id.is_empty() || event.review_id == review_id {
            events.push(event);
        }
    }
    Ok(events)
}

pub fn read_events_for_change(
    repo_path: &Path,
    change_id: &str,
) -> Result<Vec<ReviewEvent>, String> {
    Ok(read_events(repo_path, "")?
        .into_iter()
        .filter(|event| event.change_id == change_id)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::{
        append_event, read_events, reduce_events, ReviewActor, ReviewEvent, ReviewEventPayload,
        ReviewStatus, REVIEW_SCHEMA_VERSION,
    };

    fn event(id: &str, payload: ReviewEventPayload) -> ReviewEvent {
        ReviewEvent {
            schema_version: REVIEW_SCHEMA_VERSION,
            event_id: id.to_string(),
            review_id: "review-1".to_string(),
            change_id: "change-1".to_string(),
            actor: ReviewActor {
                user_id: "user-1".to_string(),
                email: "reviewer@example.com".to_string(),
                verified: true,
            },
            occurred_at: format!("2026-06-28T00:00:0{}Z", id),
            payload,
        }
    }

    #[test]
    fn resubmission_invalidates_approval_for_previous_content() {
        let state = reduce_events(&[
            event(
                "1",
                ReviewEventPayload::ReviewRequested {
                    commit_id: "commit-a".to_string(),
                    tree_hash: "tree-a".to_string(),
                    base_commit_id: "base".to_string(),
                    title: "RFC".to_string(),
                    description: String::new(),
                    reviewers: vec!["reviewer@example.com".to_string()],
                },
            ),
            event(
                "2",
                ReviewEventPayload::Approved {
                    commit_id: "commit-a".to_string(),
                    tree_hash: "tree-a".to_string(),
                },
            ),
            event(
                "3",
                ReviewEventPayload::ReviewRequested {
                    commit_id: "commit-b".to_string(),
                    tree_hash: "tree-b".to_string(),
                    base_commit_id: "base".to_string(),
                    title: "RFC".to_string(),
                    description: "Updated".to_string(),
                    reviewers: vec!["reviewer@example.com".to_string()],
                },
            ),
        ])
        .unwrap();

        assert_eq!(state.status, ReviewStatus::InReview);
        assert!(state.approved_by.is_empty());
        assert_eq!(state.commit_id.as_deref(), Some("commit-b"));
    }

    #[test]
    fn reduction_is_deterministic_for_shuffled_input() {
        let requested = event(
            "1",
            ReviewEventPayload::ReviewRequested {
                commit_id: "commit-a".to_string(),
                tree_hash: "tree-a".to_string(),
                base_commit_id: "base".to_string(),
                title: "RFC".to_string(),
                description: String::new(),
                reviewers: vec!["reviewer@example.com".to_string()],
            },
        );
        let approved = event(
            "2",
            ReviewEventPayload::Approved {
                commit_id: "commit-a".to_string(),
                tree_hash: "tree-a".to_string(),
            },
        );

        assert_eq!(
            reduce_events(&[approved.clone(), requested.clone()]).unwrap(),
            reduce_events(&[requested, approved]).unwrap()
        );
    }

    #[test]
    fn event_files_round_trip_without_mutating_existing_events() {
        let repo = tempfile::tempdir().unwrap();
        let mut requested = event(
            "1",
            ReviewEventPayload::ReviewRequested {
                commit_id: "commit-a".to_string(),
                tree_hash: "tree-a".to_string(),
                base_commit_id: "base".to_string(),
                title: "RFC".to_string(),
                description: String::new(),
                reviewers: vec!["reviewer@example.com".to_string()],
            },
        );
        requested.event_id = uuid::Uuid::new_v4().to_string();

        append_event(repo.path(), &requested).unwrap();
        assert_eq!(
            read_events(repo.path(), "review-1").unwrap(),
            vec![requested]
        );
    }
}
