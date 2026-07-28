import { appDataDir } from "@tauri-apps/api/path"
import { invoke } from "@tauri-apps/api/core"
import { Client, Store, Stronghold } from "@tauri-apps/plugin-stronghold"

/**
 * Encrypted key/value storage backed by the Tauri Stronghold vault.
 *
 * Browser-only development intentionally does not persist secrets. Persisting
 * bearer tokens in localStorage would make a renderer compromise durable.
 */
const CLIENT_NAME = "versiondocs"

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
}

let store: Store | null = null
let stronghold: Stronghold | null = null
let initPromise: Promise<void> | null = null

/**
 * The Stronghold vault itself is encrypted with a random password. That
 * password is persisted in app data (not Keychain) so unlock does not
 * trigger OS keyring permission prompts.
 */
async function getOrCreatePassword(): Promise<string> {
  return invoke<string>("get_or_create_vault_password")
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
  if (!isTauri()) return null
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
    return
  }
  await init()
  if (!store || !stronghold) return
  await store.remove(key)
  await stronghold.save()
}
