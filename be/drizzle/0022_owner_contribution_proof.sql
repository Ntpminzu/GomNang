CREATE TABLE "owner_contribution_proofs" (
	"contribution_id" uuid PRIMARY KEY NOT NULL,
	"mime" text NOT NULL,
	"digest" text NOT NULL,
	"data" "bytea" NOT NULL,
	CONSTRAINT "owner_proof_size" CHECK (octet_length("owner_contribution_proofs"."data") BETWEEN 1 AND 3145728),
	CONSTRAINT "owner_proof_image" CHECK ("owner_contribution_proofs"."mime" IN ('image/png', 'image/jpeg', 'image/webp'))
);
--> statement-breakpoint
ALTER TABLE "owner_contribution_proofs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contributions" ADD COLUMN "owner_declaration_key" uuid;--> statement-breakpoint
ALTER TABLE "owner_contribution_proofs" ADD CONSTRAINT "owner_contribution_proofs_contribution_id_contributions_id_fk" FOREIGN KEY ("contribution_id") REFERENCES "public"."contributions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "owner_declaration_key_idx" ON "contributions" USING btree ("project_id","contributor_id","owner_declaration_key");--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "owner_declaration_confirmed" CHECK ("contributions"."owner_declaration_key" IS NULL OR "contributions"."status" = 'confirmed');