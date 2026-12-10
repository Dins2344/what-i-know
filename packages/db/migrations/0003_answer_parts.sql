ALTER TABLE "citations" ADD COLUMN "sentence" integer;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "parts" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "dropped" integer DEFAULT 0 NOT NULL;