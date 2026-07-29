mod demo;
mod document;
mod error;
mod identity;
mod path;
mod persistence;
mod process;
mod review;
mod review_events;
mod storage;
mod sync;
mod types;
mod vcs;
mod workspace;
mod workspace_actor;

use std::path::PathBuf;
use tauri::Manager;

use types::{
    ChangeInfo, ChangeReviewData, CommentData, DiffResult, FileNode, NotificationData,
    RecoveryBufferData, ReviewerData, SaveDocumentResult, SearchResult, WorkspaceDetail,
    WorkspaceSummary,
};

fn get_app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))
}

/// Unlock secret for the Stronghold vault, stored in app data (not Keychain).
/// Avoids macOS Keychain permission prompts on every launch.
#[tauri::command]
fn get_or_create_vault_password(app: tauri::AppHandle) -> Result<String, String> {
    let dir = get_app_data_dir(&app)?;
    let password_path = dir.join("vault-password");

    if password_path.exists() {
        return std::fs::read_to_string(&password_path)
            .map_err(|error| format!("Failed to read vault password: {error}"));
    }

    let legacy_path = dir.join("versiondocs-secure.json");
    if legacy_path.exists() {
        let legacy_content = std::fs::read_to_string(&legacy_path)
            .map_err(|error| format!("Failed to read legacy vault settings: {error}"))?;
        let legacy: serde_json::Value = serde_json::from_str(&legacy_content)
            .map_err(|error| format!("Invalid legacy vault settings: {error}"))?;
        if let Some(password) = legacy
            .get("vault-password")
            .and_then(|value| value.as_str())
        {
            std::fs::write(&password_path, password)
                .map_err(|error| format!("Failed to save vault password: {error}"))?;
            let _ = std::fs::remove_file(&legacy_path);
            return Ok(password.to_string());
        }
    }

    let password = format!(
        "{}{}{}{}",
        uuid::Uuid::new_v4(),
        uuid::Uuid::new_v4(),
        uuid::Uuid::new_v4(),
        uuid::Uuid::new_v4()
    );
    std::fs::write(&password_path, &password)
        .map_err(|error| format!("Failed to save vault password: {error}"))?;
    Ok(password)
}

// ---------------------------------------------------------------------------
// Workspace commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn workspace_list(app: tauri::AppHandle) -> Result<Vec<WorkspaceSummary>, String> {
    let dir = get_app_data_dir(&app)?;
    workspace::list_workspaces(&dir)
}

#[tauri::command]
fn workspace_create(
    app: tauri::AppHandle,
    name: String,
    description: String,
) -> Result<WorkspaceSummary, String> {
    let dir = get_app_data_dir(&app)?;
    workspace::create_workspace(&dir, name, description)
}

#[tauri::command]
fn workspace_create_demo(app: tauri::AppHandle) -> Result<WorkspaceSummary, String> {
    let dir = get_app_data_dir(&app)?;
    workspace::create_demo_workspace(&dir)
}

#[tauri::command]
fn workspace_import(
    app: tauri::AppHandle,
    repo_path: String,
    name: String,
    description: String,
) -> Result<WorkspaceSummary, String> {
    let dir = get_app_data_dir(&app)?;
    workspace::import_workspace(&dir, repo_path, name, description)
}

