use crate::types::WorkspaceSummary;
use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::Path;

pub struct Storage {
    connection: Connection,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecoveryBuffer {
    pub generation: u64,
    pub content: String,
    pub disk_hash: Option<String>,
    pub updated_at: String,
}

impl Storage {
    pub fn open(app_data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(app_data_dir)
            .map_err(|error| format!("Failed to create application data directory: {error}"))?;
        let mut connection = Connection::open(app_data_dir.join("versiondocs.sqlite3"))
            .map_err(|error| format!("Failed to open local database: {error}"))?;
        connection
            .execute_batch(
                "
                PRAGMA foreign_keys = ON;
                PRAGMA journal_mode = WAL;
                CREATE TABLE IF NOT EXISTS app_metadata (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS workspaces (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL,
                    repo_path TEXT NOT NULL UNIQUE,
                    created_at TEXT NOT NULL,
                    is_demo INTEGER DEFAULT 0,
                    demoschema_version INTEGER
                );
                CREATE TABLE IF NOT EXISTS recovery_buffers (
                    workspace_id TEXT NOT NULL,
                    file_path TEXT NOT NULL,
                    generation INTEGER NOT NULL,
                    content TEXT NOT NULL,
                    disk_hash TEXT,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (workspace_id, file_path)
                );
                CREATE TABLE IF NOT EXISTS notification_state (
                    workspace_id TEXT NOT NULL,
                    event_id TEXT NOT NULL,
                    read_at TEXT,
                    PRIMARY KEY (workspace_id, event_id)
                );
                ",
            )
            .map_err(|error| format!("Failed to initialize local database: {error}"))?;

        // Migrate existing tables that may be missing new columns
        Self::migrate_demo_columns(&mut connection)?;
        Self::migrate_json_manifest(&mut connection, app_data_dir)?;
        Ok(Self { connection })
    }

    fn migrate_demo_columns(connection: &mut Connection) -> Result<(), String> {
        let has_is_demo: bool = connection
            .prepare("SELECT is_demo FROM workspaces LIMIT 0")
            .is_ok();
        if !has_is_demo {
            connection
                .execute_batch("ALTER TABLE workspaces ADD COLUMN is_demo INTEGER DEFAULT 0")
                .map_err(|error| format!("Failed to add is_demo column: {error}"))?;
        }
        let has_schema_version: bool = connection
            .prepare("SELECT demoschema_version FROM workspaces LIMIT 0")
            .is_ok();
        if !has_schema_version {
            connection
                .execute_batch(
                    "ALTER TABLE workspaces ADD COLUMN demoschema_version INTEGER",
                )
                .map_err(|error| {
                    format!("Failed to add demoschema_version column: {error}")
                })?;
        }
        Ok(())
    }

    fn migrate_json_manifest(
        connection: &mut Connection,
        app_data_dir: &Path,
    ) -> Result<(), String> {
        let already_migrated: Option<String> = connection
            .query_row(
                "SELECT value FROM app_metadata WHERE key = 'workspace_manifest_migrated'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| format!("Failed to inspect migration state: {error}"))?;
        if already_migrated.is_some() {
            return Ok(());
        }

        let manifest_path = app_data_dir.join("workspaces.json");
        let workspaces: Vec<WorkspaceSummary> = if manifest_path.exists() {
            let content = fs::read_to_string(&manifest_path)
                .map_err(|error| format!("Failed to read workspace manifest: {error}"))?;
            serde_json::from_str(&content)
                .map_err(|error| format!("Workspace manifest is corrupted: {error}"))?
        } else {
            Vec::new()
        };

        let transaction = connection
            .transaction()
            .map_err(|error| format!("Failed to start workspace migration: {error}"))?;
        for workspace in workspaces {
            transaction
                .execute(
                    "INSERT OR IGNORE INTO workspaces
                     (id, name, description, repo_path, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        workspace.id,
                        workspace.name,
                        workspace.description,
                        workspace.repo_path,
                        workspace.created_at
                    ],
                )
                .map_err(|error| format!("Failed to migrate workspace: {error}"))?;
        }
        transaction
            .execute(
                "INSERT INTO app_metadata (key, value) VALUES
                 ('workspace_manifest_migrated', '1')",
                [],
            )
            .map_err(|error| format!("Failed to record workspace migration: {error}"))?;
        transaction
            .commit()
            .map_err(|error| format!("Failed to commit workspace migration: {error}"))
    }

    pub fn list_workspaces(&self) -> Result<Vec<WorkspaceSummary>, String> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, name, description, repo_path, created_at, is_demo, demoschema_version
                 FROM workspaces ORDER BY created_at, id",
            )
            .map_err(|error| format!("Failed to prepare workspace query: {error}"))?;
        let rows = statement
            .query_map([], |row| {
                Ok(WorkspaceSummary {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    repo_path: row.get(3)?,
                    created_at: row.get(4)?,
                    is_demo: row.get::<_, Option<bool>>(5)?,
                    demoschema_version: row.get::<_, Option<u32>>(6)?,
                })
            })
            .map_err(|error| format!("Failed to query workspaces: {error}"))?;

        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("Failed to read workspace row: {error}"))
    }

