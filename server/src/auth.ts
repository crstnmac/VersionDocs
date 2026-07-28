import "dotenv/config";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";
import { Pool } from "pg";
import { loadConfig } from "./config.js";
import { SOCKET_IP_HEADER } from "./client-ip.js";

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
export const config = loadConfig();

export const auth = betterAuth({
  appName: "VersionDocs",
  baseURL: config.authUrl,
  secret: config.authSecret,
  database: new Pool({
    connectionString: config.databaseUrl,
  }),
  emailAndPassword: {
    enabled: true,
    // No email provider wired up yet for the MVP, so don't gate sign-in on
    // verification. Flip this on once an email sender is configured.
    requireEmailVerification: false,
    minPasswordLength: 8,
  },
  trustedOrigins: config.trustedOrigins,
  rateLimit: {
    enabled: true,
    storage: "database",
  },
  advanced: {
    ipAddress: {
      ipAddressHeaders: [SOCKET_IP_HEADER],
    },
  },
  plugins: [bearer()],
});