/// Open the native system folder picker and return the selected repository path.
/// Uses the non-blocking dialog API so Cancel cannot deadlock the UI thread.
#[tauri::command]
async fn workspace_pick_repo_path(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use std::sync::mpsc::sync_channel;
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = sync_channel(1);
    app.dialog()
        .file()
        .set_title("Select Git Repository")
        .pick_folder(move |folder| {
            let _ = tx.send(folder);
        });

    let folder = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|error| format!("Folder picker task failed: {error}"))?
        .map_err(|error| format!("Folder picker closed unexpectedly: {error}"))?;

    match folder {
        Some(path) => {
            let resolved = path
                .into_path()
                .map_err(|error| format!("Failed to resolve selected folder: {error}"))?;
            Ok(Some(resolved.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn workspace_get(app: tauri::AppHandle, id: String) -> Result<WorkspaceDetail, String> {
    let dir = get_app_data_dir(&app)?;
    workspace::get_workspace(&dir, &id)
}

#[tauri::command]
fn workspace_members_set(
    workspace_id: String,
    members: Vec<types::Member>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    workspace::set_members(&PathBuf::from(ws.repo_path), members)
}

#[tauri::command]
fn workspace_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let _operation = workspace_actor::lock(&id)?;
    let dir = get_app_data_dir(&app)?;
    workspace::delete_workspace(&dir, &id)
}

// ---------------------------------------------------------------------------
// Document commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn document_tree(workspace_id: String, app: tauri::AppHandle) -> Result<Vec<FileNode>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::get_file_tree(&repo_path)
}

#[tauri::command]
fn document_read(
    workspace_id: String,
    file_path: String,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::read_file(&repo_path, &file_path)
}

#[tauri::command]
fn document_write(
    workspace_id: String,
    file_path: String,
    content: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::write_file(&repo_path, &file_path, &content)?;
    if let Err(e) = vcs::jj_describe(&repo_path, None, &format!("Edit {}", file_path)) {
        eprintln!("jj describe failed for write (best-effort): {}", e);
    }
    Ok(())
}

#[tauri::command]
fn document_save(
    workspace_id: String,
    file_path: String,
    content: String,
    generation: u64,
    expected_disk_hash: Option<String>,
    app: tauri::AppHandle,
) -> Result<SaveDocumentResult, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let storage = storage::Storage::open(&dir)?;

    storage.put_recovery_buffer(
        &workspace_id,
        &file_path,
        generation,
        &content,
        expected_disk_hash.as_deref(),
    )?;

    let content_hash = document::save_file(
        &repo_path,
        &file_path,
        &content,
        expected_disk_hash.as_deref(),
    )?;
    if let Err(error) = vcs::jj_describe(&repo_path, None, &format!("Edit {}", file_path)) {
        eprintln!("jj describe failed for save (best-effort): {}", error);
    }
    storage.clear_recovery_buffer(&workspace_id, &file_path)?;

    Ok(SaveDocumentResult {
        generation,
        content_hash,
    })
}

#[tauri::command]
fn document_recovery_get(
    workspace_id: String,
    file_path: String,
    app: tauri::AppHandle,
) -> Result<Option<RecoveryBufferData>, String> {
    path::WorkspacePath::parse(&file_path)?;
    let dir = get_app_data_dir(&app)?;
    workspace::get_workspace(&dir, &workspace_id)?;
    Ok(storage::Storage::open(&dir)?
        .get_recovery_buffer(&workspace_id, &file_path)?
        .map(|buffer| RecoveryBufferData {
            generation: buffer.generation,
            content: buffer.content,
            disk_hash: buffer.disk_hash,
            updated_at: buffer.updated_at,
        }))
}

#[tauri::command]
fn document_recovery_discard(
    workspace_id: String,
    file_path: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    path::WorkspacePath::parse(&file_path)?;
    let dir = get_app_data_dir(&app)?;
    workspace::get_workspace(&dir, &workspace_id)?;
    storage::Storage::open(&dir)?.clear_recovery_buffer(&workspace_id, &file_path)
}

#[tauri::command]
fn document_create(
    workspace_id: String,
    file_path: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::create_file(&repo_path, &file_path)?;
    if let Err(e) = vcs::jj_describe(&repo_path, None, &format!("Create {}", file_path)) {
        eprintln!("jj describe failed for create (best-effort): {}", e);
    }
    Ok(())
}

#[tauri::command]
fn document_delete(
    workspace_id: String,
    file_path: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::delete_file(&repo_path, &file_path)?;
    if let Err(e) = vcs::jj_describe(&repo_path, None, &format!("Delete {}", file_path)) {
        eprintln!("jj describe failed for delete (best-effort): {}", e);
    }
    Ok(())
}

#[tauri::command]
fn document_rename(
    workspace_id: String,
    old_path: String,
    new_path: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::rename_file(&repo_path, &old_path, &new_path)?;
    if let Err(e) = vcs::jj_describe(
        &repo_path,
        None,
        &format!("Rename {} -> {}", old_path, new_path),
    ) {
        eprintln!("jj describe failed for rename (best-effort): {}", e);
    }
    Ok(())
}

#[tauri::command]
fn document_render(content: String) -> Result<String, String> {
    Ok(document::render_markdown(&content))
}

#[tauri::command]
fn document_search(
    workspace_id: String,
    query: String,
    app: tauri::AppHandle,
) -> Result<Vec<SearchResult>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::search_documents(&repo_path, &query)
}

