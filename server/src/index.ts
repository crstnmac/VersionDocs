import "dotenv/config";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth, config } from "./auth.js";
import { requestWithSocketIp } from "./client-ip.js";

const app = new Hono();

app.use(
  "/api/auth/*",
  cors({
    origin: config.trustedOrigins,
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
app.on(["GET", "POST"], "/api/auth/*", (c) => {
  const address = getConnInfo(c).remote.address;
  return auth.handler(requestWithSocketIp(c.req.raw, address));
});

app.get("/health", (c) => c.json({ ok: true }));

serve({ fetch: app.fetch, port: config.port }, () => {
  console.log(`VersionDocs auth server listening on ${config.authUrl}`);
});
