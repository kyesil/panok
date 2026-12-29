CREATE TABLE "server_ai" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"provider" text,
	"rules" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "server_ai_keys" (
	"provider" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"key_sealed" text NOT NULL,
	"key_hint" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "expires_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "mobile_session_days" integer DEFAULT 180;--> statement-breakpoint
ALTER TABLE "server_ai" ADD CONSTRAINT "server_ai_provider_server_ai_keys_provider_fk" FOREIGN KEY ("provider") REFERENCES "public"."server_ai_keys"("provider") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_actor_idx" ON "activities" USING btree ("workspace_id","actor_id","id");