CREATE TABLE "ai_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"preset" text NOT NULL,
	"base_url" text,
	"model" text NOT NULL,
	"context_tokens" integer,
	"key_sealed" text,
	"key_hint" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chatgpt_plans" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"client_id" text,
	"subject" text,
	"email" text,
	"model" text,
	"attempt_sealed" text,
	"tokens_sealed" text,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "organization_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "server_ai" ADD COLUMN "provider_id" uuid;--> statement-breakpoint
ALTER TABLE "server_ai" ADD COLUMN "host_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "chatgpt_plans" ADD CONSTRAINT "chatgpt_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "server_ai" ADD CONSTRAINT "server_ai_provider_id_ai_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."ai_providers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "ai_providers" ("name", "preset", "model", "key_sealed", "key_hint", "updated_at") SELECT CASE "provider" WHEN 'openai' THEN 'OpenAI (ChatGPT)' WHEN 'anthropic' THEN 'Anthropic (Claude)' ELSE 'Hugging Face' END, "provider", "model", "key_sealed", "key_hint", "updated_at" FROM "server_ai_keys";--> statement-breakpoint
UPDATE "server_ai" SET "provider_id" = "ai_providers"."id" FROM "ai_providers" WHERE "ai_providers"."preset" = "server_ai"."provider";
