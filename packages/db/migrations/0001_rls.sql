-- Privacy boundary. Kept as plain SQL, one statement per table, so it can be reviewed line by line.
--
-- auth_user: Better Auth's tables only.
-- app_user:  app tables only, and every row passes owner_only. Neither role owns a table or has
--            BYPASSRLS; FORCE makes the policies apply to the owner too.
-- Without app.user_id set (see withUser), current_setting(..., true) is NULL or '' and matches no row.

GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "session", "account", "verification" TO auth_user;--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
  "documents", "document_versions", "document_files", "chunks",
  "version_diffs", "conversations", "messages", "citations"
TO app_user;--> statement-breakpoint

ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documents" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "documents"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "document_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document_versions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "document_versions"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "document_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document_files" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "document_files"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "chunks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chunks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "chunks"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "version_diffs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "version_diffs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "version_diffs"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "conversations"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "messages"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));--> statement-breakpoint

ALTER TABLE "citations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "citations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY owner_only ON "citations"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));
