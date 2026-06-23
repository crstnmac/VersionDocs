import { secureGet, secureRemove, secureSet } from "@/lib/secure-store"

/**
 * Persistence for the Better Auth bearer token, backed by the encrypted
 * Stronghold vault (see secure-store).
 *
 * The token is cached in memory so the Better Auth client's `token` getter can
 * stay synchronous. Call `hydrateAuthToken()` once at startup (before anything
 * reads the session) to load the persisted token into the cache.
 */
const TOKEN_KEY = "auth-token"

let cachedToken: string | null = null

export async function hydrateAuthToken(): Promise<void> {
  cachedToken = await secureGet(TOKEN_KEY)
}

export function getAuthToken(): string {
  return cachedToken ?? ""
}

export async function setAuthToken(token: string): Promise<void> {
  cachedToken = token
  await secureSet(TOKEN_KEY, token)
}

export async function clearAuthToken(): Promise<void> {
  cachedToken = null
  await secureRemove(TOKEN_KEY)
}