// ---------------------------------------------------------------------------
// Change / VCS commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn change_list(workspace_id: String, app: tauri::AppHandle) -> Result<Vec<ChangeInfo>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let bookmark = ws.default_bookmark.unwrap_or_else(|| "main".to_string());
    let output = vcs::jj_log(&repo_path, &bookmark)?;
    Ok(vcs::parse_change_infos(&output))
}

#[tauri::command]
fn change_current(workspace_id: String, app: tauri::AppHandle) -> Result<String, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_current_change(&repo_path)
}

#[tauri::command]
fn change_describe(
    workspace_id: String,
    change_id: Option<String>,
    message: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_describe(&repo_path, change_id.as_deref(), &message)
}

#[tauri::command]
fn change_new(workspace_id: String, app: tauri::AppHandle) -> Result<String, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_new(&repo_path)
}

#[tauri::command]
fn change_diff(
    workspace_id: String,
    from: String,
    to: String,
    app: tauri::AppHandle,
) -> Result<DiffResult, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let diff = vcs::jj_diff(&repo_path, &from, &to)?;
    Ok(DiffResult {
        change_id: to,
        diff,
    })
}

#[tauri::command]
fn change_merge(
    workspace_id: String,
    bookmark: String,
    change_id: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let events = review_events::read_events_for_change(&repo_path, &change_id)?;
    if !events.is_empty() {
        let state = review_events::reduce_events(&events)?;
        if state.status != review_events::ReviewStatus::Approved {
            return Err("Change does not have current approvals".to_string());
        }
        let current_commit = vcs::jj_revision_commit_id(&repo_path, &change_id)?;
        if state.commit_id.as_deref() != Some(current_commit.as_str())
            || state.tree_hash.as_deref() != Some(current_commit.as_str())
        {
            return Err("Approved content is stale; request review again".to_string());
        }
    }
    vcs::jj_bookmark_set(&repo_path, &bookmark, &change_id)
}

#[tauri::command]
fn change_abandon(
    workspace_id: String,
    change_id: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_abandon(&repo_path, &change_id)
}

#[tauri::command]
fn history_list(workspace_id: String, app: tauri::AppHandle) -> Result<Vec<ChangeInfo>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let output = vcs::jj_all_log(&repo_path)?;
    Ok(vcs::parse_change_infos(&output))
}

#[tauri::command]
fn document_restore(
    workspace_id: String,
    change_id: String,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_restore(&repo_path, &change_id)
}

// ---------------------------------------------------------------------------
// Review commands
// ---------------------------------------------------------------------------

fn review_state_to_data(state: &review_events::ReviewState) -> ChangeReviewData {
    let reviewers = state
        .reviewers
        .iter()
        .map(|email| ReviewerData {
            email: email.clone(),
            status: if state.approved_by.contains(email) {
                "approved".to_string()
            } else if state.changes_requested_by.contains(email) {
                "changes_requested".to_string()
            } else {
                "pending".to_string()
            },
        })
        .collect();
    let status = match state.status {
        review_events::ReviewStatus::InReview => "in_review",
        review_events::ReviewStatus::ChangesRequested => "changes_requested",
        review_events::ReviewStatus::Approved => "approved",
        review_events::ReviewStatus::Merged => "merged",
        review_events::ReviewStatus::Abandoned => "abandoned",
    };

    ChangeReviewData {
        jj_change_id: state.change_id.clone(),
        title: state.title.clone(),
        description: state.description.clone(),
        author_email: state.author_email.clone(),
        status: status.to_string(),
        bookmark: None,
        reviewers,
        created_at: state.created_at.clone(),
        updated_at: state.updated_at.clone(),
        merged_at: (state.status == review_events::ReviewStatus::Merged)
            .then(|| state.updated_at.clone()),
    }
}

fn review_actor(identity: identity::VerifiedIdentity) -> review_events::ReviewActor {
    review_events::ReviewActor {
        user_id: identity.user_id,
        email: identity.email,
        verified: true,
    }
}

fn to_comment_data(c: &review::Comment) -> CommentData {
    CommentData {
        id: c.id.clone(),
        jj_change_id: c.jj_change_id.clone(),
        file_path: c.file_path.clone(),
        heading_path: c.heading_path.clone(),
        block_index: c.block_index,
        content_hash: c.content_hash.clone(),
        body: c.body.clone(),
        author_email: c.author_email.clone(),
        status: c.status.clone(),
        created_at: c.created_at.clone(),
        updated_at: c.updated_at.clone(),
    }
}

