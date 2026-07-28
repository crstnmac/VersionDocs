export interface ServerConfig {
  environment: "development" | "test" | "production"
  port: number
  databaseUrl: string
  authSecret: string
  authUrl: string
  trustedOrigins: string[]
}

type Environment = Record<string, string | undefined>

function required(env: Environment, key: string): string {
  const value = env[key]?.trim()
  if (!value) throw new Error(`${key} is required`)
  return value
}

export function loadConfig(env: Environment = process.env): ServerConfig {
  const rawEnvironment = env.NODE_ENV ?? "development"
  const environment =
    rawEnvironment === "production" || rawEnvironment === "test"
      ? rawEnvironment
      : "development"

  if (environment === "production") {
    return {
      environment,
      port: Number(env.PORT ?? 8787),
      databaseUrl: required(env, "DATABASE_URL"),
      authSecret: required(env, "BETTER_AUTH_SECRET"),
      authUrl: required(env, "BETTER_AUTH_URL"),
      trustedOrigins: [
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
      ],
    }
  }

  return {
    environment,
    port: Number(env.PORT ?? 8787),
    databaseUrl:
      env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/versiondocs",
    authSecret: env.BETTER_AUTH_SECRET ?? "development-only-secret",
    authUrl: env.BETTER_AUTH_URL ?? "http://localhost:8787",
    trustedOrigins: [
      "http://localhost:1420",
      "tauri://localhost",
      "http://tauri.localhost",
      "https://tauri.localhost",
    ],
  }
}
