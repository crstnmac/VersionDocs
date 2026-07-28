use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

pub fn content_hash(content: &str) -> String {
    let digest = Sha256::digest(content.as_bytes());
    format!("sha256:{digest:x}")
}

pub fn atomic_write(
    path: &Path,
    content: &str,
    expected_disk_hash: Option<&str>,
) -> Result<String, String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Document path has no parent directory".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Failed to create document directory: {error}"))?;

    if let Some(expected) = expected_disk_hash {
        let current = fs::read_to_string(path)
            .map_err(|error| format!("Failed to verify current document: {error}"))?;
        if content_hash(&current) != expected {
            return Err("Document changed on disk".to_string());
        }
    }

    let temporary_path = parent.join(format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("versiondocs"),
        uuid::Uuid::new_v4()
    ));

    let write_result = (|| -> Result<(), String> {
        let mut temporary = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary_path)
            .map_err(|error| format!("Failed to create temporary document: {error}"))?;

        if let Ok(metadata) = fs::metadata(path) {
            temporary
                .set_permissions(metadata.permissions())
                .map_err(|error| format!("Failed to preserve document permissions: {error}"))?;
        }

        temporary
            .write_all(content.as_bytes())
            .map_err(|error| format!("Failed to write temporary document: {error}"))?;
        temporary
            .sync_all()
            .map_err(|error| format!("Failed to flush temporary document: {error}"))?;
        fs::rename(&temporary_path, path)
            .map_err(|error| format!("Failed to replace document: {error}"))?;

        let directory = fs::File::open(parent)
            .map_err(|error| format!("Failed to open document directory: {error}"))?;
        directory
            .sync_all()
            .map_err(|error| format!("Failed to flush document directory: {error}"))
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&temporary_path);
    }
    write_result?;

    Ok(content_hash(content))
}

#[cfg(test)]
mod tests {
    use super::{atomic_write, content_hash};
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn atomically_replaces_document_and_returns_hash() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("document.md");
        fs::write(&path, "old").unwrap();

        let result = atomic_write(&path, "new", Some(&content_hash("old"))).unwrap();

        assert_eq!(fs::read_to_string(path).unwrap(), "new");
        assert_eq!(result, content_hash("new"));
    }

    #[test]
    fn stale_disk_hash_preserves_existing_document() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("document.md");
        fs::write(&path, "external edit").unwrap();

        let result = atomic_write(&path, "local edit", Some(&content_hash("old")));

        assert!(result.is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "external edit");
    }
}
