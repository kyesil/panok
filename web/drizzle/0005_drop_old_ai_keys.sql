ALTER TABLE "server_ai_keys" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "server_ai_keys" CASCADE;--> statement-breakpoint
ALTER TABLE "server_ai" DROP CONSTRAINT IF EXISTS "server_ai_provider_server_ai_keys_provider_fk";
--> statement-breakpoint
ALTER TABLE "server_ai" DROP COLUMN "provider";