#[tauri::command]
fn review_request(
    workspace_id: String,
    change_id: String,
    title: String,
    description: String,
    auth_token: String,
    reviewer_emails: Vec<String>,
    app: tauri::AppHandle,
) -> Result<ChangeReviewData, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);

    let actor = review_actor(identity::verify_bearer(&auth_token)?);
    let mut existing_events = review_events::read_events_for_change(&repo_path, &change_id)?;
    let review_id = if existing_events.is_empty() {
        uuid::Uuid::new_v4().to_string()
    } else {
        review_events::reduce_events(&existing_events)?.review_id
    };
    let now = chrono::Utc::now().to_rfc3339();
    let commit_id = vcs::jj_revision_commit_id(&repo_path, &change_id)?;
    let base_bookmark = ws.default_bookmark.unwrap_or_else(|| "main".to_string());
    let base_commit_id = vcs::jj_revision_commit_id(&repo_path, &base_bookmark)
        .or_else(|_| vcs::jj_revision_commit_id(&repo_path, "root()"))?;
    let event = review_events::ReviewEvent {
        schema_version: review_events::REVIEW_SCHEMA_VERSION,
        event_id: uuid::Uuid::new_v4().to_string(),
        review_id,
        change_id: change_id.clone(),
        actor,
        occurred_at: now,
        payload: review_events::ReviewEventPayload::ReviewRequested {
            commit_id: commit_id.clone(),
            tree_hash: commit_id,
            base_commit_id,
            title,
            description,
            reviewers: reviewer_emails,
        },
    };

    review_events::append_event(&repo_path, &event)?;
    existing_events.push(event);
    Ok(review_state_to_data(&review_events::reduce_events(
        &existing_events,
    )?))
}

#[tauri::command]
fn review_get(
    workspace_id: String,
    change_id: String,
    app: tauri::AppHandle,
) -> Result<Option<ChangeReviewData>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let events = review_events::read_events_for_change(&repo_path, &change_id)?;
    if events.is_empty() {
        return Ok(None);
    }
    let state = review_events::reduce_events(&events)?;
    let mut data = review_state_to_data(&state);
    if state.status == review_events::ReviewStatus::Approved {
        let current_commit = vcs::jj_revision_commit_id(&repo_path, &change_id)?;
        if state.commit_id.as_deref() != Some(current_commit.as_str()) {
            data.status = "changes_requested".to_string();
            for reviewer in &mut data.reviewers {
                reviewer.status = "pending".to_string();
            }
        }
    }
    Ok(Some(data))
}

#[tauri::command]
fn review_approve(
    workspace_id: String,
    change_id: String,
    auth_token: String,
    app: tauri::AppHandle,
) -> Result<ChangeReviewData, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let actor = review_actor(identity::verify_bearer(&auth_token)?);
    let mut events = review_events::read_events_for_change(&repo_path, &change_id)?;
    let state = review_events::reduce_events(&events)?;
    let event = review_events::ReviewEvent {
        schema_version: review_events::REVIEW_SCHEMA_VERSION,
        event_id: uuid::Uuid::new_v4().to_string(),
        review_id: state.review_id.clone(),
        change_id,
        actor,
        occurred_at: chrono::Utc::now().to_rfc3339(),
        payload: review_events::ReviewEventPayload::Approved {
            commit_id: state.commit_id.clone().ok_or("Review has no commit")?,
            tree_hash: state.tree_hash.clone().ok_or("Review has no tree")?,
        },
    };
    review_events::append_event(&repo_path, &event)?;
    events.push(event);
    Ok(review_state_to_data(&review_events::reduce_events(
        &events,
    )?))
}

#[tauri::command]
fn review_request_changes(
    workspace_id: String,
    change_id: String,
    auth_token: String,
    app: tauri::AppHandle,
) -> Result<ChangeReviewData, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let actor = review_actor(identity::verify_bearer(&auth_token)?);
    let mut events = review_events::read_events_for_change(&repo_path, &change_id)?;
    let state = review_events::reduce_events(&events)?;
    let event = review_events::ReviewEvent {
        schema_version: review_events::REVIEW_SCHEMA_VERSION,
        event_id: uuid::Uuid::new_v4().to_string(),
        review_id: state.review_id.clone(),
        change_id,
        actor,
        occurred_at: chrono::Utc::now().to_rfc3339(),
        payload: review_events::ReviewEventPayload::ChangesRequested {
            commit_id: state.commit_id.clone().ok_or("Review has no commit")?,
            tree_hash: state.tree_hash.clone().ok_or("Review has no tree")?,
        },
    };
    review_events::append_event(&repo_path, &event)?;
    events.push(event);
    Ok(review_state_to_data(&review_events::reduce_events(
        &events,
    )?))
}

