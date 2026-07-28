use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
#[allow(dead_code)]
pub enum ErrorCode {
    InvalidPath,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct AppError {
    code: ErrorCode,
    message: String,
    correlation_id: String,
}

#[allow(dead_code)]
impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            correlation_id: uuid::Uuid::new_v4().to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{AppError, ErrorCode};

    #[test]
    fn app_error_serializes_stable_code_and_safe_message() {
        let error = AppError::new(ErrorCode::InvalidPath, "Path is outside workspace");
        let value = serde_json::to_value(error).unwrap();

        assert_eq!(value["code"], "invalid_path");
        assert_eq!(value["message"], "Path is outside workspace");
        assert!(value["correlationId"].as_str().is_some());
        assert!(value.get("source").is_none());
    }
}
