use std::path::Path;
use std::process::Command;

use crate::process::{run_checked, CheckedOutput, ProcessLimits};

pub fn jj_is_available() -> bool {
    Command::new("jj")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn jj_git_init(repo_path: &Path) -> Result<(), String> {
    run_jj(repo_path, &["git", "init"])
}

pub fn jj_git_init_colocated(repo_path: &Path) -> Result<(), String> {
    run_jj(repo_path, &["git", "init", "--colocate", "."])
}

pub fn jj_describe(repo_path: &Path, change_id: Option<&str>, message: &str) -> Result<(), String> {
    match change_id {
        Some(id) => run_jj(repo_path, &["describe", id, "-m", message]),
        None => run_jj(repo_path, &["describe", "-m", message]),
    }
}

pub fn jj_new(repo_path: &Path) -> Result<String, String> {
    let output = run_jj_capture(repo_path, &["new", "--no-edit"])?;
    let change_id = output
        .stdout
        .lines()
        .find_map(|l| l.strip_prefix("Working copy now at: "))
        .unwrap_or("")
        .trim()
        .to_string();
    Ok(change_id)
}

pub fn jj_log(repo_path: &Path, bookmark: &str) -> Result<String, String> {
    let output = run_jj_capture(
        repo_path,
        &[
            "log",
            "--no-graph",
            "-r",
            &format!("{}..", bookmark),
            "--template",
            "change_id.short() ++ \"\\x00\" ++ description.first_line() ++ \"\\x00\" ++ author.email() ++ \"\\x00\" ++ format_timestamp(committer.timestamp()) ++ \"\n\"",
        ],
    )?;
    Ok(output.stdout)
}

pub fn jj_all_log(repo_path: &Path) -> Result<String, String> {
    let output = run_jj_capture(
        repo_path,
        &[
            "log",
            "--no-graph",
            "--template",
            "change_id.short() ++ \"\\x00\" ++ description.first_line() ++ \"\\x00\" ++ author.email() ++ \"\\x00\" ++ format_timestamp(committer.timestamp()) ++ \"\n\"",
        ],
    )?;
    Ok(output.stdout)
}
#[allow(dead_code)]
pub fn jj_status(repo_path: &Path) -> Result<String, String> {
    let output = run_jj_capture(repo_path, &["status"])?;
    Ok(output.stdout)
}

pub fn jj_diff(repo_path: &Path, from: &str, to: &str) -> Result<String, String> {
    // `--git` emits a standard unified diff (the frontend DiffViewer parses this
    // format); `--color=never` keeps ANSI escape codes out of the captured text.
    let output = run_jj_capture(
        repo_path,
        &[
            "diff",
            "--git",
            "--color=never",
            "-r",
            &format!("{}..{}", from, to),
        ],
    )?;
    Ok(output.stdout)
}

pub fn jj_abandon(repo_path: &Path, change_id: &str) -> Result<(), String> {
    run_jj(repo_path, &["abandon", change_id])
}

pub fn jj_bookmark_set(repo_path: &Path, bookmark: &str, change_id: &str) -> Result<(), String> {
    run_jj(repo_path, &["bookmark", "set", "--allow-backwards", bookmark, "-r", change_id])
}

pub fn jj_restore(repo_path: &Path, change_id: &str) -> Result<String, String> {
    let new_change_id = jj_new(repo_path)?;
    match run_jj(repo_path, &["restore", "--from", change_id]) {
        Ok(()) => {
            let output = run_jj_capture(
                repo_path,
                &[
                    "log",
                    "-r",
                    "@",
                    "--no-graph",
                    "--template",
                    r#"change_id.short()"#,
                ],
            )?;
            Ok(output.stdout.trim().to_string())
        }
        Err(e) => {
            let _ = jj_abandon(repo_path, &new_change_id);
            Err(e)
        }
    }
}

use crate::types::{ChangeInfo, ConflictFile, SyncStatus};

pub fn jj_default_bookmark(repo_path: &Path) -> String {
    for candidate in &["main", "master"] {
        let result = run_jj(repo_path, &["log", "-r", candidate, "--limit", "1"]);
        if result.is_ok() {
            return candidate.to_string();
        }
    }
    "main".to_string()
}

fn count_revisions(repo_path: &Path, revset: &str) -> Result<u32, String> {
    let output = run_jj_capture(
        repo_path,
        &[
            "log",
            "-r",
            revset,
            "--no-graph",
            "--template",
            r#"change_id.short() ++ "\n""#,
        ],
    )?;
    Ok(output
        .stdout
        .lines()
        .filter(|line| !line.trim().is_empty())
        .count() as u32)
}

pub fn jj_sync_status(repo_path: &Path, bookmark: &str, has_remote: bool) -> SyncStatus {
    if !has_remote {
        return SyncStatus {
            state: "disconnected".into(),
            ahead: 0,
            behind: 0,
            conflicted: false,
            conflict_files: Vec::new(),
            remote_label: None,
        };
    }

    let remote_rev = format!("{bookmark}@origin");
    let ahead = count_revisions(repo_path, &format!("{remote_rev}..{bookmark}")).unwrap_or(0);
    let behind = count_revisions(repo_path, &format!("{bookmark}..{remote_rev}")).unwrap_or(0);
    let conflict_files = jj_conflict_files(repo_path).unwrap_or_default();
    let conflicted = !conflict_files.is_empty();

    let state = if conflicted {
        "conflicted"
    } else if ahead > 0 && behind > 0 {
        "diverged"
    } else if ahead > 0 {
        "ahead"
    } else if behind > 0 {
        "behind"
    } else {
        "synced"
    };

    SyncStatus {
        state: state.into(),
        ahead,
        behind,
        conflicted,
        conflict_files,
        remote_label: Some(remote_rev),
    }
}

pub fn jj_conflict_files(repo_path: &Path) -> Result<Vec<ConflictFile>, String> {
    let output = run_jj_capture(
        repo_path,
        &[
            "log",
            "-r",
            "@",
            "--no-graph",
            "--template",
            r#"conflict.files().map(|f| f.path()).join("\n") ++ "\n""#,
        ],
    );
    // Older jj templates may fail; fall back to status text scan.
    let raw = match output {
        Ok(out) => out.stdout,
        Err(_) => {
            let status = jj_status(repo_path)?;
            status
                .lines()
                .filter(|line| line.to_lowercase().contains("conflict"))
                .map(|line| line.trim().to_string())
                .collect::<Vec<_>>()
                .join("\n")
        }
    };

    let mut files = Vec::new();
    for line in raw.lines() {
        let path = line.trim();
        if path.is_empty() {
            continue;
        }
        // Status lines often look like "C path" or just path.
        let cleaned = path
            .trim_start_matches("C ")
            .trim_start_matches("conflict in ")
            .trim()
            .to_string();
        if cleaned.is_empty() {
            continue;
        }
        files.push(ConflictFile { path: cleaned });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files.dedup_by(|a, b| a.path == b.path);
    Ok(files)
}

pub fn parse_change_infos(raw: &str) -> Vec<ChangeInfo> {
    raw.lines()
        .filter(|l| !l.is_empty())
        .filter_map(|line| {
            let parts: Vec<&str> = line.splitn(4, '\x00').collect();
            if parts.len() < 4 {
                return None;
            }
            Some(ChangeInfo {
                change_id: parts[0].trim().to_string(),
                title: parts[1].trim().to_string(),
                description: String::new(),
                author_email: parts[2].trim().to_string(),
                status: String::new(),
                bookmark: None,
                created_at: parts[3].trim().to_string(),
                updated_at: String::new(),
            })
        })
        .collect()
}

pub fn jj_current_change(repo_path: &Path) -> Result<String, String> {
    let output = run_jj_capture(
        repo_path,
        &[
            "log",
            "-r",
            "@",
            "--no-graph",
            "--template",
            r#"change_id.short() ++ "\x00" ++ description.first_line()"#,
        ],
    )?;
    Ok(output.stdout.trim().to_string())
}

pub fn jj_revision_commit_id(repo_path: &Path, revision: &str) -> Result<String, String> {
    let output = run_jj_capture(
        repo_path,
        &[
            "log",
            "-r",
            revision,
            "--no-graph",
            "--limit",
            "1",
            "--template",
            r#"commit_id"#,
        ],
    )?;
    let commit_id = output.stdout.trim();
    if commit_id.is_empty()
        || !commit_id
            .chars()
            .all(|character| character.is_ascii_hexdigit())
    {
        return Err("jj returned an invalid commit ID".to_string());
    }
    Ok(commit_id.to_string())
}

pub fn jj_git_push(repo_path: &Path) -> Result<(), String> {
    run_jj(repo_path, &["git", "push"])
}

pub fn jj_git_fetch(repo_path: &Path) -> Result<(), String> {
    run_jj(repo_path, &["git", "fetch"])
}

pub fn jj_git_import(repo_path: &Path) -> Result<(), String> {
    run_jj(repo_path, &["git", "import"])
}

fn run_jj(repo_path: &Path, args: &[&str]) -> Result<(), String> {
    run_jj_capture(repo_path, args).map(|_| ())
}

fn run_jj_capture(repo_path: &Path, args: &[&str]) -> Result<CheckedOutput, String> {
    run_checked(Path::new("jj"), args, repo_path, ProcessLimits::default())
}
