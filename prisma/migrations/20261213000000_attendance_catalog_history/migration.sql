-- Additive catalog metadata only; no rewrite of business rows or idempotency tables.
CREATE TABLE "AttendanceCatalogRevision" (
  "entityTypeId" TEXT PRIMARY KEY, "revision" BIGINT NOT NULL DEFAULT 0,
  "epoch" TEXT NOT NULL DEFAULT gen_random_uuid()::text
);
CREATE TABLE "AttendanceCatalogChange" (
  "entityTypeId" TEXT NOT NULL, "revision" BIGINT NOT NULL, "recordId" TEXT NOT NULL,
  PRIMARY KEY ("entityTypeId", "revision")
);
CREATE INDEX "AttendanceCatalogChange_record" ON "AttendanceCatalogChange" ("entityTypeId", "recordId", "revision");
CREATE FUNCTION opco_attendance_catalog_changed(record_id TEXT, entity_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE current_revision BIGINT;
BEGIN
  IF entity_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM "AppView" WHERE type = 'WORKFLOW' AND config->>'workflowKey'='attendance'
    AND config->>'sourceEntityTypeId'=entity_id
  ) THEN RETURN; END IF;
  INSERT INTO "AttendanceCatalogRevision" ("entityTypeId") VALUES (entity_id) ON CONFLICT DO NOTHING;
  UPDATE "AttendanceCatalogRevision" SET revision=revision+1 WHERE "entityTypeId"=entity_id RETURNING revision INTO current_revision;
  INSERT INTO "AttendanceCatalogChange" VALUES(entity_id,current_revision,record_id);
END $$;
CREATE FUNCTION opco_attendance_catalog_track() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE previous_id TEXT; next_id TEXT; entity_id TEXT;
BEGIN
  IF TG_OP='TRUNCATE' THEN
    -- A truncate retires all previous cursors. No false unchanged/delta after reset.
    UPDATE "AttendanceCatalogRevision" SET epoch=gen_random_uuid()::text, revision=0;
    DELETE FROM "AttendanceCatalogChange";
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME='EntityRecord' THEN
    IF TG_OP<>'INSERT' THEN PERFORM opco_attendance_catalog_changed(OLD.id,OLD."entityTypeId"); END IF;
    IF TG_OP<>'DELETE' THEN PERFORM opco_attendance_catalog_changed(NEW.id,NEW."entityTypeId"); END IF;
  ELSE
    IF TG_OP<>'INSERT' THEN
      IF TG_TABLE_NAME='EntityValue' THEN previous_id=OLD."entityRecordId"; ELSE previous_id=OLD."sourceRecordId"; END IF;
      SELECT "entityTypeId" INTO entity_id FROM "EntityRecord" WHERE id=previous_id;
      PERFORM opco_attendance_catalog_changed(previous_id,entity_id);
    END IF;
    IF TG_OP<>'DELETE' THEN
      IF TG_TABLE_NAME='EntityValue' THEN next_id=NEW."entityRecordId"; ELSE next_id=NEW."sourceRecordId"; END IF;
      SELECT "entityTypeId" INTO entity_id FROM "EntityRecord" WHERE id=next_id;
      PERFORM opco_attendance_catalog_changed(next_id,entity_id);
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "attendance_catalog_entityrecord" AFTER INSERT OR UPDATE OR DELETE ON "EntityRecord" FOR EACH ROW EXECUTE FUNCTION opco_attendance_catalog_track();
CREATE TRIGGER "attendance_catalog_entityrecord_truncate" AFTER TRUNCATE ON "EntityRecord" FOR EACH STATEMENT EXECUTE FUNCTION opco_attendance_catalog_track();
CREATE TRIGGER "attendance_catalog_entityvalue" AFTER INSERT OR UPDATE OR DELETE ON "EntityValue" FOR EACH ROW EXECUTE FUNCTION opco_attendance_catalog_track();
CREATE TRIGGER "attendance_catalog_entityvalue_truncate" AFTER TRUNCATE ON "EntityValue" FOR EACH STATEMENT EXECUTE FUNCTION opco_attendance_catalog_track();
CREATE TRIGGER "attendance_catalog_entityrelation" AFTER INSERT OR UPDATE OR DELETE ON "EntityRelation" FOR EACH ROW EXECUTE FUNCTION opco_attendance_catalog_track();
CREATE TRIGGER "attendance_catalog_entityrelation_truncate" AFTER TRUNCATE ON "EntityRelation" FOR EACH STATEMENT EXECUTE FUNCTION opco_attendance_catalog_track();

-- Provision existing source catalogs before serving pages. New sources are registered
-- transactionally when their AppView is created/updated, before any subsequent writes.
INSERT INTO "AttendanceCatalogRevision" ("entityTypeId") SELECT DISTINCT config->>'sourceEntityTypeId' FROM "AppView"
 WHERE type='WORKFLOW' AND config->>'workflowKey'='attendance' AND config->>'sourceEntityTypeId' IS NOT NULL;
CREATE FUNCTION opco_attendance_catalog_register() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.type='WORKFLOW' AND NEW.config->>'workflowKey'='attendance' AND NEW.config->>'sourceEntityTypeId' IS NOT NULL THEN
    INSERT INTO "AttendanceCatalogRevision" ("entityTypeId") VALUES (NEW.config->>'sourceEntityTypeId') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER attendance_catalog_register AFTER INSERT OR UPDATE ON "AppView" FOR EACH ROW EXECUTE FUNCTION opco_attendance_catalog_register();