#[tauri::command]
fn comment_list(
    workspace_id: String,
    change_id: String,
    app: tauri::AppHandle,
) -> Result<Vec<CommentData>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let comments = review::list_comments(&repo_path, &change_id)?;
    Ok(comments.iter().map(to_comment_data).collect())
}

#[tauri::command]
fn comment_create(
    workspace_id: String,
    change_id: String,
    file_path: String,
    heading_path: Vec<String>,
    block_index: usize,
    block_content: String,
    body: String,
    auth_token: String,
    app: tauri::AppHandle,
) -> Result<CommentData, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);

    let verified_identity = identity::verify_bearer(&auth_token)?;
    let now = chrono::Utc::now().to_rfc3339();
    let comment = review::Comment {
        id: uuid::Uuid::new_v4().to_string(),
        jj_change_id: change_id,
        file_path,
        heading_path,
        block_index,
        content_hash: review::hash_content(&block_content),
        body,
        author_email: verified_identity.email,
        status: "open".to_string(),
        created_at: now.clone(),
        updated_at: now,
    };

    review::create_comment(&repo_path, &comment)?;
    Ok(to_comment_data(&comment))
}

#[tauri::command]
fn comment_resolve(
    workspace_id: String,
    comment_id: String,
    auth_token: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    identity::verify_bearer(&auth_token)?;
    review::resolve_comment(&repo_path, &comment_id)
}

#[tauri::command]
fn comment_delete(
    workspace_id: String,
    comment_id: String,
    auth_token: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let actor = identity::verify_bearer(&auth_token)?;
    let comment = review::find_comment(&repo_path, &comment_id)?;
    if comment.author_email.to_lowercase() != actor.email {
        return Err("Only the comment author can delete this comment".to_string());
    }
    review::delete_comment(&repo_path, &comment_id)
}

#[tauri::command]
fn git_connect(
    workspace_id: String,
    remote_url: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    sync::validate_remote_url(&remote_url)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);

    let existing = std::process::Command::new("git")
        .args([
            "-C",
            &repo_path.to_string_lossy(),
            "remote",
            "get-url",
            "origin",
        ])
        .output()
        .ok()
        .and_then(|o| if o.status.success() { Some(()) } else { None });

    let args: &[&str] = if existing.is_some() {
        &["remote", "set-url", "origin", &remote_url]
    } else {
        &["remote", "add", "origin", &remote_url]
    };

    let output = std::process::Command::new("git")
        .args(args)
        .current_dir(&repo_path)
        .output()
        .map_err(|e| format!("Failed to run git: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("git error: {}", stderr.trim()));
    }

    let versiondocs_path = repo_path.join(".versiondocs").join("workspace.json");
    if versiondocs_path.exists() {
        let content = std::fs::read_to_string(&versiondocs_path).unwrap_or_default();
        if let Ok(mut val) = serde_json::from_str::<serde_json::Value>(&content) {
            val["gitRemoteUrl"] = serde_json::Value::String(remote_url);
            let updated = serde_json::to_string_pretty(&val)
                .map_err(|error| format!("Failed to serialize workspace metadata: {error}"))?;
            persistence::atomic_write(&versiondocs_path, &updated, None)?;
        }
    }

    Ok(())
}

#[tauri::command]
fn git_push(workspace_id: String, app: tauri::AppHandle) -> Result<(), String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_git_push(&repo_path)
}

#[tauri::command]
fn git_fetch(workspace_id: String, app: tauri::AppHandle) -> Result<types::SyncStatus, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    vcs::jj_git_fetch(&repo_path)?;
    let _ = vcs::jj_git_import(&repo_path);
    let bookmark = ws
        .default_bookmark
        .clone()
        .unwrap_or_else(|| vcs::jj_default_bookmark(&repo_path));
    Ok(vcs::jj_sync_status(
        &repo_path,
        &bookmark,
        ws.git_remote_url.is_some(),
    ))
}

#[tauri::command]
fn git_sync_status(workspace_id: String, app: tauri::AppHandle) -> Result<types::SyncStatus, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let bookmark = ws
        .default_bookmark
        .clone()
        .unwrap_or_else(|| vcs::jj_default_bookmark(&repo_path));
    Ok(vcs::jj_sync_status(
        &repo_path,
        &bookmark,
        ws.git_remote_url.is_some(),
    ))
}

