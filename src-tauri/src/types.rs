use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub repo_path: String,
    pub created_at: String,
    pub is_demo: Option<bool>,
    pub demoschema_version: Option<u32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDetail {
    pub id: String,
    pub name: String,
    pub description: String,
    pub repo_path: String,
    pub created_at: String,
    pub members: Vec<Member>,
    pub git_remote_url: Option<String>,
    pub default_bookmark: Option<String>,
    pub is_demo: Option<bool>,
    pub demoschema_version: Option<u32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub user_id: String,
    pub email: String,
    pub role: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub r#type: String,
    pub children: Vec<FileNode>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChangeInfo {
    pub change_id: String,
    pub title: String,
    pub description: String,
    pub author_email: String,
    pub status: String,
    pub bookmark: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DiffResult {
    pub change_id: String,
    pub diff: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ReviewerData {
    pub email: String,
    pub status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChangeReviewData {
    pub jj_change_id: String,
    pub title: String,
    pub description: String,
    pub author_email: String,
    pub status: String,
    pub bookmark: Option<String>,
    pub reviewers: Vec<ReviewerData>,
    pub created_at: String,
    pub updated_at: String,
    pub merged_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CommentData {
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

#[allow(dead_code)]
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CommentAnchor {
    pub heading_path: Vec<String>,
    pub block_index: usize,
    pub content_hash: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub file_path: String,
    pub file_name: String,
    pub snippet: String,
    pub r#match: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SaveDocumentResult {
    pub generation: u64,
    pub content_hash: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryBufferData {
    pub generation: u64,
    pub content: String,
    pub disk_hash: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NotificationData {
    pub id: String,
    pub kind: String,
    pub message: String,
    pub created_at: String,
    pub read: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    pub path: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub state: String,
    pub ahead: u32,
    pub behind: u32,
    pub conflicted: bool,
    pub conflict_files: Vec<ConflictFile>,
    pub remote_label: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMeta {
    pub path: String,
    pub owner_email: Option<String>,
    pub last_reviewed_at: Option<String>,
}
