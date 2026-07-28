use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::{Mutex, MutexGuard, OnceLock};

const LOCK_SHARDS: usize = 64;

fn locks() -> &'static [Mutex<()>] {
    static LOCKS: OnceLock<Vec<Mutex<()>>> = OnceLock::new();
    LOCKS.get_or_init(|| (0..LOCK_SHARDS).map(|_| Mutex::new(())).collect())
}

pub fn lock(workspace_id: &str) -> Result<MutexGuard<'static, ()>, String> {
    let mut hasher = DefaultHasher::new();
    workspace_id.hash(&mut hasher);
    let index = hasher.finish() as usize % LOCK_SHARDS;
    locks()[index]
        .lock()
        .map_err(|_| "Workspace operation lock is unavailable".to_string())
}

#[cfg(test)]
mod tests {
    use super::lock;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::thread;
    use std::time::Duration;

    #[test]
    fn mutations_for_same_workspace_do_not_overlap() {
        let active = Arc::new(AtomicUsize::new(0));
        let maximum = Arc::new(AtomicUsize::new(0));
        let mut workers = Vec::new();

        for _ in 0..4 {
            let active = Arc::clone(&active);
            let maximum = Arc::clone(&maximum);
            workers.push(thread::spawn(move || {
                let _guard = lock("workspace-1").unwrap();
                let now_active = active.fetch_add(1, Ordering::SeqCst) + 1;
                maximum.fetch_max(now_active, Ordering::SeqCst);
                thread::sleep(Duration::from_millis(5));
                active.fetch_sub(1, Ordering::SeqCst);
            }));
        }
        for worker in workers {
            worker.join().unwrap();
        }

        assert_eq!(maximum.load(Ordering::SeqCst), 1);
    }
}
