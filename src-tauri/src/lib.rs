// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_stronghold::Builder::new(|password| {
                use sha2::{Digest, Sha256};
                let salt = b"versiondocs-vault-salt-v1";
                let password_bytes: &[u8] = password.as_ref();
                let mut input = Vec::from(password_bytes);
                input.extend_from_slice(salt);
                for _ in 0..100_000 {
                    let mut hasher = Sha256::new();
                    hasher.update(&input);
                    input = hasher.finalize().to_vec();
                }
                let mut key = Vec::with_capacity(64);
                key.extend_from_slice(&input);
                key.extend_from_slice(&input);
                key
            })
            .build(),
        )
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![greet])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
