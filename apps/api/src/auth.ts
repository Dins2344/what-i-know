import { account, authDb, session, user, verification } from "@app/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, Response } from "express";

// Secret and base URL come from BETTER_AUTH_SECRET and BETTER_AUTH_URL.
export const auth = betterAuth({
  database: drizzleAdapter(authDb, { provider: "pg", schema: { user, session, account, verification } }),
  emailAndPassword: { enabled: true },
});

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const found = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!found) {
    res.status(401).json({ error: "Sign in required" });
    return;
  }
  res.locals.userId = found.user.id;
  next();
}

export const userId = (res: Response): string => res.locals.userId;
