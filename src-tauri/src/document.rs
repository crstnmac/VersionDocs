use std::fs;
use std::path::PathBuf;

use crate::path::WorkspacePath;
use crate::persistence;
use crate::types::{FileNode, SearchResult};
use pulldown_cmark::{html, Options, Parser};

pub fn search_documents(repo_path: &PathBuf, query: &str) -> Result<Vec<SearchResult>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let mut results = Vec::new();

    for entry in walkdir::WalkDir::new(repo_path)
        .min_depth(1)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            name != ".jj" && name != ".git" && name != ".versiondocs"
        })
    {
        let entry = entry.map_err(|e| e.to_string())?;
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let extension = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        if extension != "md" && extension != "markdown" {
            continue;
        }

        let content = fs::read_to_string(path).unwrap_or_default();
        if let Some((match_start, match_end)) = find_case_insensitive(&content, query) {
            let mut start = match_start.saturating_sub(40);
            while !content.is_char_boundary(start) {
                start -= 1;
            }
            let mut end = (match_end + 40).min(content.len());
            while end < content.len() && !content.is_char_boundary(end) {
                end += 1;
            }
            let snippet = if start > 0 { "…" } else { "" }.to_string()
                + &content[start..end]
                + if end < content.len() { "…" } else { "" };

            let relative = entry
                .path()
                .strip_prefix(repo_path)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .to_string();

            let file_name = entry.file_name().to_string_lossy().to_string();

            results.push(SearchResult {
                file_path: relative,
                file_name,
                snippet,
                r#match: query.to_string(),
            });
        }
    }

    Ok(results)
}

fn find_case_insensitive(content: &str, query: &str) -> Option<(usize, usize)> {
    let lowered_query = query.to_lowercase();
    for (start, _) in content.char_indices() {
        if !content[start..].to_lowercase().starts_with(&lowered_query) {
            continue;
        }

        let mut lowered_match = String::new();
        let mut end = start;
        for character in content[start..].chars() {
            lowered_match.extend(character.to_lowercase());
            end += character.len_utf8();
            if lowered_match.len() >= lowered_query.len() {
                break;
            }
        }
        if lowered_match == lowered_query {
            return Some((start, end));
        }
    }
    None
}

pub fn get_file_tree(repo_path: &PathBuf) -> Result<Vec<FileNode>, String> {
    let mut nodes: Vec<FileNode> = Vec::new();

    for entry in walkdir::WalkDir::new(repo_path)
        .min_depth(1)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            name != ".jj" && name != ".git" && name != ".versiondocs"
        })
    {
        let entry = entry.map_err(|e| e.to_string())?;
        let relative = entry
            .path()
            .strip_prefix(repo_path)
            .map_err(|e| e.to_string())?;
        let relative_str = relative.to_string_lossy().to_string();

        if relative_str.is_empty() {
            continue;
        }

        let name = entry.file_name().to_string_lossy().to_string();

        let node_type = if entry.file_type().is_dir() {
            "directory".to_string()
        } else {
            "file".to_string()
        };

        nodes.push(FileNode {
            name,
            path: relative_str,
            r#type: node_type,
            children: Vec::new(),
        });
    }

    Ok(build_tree(nodes))
}

fn build_tree(flat: Vec<FileNode>) -> Vec<FileNode> {
    use std::collections::BTreeMap;

    let mut root: BTreeMap<String, Vec<FileNode>> = BTreeMap::new();

    for node in flat {
        let parent = std::path::Path::new(&node.path)
            .parent()
            .and_then(|p| p.to_str())
            .unwrap_or("")
            .to_string();

        root.entry(parent).or_default().push(node);
    }

    fn attach_children(path: &str, map: &BTreeMap<String, Vec<FileNode>>) -> Vec<FileNode> {
        let children = map.get(path).cloned().unwrap_or_default();
        children
            .into_iter()
            .map(|mut node| {
                let child_path = node.path.clone();
                node.children = attach_children(&child_path, map);
                node
            })
            .collect()
    }

    attach_children("", &root)
}

pub fn read_file(repo_path: &PathBuf, file_path: &str) -> Result<String, String> {
    let full_path = resolve_path(repo_path, file_path)?;
    fs::read_to_string(&full_path).map_err(|e| format!("Failed to read file: {}", e))
}

pub fn write_file(repo_path: &PathBuf, file_path: &str, content: &str) -> Result<(), String> {
    save_file(repo_path, file_path, content, None).map(|_| ())
}

pub fn save_file(
    repo_path: &PathBuf,
    file_path: &str,
    content: &str,
    expected_disk_hash: Option<&str>,
) -> Result<String, String> {
    let full_path = resolve_path(repo_path, file_path)?;
    persistence::atomic_write(&full_path, content, expected_disk_hash)
}

pub fn create_file(repo_path: &PathBuf, file_path: &str) -> Result<(), String> {
    let full_path = resolve_path(repo_path, file_path)?;
    if full_path.exists() {
        return Err(format!("File already exists: {}", file_path));
    }
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {}", e))?;
    }
    fs::write(&full_path, "").map_err(|e| format!("Failed to create file: {}", e))
}

