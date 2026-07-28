import { describe, expect, it } from "vitest"

import { loadConfig } from "./config.js"

describe("loadConfig", () => {
  it("rejects a production server without required secrets", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DATABASE_URL: "",
        BETTER_AUTH_SECRET: "",
        BETTER_AUTH_URL: "",
      }),
    ).toThrow("DATABASE_URL")
  })

  it("keeps explicit development defaults local", () => {
    expect(loadConfig({ NODE_ENV: "development" })).toMatchObject({
      environment: "development",
      port: 8787,
      authUrl: "http://localhost:8787",
    })
  })
})
