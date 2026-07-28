use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;
use wait_timeout::ChildExt;

#[derive(Debug, Clone, Copy)]
pub struct ProcessLimits {
    pub max_output_bytes: usize,
    pub timeout: Duration,
}

impl Default for ProcessLimits {
    fn default() -> Self {
        Self {
            max_output_bytes: 4 * 1024 * 1024,
            timeout: Duration::from_secs(30),
        }
    }
}

#[derive(Debug)]
pub struct CheckedOutput {
    pub stdout: String,
}

pub fn run_checked(
    program: &Path,
    args: &[&str],
    current_dir: &Path,
    limits: ProcessLimits,
) -> Result<CheckedOutput, String> {
    let mut child = Command::new(program)
        .args(args)
        .current_dir(current_dir)
        .env("GIT_ALLOW_PROTOCOL", "https:ssh")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Failed to start external process: {error}"))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture external process stdout".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Failed to capture external process stderr".to_string())?;
    let max_output = limits.max_output_bytes;
    let stdout_reader = thread::spawn(move || read_bounded(stdout, max_output));
    let stderr_reader = thread::spawn(move || read_bounded(stderr, max_output));

    let status = match child
        .wait_timeout(limits.timeout)
        .map_err(|error| format!("Failed while waiting for external process: {error}"))?
    {
        Some(status) => status,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            let _ = stdout_reader.join();
            let _ = stderr_reader.join();
            return Err(format!(
                "External process timed out after {} milliseconds",
                limits.timeout.as_millis()
            ));
        }
    };

    let (stdout, stdout_truncated) = stdout_reader
        .join()
        .map_err(|_| "External process stdout reader failed".to_string())??;
    let (stderr, stderr_truncated) = stderr_reader
        .join()
        .map_err(|_| "External process stderr reader failed".to_string())??;

    if !status.success() {
        let status = status
            .code()
            .map(|code| code.to_string())
            .unwrap_or_else(|| "terminated".to_string());
        return Err(format!("External process failed with status {status}"));
    }

    let total_output = stdout.len().saturating_add(stderr.len());
    if stdout_truncated || stderr_truncated || total_output > limits.max_output_bytes {
        return Err(format!(
            "External process exceeded output limit of {} bytes",
            limits.max_output_bytes
        ));
    }

    let stdout = String::from_utf8(stdout)
        .map_err(|_| "External process returned invalid UTF-8".to_string())?;
    Ok(CheckedOutput { stdout })
}

fn read_bounded(mut reader: impl Read, max_output_bytes: usize) -> Result<(Vec<u8>, bool), String> {
    let mut kept = Vec::with_capacity(max_output_bytes.min(64 * 1024));
    let mut buffer = [0_u8; 8192];
    let mut truncated = false;
    loop {
        let count = reader
            .read(&mut buffer)
            .map_err(|error| format!("Failed to read external process output: {error}"))?;
        if count == 0 {
            break;
        }
        let remaining = max_output_bytes.saturating_sub(kept.len());
        kept.extend_from_slice(&buffer[..count.min(remaining)]);
        if count > remaining {
            truncated = true;
        }
    }
    Ok((kept, truncated))
}

#[cfg(test)]
mod tests {
    use super::{run_checked, ProcessLimits};
    use std::path::Path;

    #[test]
    fn nonzero_exit_is_an_error_even_when_stdout_exists() {
        let error = run_checked(
            Path::new("/bin/sh"),
            &["-c", "printf useful-output; exit 7"],
            Path::new("/"),
            ProcessLimits::default(),
        )
        .unwrap_err();

        assert!(error.contains("status 7"));
        assert!(!error.contains("useful-output"));
    }

    #[test]
    fn output_over_limit_is_rejected() {
        let error = run_checked(
            Path::new("/usr/bin/printf"),
            &["123456"],
            Path::new("/"),
            ProcessLimits {
                max_output_bytes: 5,
                ..ProcessLimits::default()
            },
        )
        .unwrap_err();

        assert!(error.contains("output limit"));
    }

    #[test]
    fn process_is_terminated_after_timeout() {
        let error = run_checked(
            Path::new("/bin/sleep"),
            &["2"],
            Path::new("/"),
            ProcessLimits {
                timeout: std::time::Duration::from_millis(20),
                ..ProcessLimits::default()
            },
        )
        .unwrap_err();

        assert!(error.contains("timed out"));
    }
}
