CREATE TABLE "project_transfer_codes" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"code_number" bigint GENERATED ALWAYS AS IDENTITY (sequence name "project_transfer_codes_code_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "project_transfer_codes_code_number_unique" UNIQUE("code_number")
);
--> statement-breakpoint
ALTER TABLE "project_transfer_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_transfer_codes" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"code_number" bigint GENERATED ALWAYS AS IDENTITY (sequence name "user_transfer_codes_code_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "user_transfer_codes_code_number_unique" UNIQUE("code_number")
);
--> statement-breakpoint
ALTER TABLE "user_transfer_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_transfer_codes" ADD CONSTRAINT "project_transfer_codes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_transfer_codes" ADD CONSTRAINT "user_transfer_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;