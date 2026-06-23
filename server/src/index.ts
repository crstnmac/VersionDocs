import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth } from "./auth.js";

const ALLOWED_ORIGINS = [
  "http://localhost:1420", // Vite dev server (Tauri dev)
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
];

const app = new Hono();

app.use(
  "/api/auth/*",
  cors({
    origin: ALLOWED_ORIGINS,
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "OPTIONS"],
    // The bearer plugin returns the session token in this header on sign-in;
    // the client must be allowed to read it.
    exposeHeaders: ["set-auth-token"],
    credentials: true,
    maxAge: 600,
  }),
);

// Mount Better Auth on all of its routes.
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.get("/health", (c) => c.json({ ok: true }));

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => {
  console.log(`VersionDocs auth server listening on http://localhost:${port}`);
});