pub fn delete_file(repo_path: &PathBuf, file_path: &str) -> Result<(), String> {
    let full_path = resolve_path(repo_path, file_path)?;
    if full_path.is_dir() {
        fs::remove_dir_all(&full_path).map_err(|e| format!("Failed to delete directory: {}", e))
    } else {
        fs::remove_file(&full_path).map_err(|e| format!("Failed to delete file: {}", e))
    }
}

pub fn rename_file(repo_path: &PathBuf, old_path: &str, new_path: &str) -> Result<(), String> {
    let full_old = resolve_path(repo_path, old_path)?;
    let full_new = resolve_path(repo_path, new_path)?;
    if let Some(parent) = full_new.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {}", e))?;
    }
    fs::rename(&full_old, &full_new).map_err(|e| format!("Failed to rename: {}", e))
}

pub fn render_markdown(content: &str) -> String {
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_FOOTNOTES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);
    options.insert(Options::ENABLE_HEADING_ATTRIBUTES);

    let parser = Parser::new_ext(content, options);
    let mut html_output = String::new();
    html::push_html(&mut html_output, parser);

    let mut builder = ammonia::Builder::default();
    builder.add_allowed_classes("code", std::iter::once("language-mermaid"));
    builder.clean(&html_output).to_string()
}

fn resolve_path(repo_path: &PathBuf, file_path: &str) -> Result<PathBuf, String> {
    WorkspacePath::parse(file_path)?.resolve_for_write(repo_path)
}

pub fn write_asset(
    repo_path: &PathBuf,
    file_name: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let safe_name = PathBuf::from(file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("image.png")
        .to_string();
    let stamp = chrono::Utc::now().format("%Y%m%d%H%M%S");
    let relative = format!("assets/{stamp}-{safe_name}");
    let full_path = resolve_path(repo_path, &relative)?;
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create assets dir: {e}"))?;
    }
    fs::write(&full_path, bytes).map_err(|e| format!("Failed to write asset: {e}"))?;
    Ok(relative)
}

fn doc_meta_path(repo_path: &PathBuf) -> PathBuf {
    repo_path.join(".versiondocs").join("doc-meta.json")
}

pub fn list_document_meta(repo_path: &PathBuf) -> Result<Vec<crate::types::DocumentMeta>, String> {
    let path = doc_meta_path(repo_path);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let value: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| format!("Invalid doc-meta.json: {e}"))?;
    let mut items = Vec::new();
    if let Some(map) = value.get("docs").and_then(|v| v.as_object()) {
        for (doc_path, meta) in map {
            items.push(crate::types::DocumentMeta {
                path: doc_path.clone(),
                owner_email: meta
                    .get("ownerEmail")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                last_reviewed_at: meta
                    .get("lastReviewedAt")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
            });
        }
    }
    items.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(items)
}

pub fn set_document_meta(
    repo_path: &PathBuf,
    file_path: &str,
    owner_email: Option<String>,
    last_reviewed_at: Option<String>,
) -> Result<crate::types::DocumentMeta, String> {
    WorkspacePath::parse(file_path)?;
    let path = doc_meta_path(repo_path);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut root = if path.exists() {
        let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        serde_json::from_str::<serde_json::Value>(&content)
            .unwrap_or_else(|_| serde_json::json!({ "docs": {} }))
    } else {
        serde_json::json!({ "docs": {} })
    };
    if !root.get("docs").map(|v| v.is_object()).unwrap_or(false) {
        root["docs"] = serde_json::json!({});
    }
    let docs = root
        .get_mut("docs")
        .and_then(|v| v.as_object_mut())
        .ok_or_else(|| "Invalid doc-meta.json".to_string())?;
    let mut entry = serde_json::Map::new();
    if let Some(owner) = &owner_email {
        entry.insert(
            "ownerEmail".into(),
            serde_json::Value::String(owner.clone()),
        );
    }
    if let Some(reviewed) = &last_reviewed_at {
        entry.insert(
            "lastReviewedAt".into(),
            serde_json::Value::String(reviewed.clone()),
        );
    }
    docs.insert(file_path.to_string(), serde_json::Value::Object(entry));
    let serialized = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
    persistence::atomic_write(&path, &serialized, None)?;
    Ok(crate::types::DocumentMeta {
        path: file_path.to_string(),
        owner_email,
        last_reviewed_at,
    })
}

#[cfg(test)]
mod tests {
    use super::search_documents;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn search_handles_unicode_without_slicing_invalid_utf8() {
        let workspace = tempdir().unwrap();
        let content = format!(
            "{}🚀{}café deployment notes",
            "x".repeat(10),
            "y".repeat(37)
        );
        fs::write(workspace.path().join("guide.md"), content).unwrap();

        let results = search_documents(&workspace.path().to_path_buf(), "café").unwrap();

        assert_eq!(results.len(), 1);
        assert!(results[0].snippet.contains("café"));
    }

    #[test]
    fn empty_search_returns_no_results() {
        let workspace = tempdir().unwrap();
        fs::write(workspace.path().join("guide.md"), "Documentation").unwrap();

        assert!(search_documents(&workspace.path().to_path_buf(), "")
            .unwrap()
            .is_empty());
    }
}
