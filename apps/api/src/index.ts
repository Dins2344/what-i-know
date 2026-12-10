import express from "express";

const app = express();

// Better Auth's handler must be mounted before express.json().
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.API_PORT ?? 4000);
app.listen(port, () => console.log(`api listening on :${port}`));
