use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspacePath(PathBuf);

impl WorkspacePath {
    pub fn parse(value: &str) -> Result<Self, String> {
        if value.is_empty() || value.contains('\0') {
            return Err("File path cannot be empty or contain NUL".to_string());
        }

        let path = Path::new(value);
        if path.is_absolute() {
            return Err("Absolute paths are not allowed".to_string());
        }

        let mut normal_components = 0;
        for component in path.components() {
            match component {
                Component::Normal(name) => {
                    normal_components += 1;
                    let name = name.to_string_lossy();
                    if [".git", ".jj", ".versiondocs"]
                        .iter()
                        .any(|reserved| name.eq_ignore_ascii_case(reserved))
                    {
                        return Err(format!("Access to {name} is not allowed"));
                    }
                }
                Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err("Path traversal is not allowed".to_string());
                }
            }
        }
        if normal_components == 0 {
            return Err("File path must name a workspace entry".to_string());
        }

        Ok(Self(path.to_path_buf()))
    }

    #[allow(dead_code)]
    pub fn as_str(&self) -> &str {
        self.0
            .to_str()
            .expect("WorkspacePath is created from a UTF-8 string")
    }

    pub fn resolve_for_write(&self, workspace_root: &Path) -> Result<PathBuf, String> {
        let canonical_root = workspace_root
            .canonicalize()
            .map_err(|error| format!("Failed to resolve workspace: {error}"))?;
        let destination = canonical_root.join(&self.0);

        let mut existing_ancestor = destination.as_path();
        while !existing_ancestor.exists() {
            existing_ancestor = existing_ancestor
                .parent()
                .ok_or_else(|| "Path has no existing workspace ancestor".to_string())?;
        }

        let canonical_ancestor = existing_ancestor
            .canonicalize()
            .map_err(|error| format!("Failed to resolve path ancestor: {error}"))?;
        if !canonical_ancestor.starts_with(&canonical_root) {
            return Err("Path traversal detected via symlink".to_string());
        }

        if destination.exists() {
            let canonical_destination = destination
                .canonicalize()
                .map_err(|error| format!("Failed to resolve path: {error}"))?;
            if !canonical_destination.starts_with(&canonical_root) {
                return Err("Path traversal detected via symlink".to_string());
            }
        }

        Ok(destination)
    }
}

#[cfg(test)]
mod tests {
    use super::WorkspacePath;
    use tempfile::tempdir;

    #[test]
    fn rejects_parent_traversal_and_managed_metadata() {
        assert!(WorkspacePath::parse("../secret.md").is_err());
        assert!(WorkspacePath::parse("docs/../../secret.md").is_err());
        assert!(WorkspacePath::parse(".").is_err());
        assert!(WorkspacePath::parse(".git/config").is_err());
        assert!(WorkspacePath::parse("docs/.versiondocs/review.json").is_err());
    }

    #[test]
    fn accepts_normal_markdown_path() {
        let path = WorkspacePath::parse("rfcs/rfc-001.md").unwrap();
        assert_eq!(path.as_str(), "rfcs/rfc-001.md");
    }

    #[cfg(unix)]
    #[test]
    fn rejects_new_file_below_symlinked_parent() {
        use std::os::unix::fs::symlink;

        let workspace = tempdir().unwrap();
        let outside = tempdir().unwrap();
        symlink(outside.path(), workspace.path().join("link")).unwrap();

        let path = WorkspacePath::parse("link/new.md").unwrap();
        assert!(path.resolve_for_write(workspace.path()).is_err());
    }
}
