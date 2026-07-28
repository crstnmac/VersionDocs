use serde::Deserialize;
use std::time::Duration;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedIdentity {
    pub user_id: String,
    pub email: String,
}

#[derive(Deserialize)]
struct SessionResponse {
    user: SessionUser,
}

#[derive(Deserialize)]
struct SessionUser {
    id: String,
    email: String,
}

pub fn verify_bearer(token: &str) -> Result<VerifiedIdentity, String> {
    if token.trim().is_empty() {
        return Err("Collaboration requires a signed-in session".to_string());
    }

    let base_url = std::env::var("VERSIONDOCS_AUTH_URL")
        .unwrap_or_else(|_| "http://localhost:8787".to_string());
    if !cfg!(debug_assertions) && !base_url.starts_with("https://") {
        return Err("Production collaboration requires an HTTPS auth server".to_string());
    }

    let response = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|error| format!("Could not initialize identity verification: {error}"))?
        .get(format!("{}/api/auth/get-session", base_url.trim_end_matches('/')))
        .bearer_auth(token)
        .send()
        .map_err(|_| "Could not verify collaboration identity".to_string())?;

    if !response.status().is_success() {
        return Err("Collaboration session is invalid or expired".to_string());
    }
    let session: SessionResponse = response
        .json()
        .map_err(|_| "Auth server returned an invalid session".to_string())?;
    if session.user.id.trim().is_empty() || session.user.email.trim().is_empty() {
        return Err("Auth session has no usable identity".to_string());
    }
    Ok(VerifiedIdentity {
        user_id: session.user.id,
        email: session.user.email.to_lowercase(),
    })
}
