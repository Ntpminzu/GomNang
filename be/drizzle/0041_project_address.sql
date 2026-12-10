ALTER TABLE "projects" ADD COLUMN "ward_code" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "address_detail" text;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_ward_code_format" CHECK ("projects"."ward_code" IS NULL OR "projects"."ward_code" ~ '^[0-9]{5}$');--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_address_detail_valid" CHECK ("projects"."address_detail" IS NULL OR ("projects"."ward_code" IS NOT NULL AND length(btrim("projects"."address_detail")) BETWEEN 1 AND 200));