    pub fn insert_workspace(&self, workspace: &WorkspaceSummary) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO workspaces (id, name, description, repo_path, created_at, is_demo, demoschema_version)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    workspace.id,
                    workspace.name,
                    workspace.description,
                    workspace.repo_path,
                    workspace.created_at,
                    workspace.is_demo.unwrap_or(false),
                    workspace.demoschema_version,
                ],
            )
            .map(|_| ())
            .map_err(|error| format!("Failed to register workspace: {error}"))
    }

    pub fn delete_workspace(&self, workspace_id: &str) -> Result<(), String> {
        let affected = self
            .connection
            .execute("DELETE FROM workspaces WHERE id = ?1", [workspace_id])
            .map_err(|error| format!("Failed to unregister workspace: {error}"))?;
        if affected == 0 {
            return Err("Workspace not found".to_string());
        }
        Ok(())
    }

    pub fn put_recovery_buffer(
        &self,
        workspace_id: &str,
        file_path: &str,
        generation: u64,
        content: &str,
        disk_hash: Option<&str>,
    ) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO recovery_buffers
                 (workspace_id, file_path, generation, content, disk_hash, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(workspace_id, file_path) DO UPDATE SET
                   generation = excluded.generation,
                   content = excluded.content,
                   disk_hash = excluded.disk_hash,
                   updated_at = excluded.updated_at",
                params![
                    workspace_id,
                    file_path,
                    generation,
                    content,
                    disk_hash,
                    chrono::Utc::now().to_rfc3339()
                ],
            )
            .map(|_| ())
            .map_err(|error| format!("Failed to store recovery buffer: {error}"))
    }

    pub fn get_recovery_buffer(
        &self,
        workspace_id: &str,
        file_path: &str,
    ) -> Result<Option<RecoveryBuffer>, String> {
        self.connection
            .query_row(
                "SELECT generation, content, disk_hash, updated_at
                 FROM recovery_buffers WHERE workspace_id = ?1 AND file_path = ?2",
                params![workspace_id, file_path],
                |row| {
                    Ok(RecoveryBuffer {
                        generation: row.get(0)?,
                        content: row.get(1)?,
                        disk_hash: row.get(2)?,
                        updated_at: row.get(3)?,
                    })
                },
            )
            .optional()
            .map_err(|error| format!("Failed to read recovery buffer: {error}"))
    }

    pub fn clear_recovery_buffer(&self, workspace_id: &str, file_path: &str) -> Result<(), String> {
        self.connection
            .execute(
                "DELETE FROM recovery_buffers WHERE workspace_id = ?1 AND file_path = ?2",
                params![workspace_id, file_path],
            )
            .map(|_| ())
            .map_err(|error| format!("Failed to clear recovery buffer: {error}"))
    }

    pub fn notification_is_read(&self, workspace_id: &str, event_id: &str) -> Result<bool, String> {
        self.connection
            .query_row(
                "SELECT read_at IS NOT NULL FROM notification_state
                 WHERE workspace_id = ?1 AND event_id = ?2",
                params![workspace_id, event_id],
                |row| row.get(0),
            )
            .optional()
            .map(|value| value.unwrap_or(false))
            .map_err(|error| format!("Failed to read notification state: {error}"))
    }

    pub fn mark_notification_read(&self, workspace_id: &str, event_id: &str) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO notification_state (workspace_id, event_id, read_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(workspace_id, event_id) DO UPDATE SET
                   read_at = excluded.read_at",
                params![workspace_id, event_id, chrono::Utc::now().to_rfc3339()],
            )
            .map(|_| ())
            .map_err(|error| format!("Failed to mark notification read: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::Storage;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn imports_json_workspace_manifest_once() {
        let dir = tempdir().unwrap();
        fs::write(
            dir.path().join("workspaces.json"),
            r#"[{
              "id":"workspace-1",
              "name":"Platform Docs",
              "description":"Team documentation",
              "repoPath":"/tmp/platform-docs",
              "createdAt":"2026-06-28T00:00:00Z",
              "isDemo":false,
              "demoschemaVersion":null
            }]"#,
        )
        .unwrap();

        let storage = Storage::open(dir.path()).unwrap();
        assert_eq!(storage.list_workspaces().unwrap().len(), 1);
        drop(storage);

        let reopened = Storage::open(dir.path()).unwrap();
        assert_eq!(reopened.list_workspaces().unwrap().len(), 1);
        assert!(dir.path().join("workspaces.json").exists());
    }

    #[test]
    fn invalid_manifest_rolls_back_and_keeps_source() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("workspaces.json"), "{not json").unwrap();

        assert!(Storage::open(dir.path()).is_err());
        assert!(dir.path().join("workspaces.json").exists());
    }

    #[test]
    fn recovery_buffer_survives_until_explicitly_cleared() {
        let dir = tempdir().unwrap();
        let storage = Storage::open(dir.path()).unwrap();

        storage
            .put_recovery_buffer("workspace-1", "docs/guide.md", 4, "unsaved", Some("old"))
            .unwrap();
        let recovery = storage
            .get_recovery_buffer("workspace-1", "docs/guide.md")
            .unwrap()
            .unwrap();
        assert_eq!(recovery.generation, 4);
        assert_eq!(recovery.content, "unsaved");

        storage
            .clear_recovery_buffer("workspace-1", "docs/guide.md")
            .unwrap();
        assert!(storage
            .get_recovery_buffer("workspace-1", "docs/guide.md")
            .unwrap()
            .is_none());
    }
}
