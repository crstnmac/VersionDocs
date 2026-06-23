import { appDataDir } from "@tauri-apps/api/path"
import { Client, Store, Stronghold } from "@tauri-apps/plugin-stronghold"

/**
 * Encrypted key/value storage backed by the Tauri Stronghold vault.
 *
 * When running outside Tauri (plain `pnpm dev` in a browser) Stronghold is
 * unavailable, so we transparently fall back to `localStorage`. The fallback is
 * NOT encrypted — it exists only so browser-based development keeps working.
 */
const CLIENT_NAME = "versiondocs"
const VAULT_PASSWORD_KEY = "vault-password"
const FALLBACK_PREFIX = "versiondocs.secure."

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
}

let store: Store | null = null
let stronghold: Stronghold | null = null
let initPromise: Promise<void> | null = null

function generatePassword(): string {
  const chars =
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*"
  const buf = new Uint32Array(64)
  crypto.getRandomValues(buf)
  let result = ""
  for (let i = 0; i < 64; i++) {
    result += chars[buf[i] % chars.length]
  }
  return result
}

/**
 * The Stronghold vault itself is encrypted with a random password. That
 * password is persisted via the (OS-scoped) plugin-store so the same vault can
 * be reopened across launches.
 */
async function getOrCreatePassword(): Promise<string> {
  const { load } = await import("@tauri-apps/plugin-store")
  const secureStore = await load("versiondocs-secure.json", {
    defaults: {},
    autoSave: true,
  })
  const existing = await secureStore.get<string>(VAULT_PASSWORD_KEY)
  if (existing) return existing
  const password = generatePassword()
  await secureStore.set(VAULT_PASSWORD_KEY, password)
  return password
}

async function init(): Promise<void> {
  if (store) return
  if (initPromise) return initPromise

  initPromise = (async () => {
    const vaultPath = `${await appDataDir()}vault.hold`
    const password = await getOrCreatePassword()
    stronghold = await Stronghold.load(vaultPath, password)

    let client: Client
    try {
      client = await stronghold.loadClient(CLIENT_NAME)
    } catch {
      client = await stronghold.createClient(CLIENT_NAME)
    }
    store = client.getStore()
  })()

  return initPromise
}

export async function secureGet(key: string): Promise<string | null> {
  if (!isTauri()) return localStorage.getItem(FALLBACK_PREFIX + key)
  await init()
  if (!store) return null
  try {
    const data = await store.get(key)
    if (!data) return null
    return new TextDecoder().decode(new Uint8Array(data))
  } catch {
    return null
  }
}

export async function secureSet(key: string, value: string): Promise<void> {
  if (!isTauri()) {
    localStorage.setItem(FALLBACK_PREFIX + key, value)
    return
  }
  await init()
  if (!store || !stronghold) return
  const data = Array.from(new TextEncoder().encode(value))
  await store.insert(key, data)
  await stronghold.save()
}

export async function secureRemove(key: string): Promise<void> {
  if (!isTauri()) {
    localStorage.removeItem(FALLBACK_PREFIX + key)
    return
  }
  await init()
  if (!store || !stronghold) return
  await store.remove(key)
  await stronghold.save()
}
