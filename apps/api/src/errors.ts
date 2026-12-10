import type { NextFunction, Request, Response } from "express";
import multer from "multer";

// An expected failure with a message that is safe to show the user.
export class HttpError extends Error {
  readonly status: number;
  readonly extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// Anything else gets a generic reply. pino-http logs res.err through the app's err serializer,
// which keeps only the type and code.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...err.extra });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? "Files can be up to 50 MB" : "Upload one file at a time" });
    return;
  }
  const e = err as { name?: string; code?: string; status?: number };
  if (typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: "The request could not be read" }); // e.g. malformed JSON
    return;
  }
  res.err = err as Error;
  res.status(500).json({ error: "Something went wrong. Please try again." });
}
