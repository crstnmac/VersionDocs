use std::fs;
use std::path::PathBuf;

use crate::demo;
use crate::storage::Storage;
use crate::types::WorkspaceSummary;
use crate::vcs;

pub fn get_workspaces_dir(app_data_dir: &PathBuf) -> PathBuf {
    app_data_dir.join("workspaces")
}

pub fn list_workspaces(app_data_dir: &PathBuf) -> Result<Vec<WorkspaceSummary>, String> {
    Storage::open(app_data_dir)?.list_workspaces()
}

pub fn create_workspace(
    app_data_dir: &PathBuf,
    name: String,
    description: String,
) -> Result<WorkspaceSummary, String> {
    if !vcs::jj_is_available() {
        return Err(
            "jj (Jujutsu) is not installed. Install it from https://jj-vcs.github.io/jj/latest/install-and-setup/".to_string(),
        );
    }

    let id = uuid::Uuid::new_v4().to_string();
    let workspaces_dir = get_workspaces_dir(app_data_dir);
    let repo_path = workspaces_dir.join(&id).join("repo");

    fs::create_dir_all(&repo_path).map_err(|e| format!("Failed to create workspace dir: {}", e))?;

    let result = (|| -> Result<(), String> {
        vcs::jj_git_init(&repo_path).map_err(|e| format!("Failed to init jj repo: {}", e))?;

        let default_folders = [
            "docs",
            "rfcs",
            "adrs",
            "runbooks",
            "incidents",
            "architecture",
        ];
        for folder in &default_folders {
            let folder_path = repo_path.join(folder);
            fs::create_dir_all(&folder_path).ok();
            let gitkeep = folder_path.join(".gitkeep");
            fs::write(&gitkeep, "").ok();
        }

        let versiondocs_dir = repo_path.join(".versiondocs");
        fs::create_dir_all(&versiondocs_dir).map_err(|e| e.to_string())?;

        let workspace_json = serde_json::json!({
            "id": &id,
            "name": &name,
            "description": &description,
            "members": [],
            "gitRemoteUrl": serde_json::Value::Null,
        });
        fs::write(
            versiondocs_dir.join("workspace.json"),
            serde_json::to_string_pretty(&workspace_json).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())
    })();

    if let Err(e) = result {
        let _ = fs::remove_dir_all(workspaces_dir.join(&id));
        return Err(e);
    }

    let now = chrono::Utc::now().to_rfc3339();
    let summary = WorkspaceSummary {
        id: id.clone(),
        name,
        description,
        repo_path: repo_path.to_string_lossy().to_string(),
        created_at: now,
        is_demo: None,
        demoschema_version: None,
    };

    if let Err(error) = Storage::open(app_data_dir)?.insert_workspace(&summary) {
        let _ = fs::remove_dir_all(workspaces_dir.join(&id));
        return Err(error);
    }

    Ok(summary)
}

