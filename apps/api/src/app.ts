import { authDb, user } from "@app/db";
import { toNodeHandler } from "better-auth/node";
import { eq } from "drizzle-orm";
import express from "express";
import pino, { type Logger } from "pino";
import { pinoHttp } from "pino-http";
import { auth, requireUser, userId } from "./auth";

export function createApp(logger: Logger = pino()) {
  const app = express();

  // Allow-list, not redaction: a log line holds method, path and status only. Never headers
  // (cookies), bodies (questions, passwords) or answers.
  app.use(
    pinoHttp({
      logger,
      serializers: {
        req: (req) => ({ method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  // Better Auth reads the raw body, so it is mounted before express.json().
  app.all("/api/auth/*splat", toNodeHandler(auth));
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Deleting the user row cascades to sessions, documents, versions, files, chunks and conversations.
  app.delete("/api/account", requireUser, async (_req, res) => {
    await authDb.delete(user).where(eq(user.id, userId(res)));
    res.status(204).end();
  });

  return app;
}
