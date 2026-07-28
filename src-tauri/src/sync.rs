pub fn validate_remote_url(remote: &str) -> Result<(), String> {
    if remote.trim() != remote
        || remote.is_empty()
        || remote.chars().any(char::is_control)
        || remote.chars().any(char::is_whitespace)
    {
        return Err("Remote URL is empty or contains unsafe whitespace".to_string());
    }

    if let Some(rest) = remote.strip_prefix("https://") {
        let authority = rest.split('/').next().unwrap_or("");
        if authority.is_empty() || authority.contains('@') {
            return Err("HTTPS remote must not contain embedded credentials".to_string());
        }
        if !rest.contains('/') {
            return Err("HTTPS remote must include a repository path".to_string());
        }
        return Ok(());
    }

    if let Some(rest) = remote.strip_prefix("ssh://") {
        let authority = rest.split('/').next().unwrap_or("");
        let host = authority.rsplit('@').next().unwrap_or("");
        if host.is_empty() || !rest.contains('/') {
            return Err("SSH remote must include a host and repository path".to_string());
        }
        return Ok(());
    }

    if let Some((identity_and_host, repository_path)) = remote.split_once(':') {
        if !identity_and_host.contains('@')
            || identity_and_host.starts_with("ext")
            || identity_and_host.contains('/')
            || repository_path.is_empty()
            || repository_path.starts_with(':')
        {
            return Err("Unsupported SSH remote".to_string());
        }
        return Ok(());
    }

    Err("Only HTTPS and SSH Git remotes are supported".to_string())
}

#[cfg(test)]
mod tests {
    use super::validate_remote_url;

    #[test]
    fn accepts_explicit_https_and_ssh_remotes() {
        assert!(validate_remote_url("https://github.com/acme/docs.git").is_ok());
        assert!(validate_remote_url("ssh://git@github.com/acme/docs.git").is_ok());
        assert!(validate_remote_url("git@github.com:acme/docs.git").is_ok());
    }

    #[test]
    fn rejects_credentialed_local_and_external_transport_remotes() {
        assert!(validate_remote_url("https://token@github.com/acme/docs.git").is_err());
        assert!(validate_remote_url("file:///tmp/repo").is_err());
        assert!(validate_remote_url("/tmp/repo").is_err());
        assert!(validate_remote_url("ext::sh -c calc").is_err());
        assert!(validate_remote_url("git://github.com/acme/docs.git").is_err());
    }
}