#[tauri::command]
fn document_write_asset(
    workspace_id: String,
    file_name: String,
    bytes: Vec<u8>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::write_asset(&repo_path, &file_name, &bytes)
}

#[tauri::command]
fn document_meta_list(
    workspace_id: String,
    app: tauri::AppHandle,
) -> Result<Vec<types::DocumentMeta>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::list_document_meta(&repo_path)
}

#[tauri::command]
fn document_meta_set(
    workspace_id: String,
    file_path: String,
    owner_email: Option<String>,
    last_reviewed_at: Option<String>,
    app: tauri::AppHandle,
) -> Result<types::DocumentMeta, String> {
    let _operation = workspace_actor::lock(&workspace_id)?;
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    document::set_document_meta(&repo_path, &file_path, owner_email, last_reviewed_at)
}

#[tauri::command]
fn notification_list(
    workspace_id: String,
    app: tauri::AppHandle,
) -> Result<Vec<NotificationData>, String> {
    let dir = get_app_data_dir(&app)?;
    let ws = workspace::get_workspace(&dir, &workspace_id)?;
    let repo_path = PathBuf::from(&ws.repo_path);
    let storage = storage::Storage::open(&dir)?;
    let mut notifications = Vec::new();
    for event in review_events::read_events(&repo_path, "")? {
        let (kind, message) = match &event.payload {
            review_events::ReviewEventPayload::ReviewRequested { title, .. } => {
                ("review_requested", format!("Review requested: {title}"))
            }
            review_events::ReviewEventPayload::Approved { .. } => (
                "approved",
                format!("{} approved a review", event.actor.email),
            ),
            review_events::ReviewEventPayload::ChangesRequested { .. } => (
                "changes_requested",
                format!("{} requested changes", event.actor.email),
            ),
            review_events::ReviewEventPayload::Merged { .. } => {
                ("merged", "A reviewed change was merged".to_string())
            }
            review_events::ReviewEventPayload::Abandoned => {
                ("abandoned", "A review was abandoned".to_string())
            }
        };
        notifications.push(NotificationData {
            id: event.event_id.clone(),
            kind: kind.to_string(),
            message,
            created_at: event.occurred_at,
            read: storage.notification_is_read(&workspace_id, &event.event_id)?,
        });
    }
    notifications.sort_by(|left, right| right.created_at.cmp(&left.created_at));
    Ok(notifications)
}

#[tauri::command]
fn notification_mark_read(
    workspace_id: String,
    event_id: String,
    app: tauri::AppHandle,
) -> Result<(), String> {
    uuid::Uuid::parse_str(&event_id).map_err(|_| "Invalid notification ID".to_string())?;
    let dir = get_app_data_dir(&app)?;
    workspace::get_workspace(&dir, &workspace_id)?;
    storage::Storage::open(&dir)?.mark_notification_read(&workspace_id, &event_id)
}

// ---------------------------------------------------------------------------
// App entry
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Per-install random salt (written on first run), not a hardcoded
            // application-wide salt. Existing vaults encrypted with the old
            // SHA-256 keying will need to be recreated / re-authenticated.
            let salt_path = app
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("Failed to resolve app local data dir: {e}"))?
                .join("stronghold-salt.bin");
            app.handle()
                .plugin(tauri_plugin_stronghold::Builder::with_argon2(&salt_path).build())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            workspace_list,
            get_or_create_vault_password,
            workspace_create,
            workspace_create_demo,
            workspace_import,
            workspace_pick_repo_path,
            workspace_get,
            workspace_members_set,
            workspace_delete,
            document_tree,
            document_read,
            document_write,
            document_save,
            document_recovery_get,
            document_recovery_discard,
            document_create,
            document_delete,
            document_rename,
            document_render,
            document_search,
            change_list,
            change_current,
            change_describe,
            change_new,
            change_diff,
            change_merge,
            change_abandon,
            history_list,
            document_restore,
            review_request,
            review_get,
            review_approve,
            review_request_changes,
            comment_list,
            comment_create,
            comment_resolve,
            comment_delete,
            git_connect,
            git_push,
            git_fetch,
            git_sync_status,
            document_write_asset,
            document_meta_list,
            document_meta_set,
            notification_list,
            notification_mark_read,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
