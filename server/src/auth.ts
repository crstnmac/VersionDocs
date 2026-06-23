import "dotenv/config";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";
import { Pool } from "pg";

/**
 * Better Auth instance for VersionDocs.
 *
 * - PostgreSQL via the built-in adapter (pass a `pg.Pool` directly).
 * - Email + password is the only sign-in method for the MVP.
 * - The `bearer` plugin lets the Tauri desktop client authenticate with an
 *   `Authorization: Bearer <token>` header instead of cookies (cookies are
 *   unreliable in the `tauri://` webview origin).
 *
 * `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` are read from the environment.
 */
export const auth = betterAuth({
  appName: "VersionDocs",
  database: new Pool({
    connectionString: process.env.DATABASE_URL,
  }),
  emailAndPassword: {
    enabled: true,
    // No email provider wired up yet for the MVP, so don't gate sign-in on
    // verification. Flip this on once an email sender is configured.
    requireEmailVerification: false,
    minPasswordLength: 8,
  },
  trustedOrigins: [
    "http://localhost:1420", // Vite dev server (Tauri dev)
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
  ],
  plugins: [bearer()],
});
