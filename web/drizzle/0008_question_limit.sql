ALTER TABLE "server_ai" ADD COLUMN "daily_questions" integer DEFAULT 60;--> statement-breakpoint
ALTER TABLE "server_ai" ADD COLUMN "count_plans" boolean DEFAULT true NOT NULL;