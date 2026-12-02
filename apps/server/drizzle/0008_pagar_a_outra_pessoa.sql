ALTER TABLE "items" ADD COLUMN "payee_person_id" uuid;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_payee_person_id_people_id_fk" FOREIGN KEY ("payee_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "items_payee_idx" ON "items" USING btree ("payee_person_id");