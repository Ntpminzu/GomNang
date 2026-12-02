CREATE TABLE "money_public_images" (
	"contribution_id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "money_public_images_file_id_unique" UNIQUE("file_id")
);
--> statement-breakpoint
ALTER TABLE "money_public_images" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_purpose_valid";--> statement-breakpoint
ALTER TABLE "money_public_images" ADD CONSTRAINT "money_public_images_contribution_same_project" FOREIGN KEY ("project_id","contribution_id") REFERENCES "public"."money_contributions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_public_images" ADD CONSTRAINT "money_public_images_file_same_project" FOREIGN KEY ("project_id","file_id") REFERENCES "public"."files"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_purpose_valid" CHECK ("files"."purpose" = 'expense_receipt' OR ("files"."purpose" IN ('money_proof_original', 'money_proof_redacted') AND "files"."mime" <> 'application/pdf'));