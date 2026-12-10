import { authDb, user } from "@app/db";
import { toNodeHandler } from "better-auth/node";
import { eq } from "drizzle-orm";
import express from "express";
import pino, { type Logger } from "pino";
import { pinoHttp } from "pino-http";
import { auth, requireUser, userId } from "./auth";
import { type Ai, conversationsRouter, liveAi } from "./conversations";
import { documentsRouter, dropJobs } from "./documents";
import { errorHandler } from "./errors";

export type { Ai };

export function createApp(logger: Logger = pino(), ai: Ai = liveAi) {
  const app = express();

  // Allow-list, not redaction: a log line holds method, path, status and error type only. Never
  // headers (cookies), bodies (questions, passwords), answers or error messages.
  app.use(
    pinoHttp({
      logger,
      serializers: {
        req: (req) => ({ method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
        // Type, code and HTTP status only: messages from the database layer carry query parameters.
        err: (err) => ({ type: err.type, code: err.code, status: err.status ?? err.statusCode }),
      },
    }),
  );

  // Better Auth reads the raw body, so it is mounted before express.json().
  app.all("/api/auth/*splat", toNodeHandler(auth));
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    // COMMIT is baked into the image by CI; the deploy waits until it matches.
    res.json({ ok: true, commit: process.env.COMMIT ?? "dev" });
  });

  // Deleting the user row cascades to sessions, documents, versions, files, chunks and conversations.
  app.delete("/api/account", requireUser, async (_req, res) => {
    await authDb.delete(user).where(eq(user.id, userId(res)));
    await dropJobs({ userId: userId(res) });
    res.status(204).end();
  });

  app.use("/api/documents", requireUser, documentsRouter);
  app.use("/api/conversations", requireUser, conversationsRouter(ai));

  app.use(errorHandler);
  return app;
}
