use std::fs;
use std::path::PathBuf;

use sha2::{Digest, Sha256};

use crate::persistence;
pub struct Comment {
    pub id: String,
    pub jj_change_id: String,
    pub file_path: String,
    pub heading_path: Vec<String>,
    pub block_index: usize,
    pub content_hash: String,
    pub body: String,
    pub author_email: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

fn versiondocs_dir(repo_path: &PathBuf) -> PathBuf {
    repo_path.join(".versiondocs")
}

fn comments_dir(repo_path: &PathBuf) -> PathBuf {
    versiondocs_dir(repo_path).join("comments")
}

fn ensure_dir(path: &PathBuf) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|e| format!("Failed to create directory: {}", e))
}

pub fn hash_content(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    format!("sha256:{:x}", hasher.finalize())
}

pub fn list_comments(repo_path: &PathBuf, change_id: &str) -> Result<Vec<Comment>, String> {
    let dir = comments_dir(repo_path);
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut comments = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().map_or(true, |e| e != "json") {
            continue;
        }
        let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let v: serde_json::Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;

        let c_change_id = v["jjChangeId"].as_str().unwrap_or("");
        if !change_id.is_empty() && c_change_id != change_id {
            continue;
        }

        let heading_path: Vec<String> = v["anchor"]["headingPath"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|h| h.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        comments.push(Comment {
            id: v["id"].as_str().unwrap_or("").to_string(),
            jj_change_id: c_change_id.to_string(),
            file_path: v["filePath"].as_str().unwrap_or("").to_string(),
            heading_path,
            block_index: v["anchor"]["blockIndex"].as_u64().unwrap_or(0) as usize,
            content_hash: v["anchor"]["contentHash"]
                .as_str()
                .unwrap_or("")
                .to_string(),
            body: v["body"].as_str().unwrap_or("").to_string(),
            author_email: v["authorEmail"].as_str().unwrap_or("").to_string(),
            status: v["status"].as_str().unwrap_or("open").to_string(),
            created_at: v["createdAt"].as_str().unwrap_or("").to_string(),
            updated_at: v["updatedAt"].as_str().unwrap_or("").to_string(),
        });
    }

    comments.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    Ok(comments)
}

pub fn find_comment(repo_path: &PathBuf, comment_id: &str) -> Result<Comment, String> {
    list_comments(repo_path, "")?
        .into_iter()
        .find(|comment| comment.id == comment_id)
        .ok_or_else(|| "Comment not found".to_string())
}

pub fn create_comment(repo_path: &PathBuf, comment: &Comment) -> Result<(), String> {
    ensure_dir(&comments_dir(repo_path))?;
    let path = comments_dir(repo_path).join(format!("{}.json", comment.id));

    if path.exists() {
        return Err("Comment already exists".to_string());
    }

    let json = serde_json::json!({
        "id": comment.id,
        "jjChangeId": comment.jj_change_id,
        "filePath": comment.file_path,
        "anchor": {
            "headingPath": comment.heading_path,
            "blockIndex": comment.block_index,
            "contentHash": comment.content_hash,
        },
        "body": comment.body,
        "authorEmail": comment.author_email,
        "status": comment.status,
        "createdAt": comment.created_at,
        "updatedAt": comment.updated_at,
    });

    let content = serde_json::to_string_pretty(&json).map_err(|e| e.to_string())?;
    persistence::atomic_write(&path, &content, None).map(|_| ())
}

#[allow(dead_code)]
pub fn update_comment(repo_path: &PathBuf, comment_id: &str, body: &str) -> Result<(), String> {
    let path = comments_dir(repo_path).join(format!("{}.json", comment_id));
    let content = fs::read_to_string(&path).map_err(|e| format!("Comment not found: {}", e))?;
    let mut v: serde_json::Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;

    v["body"] = serde_json::Value::String(body.to_string());
    v["updatedAt"] = serde_json::Value::String(chrono::Utc::now().to_rfc3339());

    let updated = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?;
    persistence::atomic_write(&path, &updated, None).map(|_| ())
}

pub fn resolve_comment(repo_path: &PathBuf, comment_id: &str) -> Result<(), String> {
    let path = comments_dir(repo_path).join(format!("{}.json", comment_id));
    let content = fs::read_to_string(&path).map_err(|e| format!("Comment not found: {}", e))?;
    let mut v: serde_json::Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;

    v["status"] = serde_json::Value::String("resolved".to_string());
    v["updatedAt"] = serde_json::Value::String(chrono::Utc::now().to_rfc3339());

    let updated = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?;
    persistence::atomic_write(&path, &updated, None).map(|_| ())
}

pub fn delete_comment(repo_path: &PathBuf, comment_id: &str) -> Result<(), String> {
    let path = comments_dir(repo_path).join(format!("{}.json", comment_id));
    let content = fs::read_to_string(&path).map_err(|e| format!("Comment not found: {}", e))?;
    let mut value: serde_json::Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    value["status"] = serde_json::Value::String("deleted".to_string());
    value["updatedAt"] = serde_json::Value::String(chrono::Utc::now().to_rfc3339());
    let updated = serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?;
    persistence::atomic_write(&path, &updated, None).map(|_| ())
}
