import { createAuthClient } from "better-auth/react"

import {
  clearAuthToken,
  getAuthToken,
  setAuthToken,
} from "@/lib/auth-storage"

/**
 * Better Auth client for the Tauri desktop app.
 *
 * Cookies are unreliable in the `tauri://` webview origin, so we use the
 * bearer-token flow: the server returns the session token in the
 * `set-auth-token` response header on sign-in, we persist it in the encrypted
 * Stronghold vault (see auth-storage / secure-store), and attach it as
 * `Authorization: Bearer <token>` on every subsequent request.
 *
 * The token is read synchronously from an in-memory cache, which must be
 * hydrated from the vault at startup via `hydrateAuthToken()` (see main.tsx).
 */
export const authClient = createAuthClient({
  baseURL: import.meta.env.VITE_AUTH_URL ?? "http://localhost:8787",
  fetchOptions: {
    auth: {
      type: "Bearer",
      token: () => getAuthToken(),
    },
    onSuccess: (ctx) => {
      const token = ctx.response.headers.get("set-auth-token")
      if (token) void setAuthToken(token)
    },
  },
})

export async function clearStoredToken() {
  await clearAuthToken()
}

export const { signIn, signUp, signOut, useSession } = authClient