pub fn import_workspace(
    app_data_dir: &PathBuf,
    repo_path: String,
    name: String,
    description: String,
) -> Result<WorkspaceSummary, String> {
    if !vcs::jj_is_available() {
        return Err("jj (Jujutsu) is required to import a repository".to_string());
    }

    let canonical_repo = PathBuf::from(&repo_path)
        .canonicalize()
        .map_err(|error| format!("Failed to resolve repository path: {error}"))?;

    vcs::validate_repository_for_import(&canonical_repo)?;

    let created_jj = !canonical_repo.join(".jj").exists();
    if created_jj {
        vcs::jj_git_init_colocated(&canonical_repo)
            .map_err(|error| format!("Failed to initialize Jujutsu: {error}"))?;
    }

    // Sync existing Git history into jj via the Rust process/vcs layer.
    if let Err(error) = vcs::jj_git_import(&canonical_repo) {
        if created_jj {
            let _ = fs::remove_dir_all(canonical_repo.join(".jj"));
        }
        return Err(format!("Failed to import Git history into Jujutsu: {error}"));
    }

    let git_remote_url = vcs::git_remote_origin_url(&canonical_repo);
    if let Some(remote) = git_remote_url.as_deref() {
        if let Err(error) = crate::sync::validate_remote_url(remote) {
            if created_jj {
                let _ = fs::remove_dir_all(canonical_repo.join(".jj"));
            }
            return Err(format!("Unsafe origin remote: {error}"));
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let versiondocs_dir = canonical_repo.join(".versiondocs");
    let created_versiondocs = !versiondocs_dir.exists();
    if let Err(error) = fs::create_dir_all(versiondocs_dir.join("reviews").join("events")) {
        if created_jj {
            let _ = fs::remove_dir_all(canonical_repo.join(".jj"));
        }
        return Err(format!("Failed to create VersionDocs metadata: {error}"));
    }

    let workspace_json = serde_json::json!({
        "id": &id,
        "name": &name,
        "description": &description,
        "members": [],
        "gitRemoteUrl": git_remote_url,
    });
    let metadata = match serde_json::to_string_pretty(&workspace_json) {
        Ok(value) => value,
        Err(error) => {
            rollback_import(&canonical_repo, created_jj, created_versiondocs);
            return Err(format!("Failed to serialize workspace metadata: {error}"));
        }
    };
    if let Err(error) =
        crate::persistence::atomic_write(&versiondocs_dir.join("workspace.json"), &metadata, None)
    {
        rollback_import(&canonical_repo, created_jj, created_versiondocs);
        return Err(error);
    }

    let summary = WorkspaceSummary {
        id,
        name,
        description,
        repo_path: canonical_repo.to_string_lossy().to_string(),
        created_at: chrono::Utc::now().to_rfc3339(),
        is_demo: None,
        demoschema_version: None,
    };
    if let Err(error) = Storage::open(app_data_dir)?.insert_workspace(&summary) {
        rollback_import(&canonical_repo, created_jj, created_versiondocs);
        return Err(error);
    }
    Ok(summary)
}

fn rollback_import(repo_path: &PathBuf, created_jj: bool, created_versiondocs: bool) {
    if created_jj {
        let _ = fs::remove_dir_all(repo_path.join(".jj"));
    }
    if created_versiondocs {
        let _ = fs::remove_dir_all(repo_path.join(".versiondocs"));
    }
}

pub fn create_demo_workspace(app_data_dir: &PathBuf) -> Result<WorkspaceSummary, String> {
    demo::create_demo_workspace(app_data_dir)
}

pub fn get_workspace(
    app_data_dir: &PathBuf,
    workspace_id: &str,
) -> Result<crate::types::WorkspaceDetail, String> {
    let workspaces = Storage::open(app_data_dir)?.list_workspaces()?;
    let summary = workspaces
        .iter()
        .find(|w| w.id == workspace_id)
        .ok_or_else(|| "Workspace not found".to_string())?;

    let repo_path = PathBuf::from(&summary.repo_path);
    let versiondocs_path = repo_path.join(".versiondocs").join("workspace.json");
    let members = if versiondocs_path.exists() {
        let content = fs::read_to_string(&versiondocs_path).map_err(|e| e.to_string())?;
        let val: serde_json::Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
        val["members"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|m| crate::types::Member {
                        user_id: m["userId"].as_str().unwrap_or("").to_string(),
                        email: m["email"].as_str().unwrap_or("").to_string(),
                        role: m["role"].as_str().unwrap_or("editor").to_string(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    let git_remote_url = vcs::git_remote_origin_url(&repo_path);

    Ok(crate::types::WorkspaceDetail {
        id: summary.id.clone(),
        name: summary.name.clone(),
        description: summary.description.clone(),
        repo_path: summary.repo_path.clone(),
        created_at: summary.created_at.clone(),
        members,
        git_remote_url,
        default_bookmark: Some(vcs::jj_default_bookmark(&repo_path)),
        is_demo: summary.is_demo,
        demoschema_version: summary.demoschema_version,
    })
}

pub fn delete_workspace(app_data_dir: &PathBuf, workspace_id: &str) -> Result<(), String> {
    let storage = Storage::open(app_data_dir)?;
    let workspaces = storage.list_workspaces()?;
    workspaces
        .iter()
        .find(|w| w.id == workspace_id)
        .ok_or_else(|| "Workspace not found".to_string())?;
    storage.delete_workspace(workspace_id)
}

pub fn set_members(repo_path: &PathBuf, members: Vec<crate::types::Member>) -> Result<(), String> {
    let allowed_roles = ["owner", "editor", "reviewer", "viewer"];
    let mut seen_emails = std::collections::BTreeSet::new();
    for member in &members {
        let normalized = member.email.trim().to_lowercase();
        if normalized.is_empty() || !normalized.contains('@') {
            return Err(format!("Invalid member email: {}", member.email));
        }
        if !allowed_roles.contains(&member.role.as_str()) {
            return Err(format!("Invalid workspace role: {}", member.role));
        }
        if !seen_emails.insert(normalized) {
            return Err(format!("Duplicate workspace member: {}", member.email));
        }
    }

    let path = repo_path.join(".versiondocs").join("workspace.json");
    let content = fs::read_to_string(&path)
        .map_err(|error| format!("Failed to read workspace metadata: {error}"))?;
    let mut value: serde_json::Value = serde_json::from_str(&content)
        .map_err(|error| format!("Invalid workspace metadata: {error}"))?;
    value["members"] = serde_json::to_value(members)
        .map_err(|error| format!("Failed to encode members: {error}"))?;
    let updated = serde_json::to_string_pretty(&value)
        .map_err(|error| format!("Failed to serialize workspace metadata: {error}"))?;
    crate::persistence::atomic_write(&path, &updated, None).map(|_| ())
}
