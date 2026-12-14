-- Catalog metadata only. Retire cursors at the last source-reference boundary.
-- Preserve every history row and the monotonic sequence; no retention/pruning.
BEGIN;
CREATE OR REPLACE FUNCTION opco_attendance_catalog_register() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE old_source TEXT; new_source TEXT;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.type='WORKFLOW' AND OLD.config->>'workflowKey'='attendance' THEN
    old_source=OLD.config->>'sourceEntityTypeId';
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.type='WORKFLOW' AND NEW.config->>'workflowKey'='attendance' THEN
    new_source=NEW.config->>'sourceEntityTypeId';
  END IF;
  IF new_source IS NOT NULL THEN
    INSERT INTO "AttendanceCatalogRevision" ("entityTypeId") VALUES(new_source) ON CONFLICT DO NOTHING;
  END IF;
  -- Serialize source-reference transitions (including concurrent retirements).
  -- Stable lock ordering also handles two views swapping their source entities.
  PERFORM "entityTypeId" FROM "AttendanceCatalogRevision"
    WHERE "entityTypeId" IN (old_source,new_source) ORDER BY "entityTypeId" FOR UPDATE;
  IF old_source IS NOT NULL AND old_source IS DISTINCT FROM new_source THEN
    IF NOT EXISTS (SELECT 1 FROM "AppView" WHERE type='WORKFLOW'
      AND config->>'workflowKey'='attendance' AND config->>'sourceEntityTypeId'=old_source) THEN
      UPDATE "AttendanceCatalogRevision" SET epoch=gen_random_uuid()::text WHERE "entityTypeId"=old_source;
    ELSE
      -- Touch the metadata tuple even without an epoch change. Repeatable-read
      -- concurrent writers must retry rather than silently miss a retirement.
      UPDATE "AttendanceCatalogRevision" SET epoch=epoch WHERE "entityTypeId"=old_source;
    END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER attendance_catalog_register ON "AppView";
CREATE TRIGGER attendance_catalog_register AFTER INSERT OR UPDATE OR DELETE ON "AppView"
  FOR EACH ROW EXECUTE FUNCTION opco_attendance_catalog_register();
-- Old cursors may have crossed an untracked interval before this fix existed.
UPDATE "AttendanceCatalogRevision" SET epoch=gen_random_uuid()::text;
COMMIT;
