-- Presentation only. Business instants, DATE values and experience settings are untouched.
ALTER TABLE "Contract" ADD COLUMN "presentationTimeZone" TEXT NOT NULL DEFAULT 'UTC';
