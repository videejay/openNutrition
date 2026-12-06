ALTER TABLE "insulin_doses" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "insulin_doses" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "insulin_doses_user_external_uq" ON "insulin_doses" USING btree ("user_id","external_id");