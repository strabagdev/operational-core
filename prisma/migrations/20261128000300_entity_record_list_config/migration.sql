-- Optional, entity-scoped web list defaults. No record/value/command transformation.
ALTER TABLE "EntityType" ADD COLUMN "recordListConfig" JSONB;
