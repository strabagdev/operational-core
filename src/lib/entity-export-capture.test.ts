import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { generateEntityExport, generateEntityTemplate, getEntityImportContext, importEntityRecords, parseExcelRows, validateImportFile } from "./entity-import";
import { ROUND_TRIP_SHEET } from "./excel-round-trip";
import type { EntityFieldType } from "@prisma/client";

const mocks = vi.hoisted(() => ({ authorized: vi.fn(), ordered: vi.fn(), records: vi.fn(), views: vi.fn(), transaction: vi.fn() }));
vi.mock("./entity-records", async original => ({ ...await original<typeof import("./entity-records")>(), getAuthorizedRecordEntityType: mocks.authorized, getEntityRecordIdsForSort: mocks.ordered }));
vi.mock("./prisma", () => ({ prisma: { entityRecord: { findMany: mocks.records }, entityValue: { findMany: vi.fn(async () => []) }, appView: { findMany: mocks.views },  $queryRaw: vi.fn(async () => []), $transaction: mocks.transaction } }));
const instant = "2026-11-30T00:10:11.123Z";
const field = (id: string, name: string, type: EntityFieldType, sortOrder: number, extra: Record<string, unknown> = {}) => ({ id, entityTypeId: "synthetic_movements", key: id, name, type, sortOrder, isActive: true, required: false, isUnique: false, searchable: false, multiple: false, description: null, createdAt: new Date("2026-01-01T00:00Z"), updatedAt: new Date("2026-01-01T00:00Z"), options: [], config: {}, ...extra });
function context(zone: string | undefined = "Europe/Madrid") {
  const fields = [field("note", "Observación", "TEXT", 4), field("capture-original", "Instante original", "DATETIME", 3), field("person", "Persona", "RELATION", 1, { config: { targetEntityTypeId: "synthetic_people", relationKind: "ONE" } }), field("day", "Jornada", "DATE", 2), field("agenda", "Agenda", "DATETIME", 5), field("categories", "Categorías", "RELATION", 6, { config: { targetEntityTypeId: "synthetic_categories", relationKind: "MANY" }, multiple: true }), field("inactive", "No activo", "DATETIME", 0, { isActive: false }), field("image", "Imagen", "IMAGE", 8)];
  return { contract: { id: "synthetic_contract", presentationTimeZone: zone }, entityType: { id: "synthetic_movements", name: "Movimientos sintéticos", fields, recordListConfig: { version: 1, sort: [{ fieldId: "day", direction: "desc" }] } } };
}
function stored(entityFieldId: string, dateValue?: string, textValue?: string) { return { entityFieldId, dateValue: dateValue ? new Date(dateValue) : null, textValue: textValue ?? null, integerValue: null, decimalValue: null, booleanValue: null, jsonValue: null }; }
function records() {
  return ["synthetic-null", "synthetic-night"].map((id, index) => ({ id, displayName: id, entityTypeId: "synthetic_movements", createdAt: new Date("2026-12-02T17:00:00Z"), updatedAt: new Date("2026-12-03T20:00:00Z"), values: [stored("day", "2026-11-29T00:00:00Z"), stored("capture-original", index ? instant : undefined), stored("agenda", "2025-04-01T10:20:30.456Z"), stored("note", undefined, index ? "Captura nocturna sintética" : "Histórico sin captura")], outgoingRelations: [{ targetRecordId: "person-" + index, sourceFieldId: "person", targetRecord: { id: "person-" + index, entityTypeId: "synthetic_people", displayName: "Persona sintética " + (index + 1) } }, { targetRecordId: "cat-a", sourceFieldId: "categories", targetRecord: { id: "cat-a", entityTypeId: "synthetic_categories", displayName: "Categoría Alfa" } }, { targetRecordId: "cat-b", sourceFieldId: "categories", targetRecord: { id: "cat-b", entityTypeId: "synthetic_categories", displayName: "Categoría Beta" } }] }));
}
const input = { contractId: "synthetic_contract", entityTypeId: "synthetic_movements", userId: "synthetic_user", query: "consulta conservada", sort: { key: "createdAt", direction: "asc" } };
async function exported() {
  const result = await generateEntityExport(input); expect(result).not.toBeNull(); const book = new ExcelJS.Workbook(); await book.xlsx.load(result!.buffer as unknown as ExcelJS.Buffer); return { result: result!, book, sheet: book.worksheets[0] };
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("AUTH_SECRET", "synthetic-capture-round-trip-test-key"); mocks.authorized.mockResolvedValue(context()); mocks.ordered.mockResolvedValue({ ids: ["synthetic-night", "synthetic-null"] }); mocks.records.mockResolvedValue(records());
  mocks.views.mockResolvedValue([{ config: { captureTime: { fieldId: "capture-original", timeZone: "UTC" } } }]);
});
describe("entity list exports automatic captures as round-trip read-only columns", () => {
  it("keeps rows, old cells and configured field order while adding present/null capture in the Core zone", async () => {
    const { result, book, sheet } = await exported();
    if (process.env.ENTITY_EXPORT_EVIDENCE_DIR) { const dir = process.env.ENTITY_EXPORT_EVIDENCE_DIR; mkdirSync(dir, { recursive: true }); writeFileSync(dir + "/entity-list.xlsx", Buffer.from(result.buffer)); writeFileSync(dir + "/readback.json", JSON.stringify({ count: result.count, rows: sheet.getSheetValues(), capture: { sourceUtc: instant, corePresentationZone: "Europe/Madrid", workflowZoneUnchanged: "UTC" }, createdAtNotUsed: "2026-12-02T17:00:00.000Z" }, null, 2)); }
    expect(sheet.getRow(1).values).toEqual([undefined, "__record_id", "__record_updated_at", "Persona", "Jornada", "Instante original", "Observación", "Agenda", "Categorías", "Imagen"]);
    expect(sheet.getColumn(1).values).toEqual([undefined, "__record_id", "synthetic-night", "synthetic-null"]); expect(result.count).toBe(2);
    expect(sheet.getCell("D2").value).toBe("2026-11-29"); expect(sheet.getCell("E2").value).toContain("30-11-2026"); expect(sheet.getCell("E2").value).toContain("01:10:11"); expect(sheet.getCell("E2").value).toContain("Europe/Madrid (UTC+01:00)"); expect(sheet.getCell("E2").note).toContain(instant); expect(sheet.getCell("E3").value).toBe("");
    expect(sheet.getCell("C2").value).toBe("Persona sintética 2"); expect(sheet.getCell("F2").value).toBe("Captura nocturna sintética"); expect(sheet.getCell("G2").value).toBe("2025-04-01T10:20:30.456Z"); expect(sheet.getCell("H2").value).toBe("Categoría Alfa | Categoría Beta"); expect(sheet.getCell("E1").note).toContain("Sólo lectura");
    expect(book.worksheets).toHaveLength(2); expect(book.getWorksheet(ROUND_TRIP_SHEET)?.state).toBe("veryHidden"); expect(mocks.ordered).toHaveBeenCalledWith({ entityTypeId: input.entityTypeId, fields: context().entityType.fields, listFields: expect.any(Array), query: input.query, sort: input.sort, defaultConfig: context().entityType.recordListConfig });
    expect(mocks.records).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["synthetic-night", "synthetic-null"] }, entityTypeId: input.entityTypeId } })); expect(mocks.records.mock.calls[0][0]).not.toHaveProperty("take"); expect(mocks.records.mock.calls[0][0]).not.toHaveProperty("skip"); expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it.each([["UTC", "00:10:11"], ["Asia/Tokyo", "09:10:11"], [undefined, "00:10:11"]])("uses Core presentation zone %s without a fixed workflow zone", async (zone, time) => {
    const ctx = { ...context(), contract: { id: "synthetic_contract", presentationTimeZone: zone } }; mocks.authorized.mockResolvedValue(ctx); const { sheet } = await exported(); expect(sheet.getRow(1).values).toContain("Instante original"); expect(sheet.getCell("E2").value).toContain(time); expect(sheet.getCell("E2").value).toContain(zone ?? "UTC"); expect(sheet.getCell("E2").note).toContain(instant);
  });
  it("keeps unauthorized data out even when capture bindings mention a field absent from the authorized context", async () => {
    mocks.views.mockResolvedValue([{ config: { captureTime: { fieldId: "unavailable-field", timeZone: "UTC" } } }]); const { sheet } = await exported(); expect(sheet.getRow(1).values).not.toContain("unavailable-field"); expect(sheet.getRow(1).values).not.toContain("No activo"); expect(sheet.getRow(1).values).toContain("Imagen"); mocks.authorized.mockResolvedValue(null); mocks.records.mockClear(); mocks.ordered.mockClear(); await expect(generateEntityExport(input)).resolves.toBeNull(); expect(mocks.records).not.toHaveBeenCalled(); expect(mocks.ordered).not.toHaveBeenCalled();
  });
  it.each(["unchanged", "tampered", "empty"]) ("recognizes exported read-only capture without making it writable (%s)", async variant => {
    const { book, sheet } = await exported(); const ctx = await getEntityImportContext(input.contractId, input.entityTypeId, input.userId);
    expect(ctx?.importableFields.map(f => f.id)).not.toContain("capture-original");
    expect(ctx?.readOnlyFields.map(f => f.id)).toContain("capture-original");
    const captureIndex = (sheet.getRow(1).values as ExcelJS.CellValue[]).indexOf("Instante original"); expect(captureIndex).toBe(5);
    if (variant !== "unchanged") sheet.getCell(2, captureIndex).value = variant === "empty" ? null : "2099-01-01T00:00:00.000Z";
    const file = new File([await book.xlsx.writeBuffer()], "exported.xlsx");
    const rows = await parseExcelRows({ fields: ctx!.importableFields, readOnlyFields: ctx!.readOnlyFields, file, contractId: input.contractId, entityTypeId: input.entityTypeId });
    expect(rows).toHaveLength(2); expect(rows.every(row => !row.valuesByHeader.has("Instante original"))).toBe(true);
    const preview = await validateImportFile({ fields: ctx!.importableFields, readOnlyFields: ctx!.readOnlyFields, file, contractId: input.contractId, entityTypeId: input.entityTypeId, existingRecords: records() });
    expect(preview.errors).toEqual([]); expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("keeps the template/editable column selection unchanged and accepts the same rows after removing the non-importable column", async () => {
    const { book, sheet } = await exported(); const ctx = await getEntityImportContext(input.contractId, input.entityTypeId, input.userId); const template = new ExcelJS.Workbook(); await template.xlsx.load(await generateEntityTemplate({ entityName: ctx!.entityType.name, fields: ctx!.importableFields }) as unknown as ExcelJS.Buffer); expect(template.worksheets[0].getRow(1).values).toEqual([undefined, "Persona", "Jornada", "Observación", "Agenda", "Categorías"]);
    const captureIndex = (sheet.getRow(1).values as ExcelJS.CellValue[]).indexOf("Instante original"); expect(captureIndex).toBe(5); sheet.spliceColumns(captureIndex, 1); const file = new File([await book.xlsx.writeBuffer()], "editable.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }); const rows = await parseExcelRows({ fields: ctx!.importableFields, readOnlyFields: ctx!.readOnlyFields, file, contractId: input.contractId, entityTypeId: input.entityTypeId }); expect(rows.map(r => r.recordId)).toEqual(["synthetic-night", "synthetic-null"]); expect(rows.every(r => !r.valuesByHeader.has("Instante original"))).toBe(true); expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("imports permitted updates without including the automatic field in deletes or inserted values", async () => {
    const { book, sheet } = await exported(); sheet.getCell("F2").value = "Editada"; sheet.getCell("E2").value = "automatic-tamper";
    const file = new File([await book.xlsx.writeBuffer()], "editable.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const selected = context().entityType.fields.filter(f=>f.isActive);
    const currentContext=context();currentContext.entityType.fields=selected;mocks.authorized.mockResolvedValue(currentContext);
    mocks.records.mockImplementation(async ({ where }: { where: { entityType?: { id: string } } }) => {
      if (where.entityType) return records().flatMap(r => r.outgoingRelations.map(rel => rel.targetRecord)).filter(r => r.entityTypeId === where.entityType!.id).filter((r, i, all) => all.findIndex(x => x.id === r.id) === i);
      return records();
    });
    const tx = {
      entityType:{findFirst:vi.fn(async()=>currentContext.entityType)},
      appView: { findMany: mocks.views }, $queryRaw: vi.fn(async () => []), $executeRaw: vi.fn(async () => 2),
      entityField: { findMany: vi.fn(async () => selected.filter(f => f.type === "RELATION")) },
      entityValue: { findMany: vi.fn(async () => []), deleteMany: vi.fn(async () => ({ count: 1 })), createMany: vi.fn(async () => ({ count: 1 })) },
      entityRelation: { deleteMany: vi.fn(async () => ({ count: 1 })), createMany: vi.fn(async () => ({ count: 1 })) },
      entityRecord: { createMany: vi.fn(), findMany: mocks.records, updateMany: vi.fn(async () => ({ count: 1 })) }, auditEvent: { createMany: vi.fn() }, auditChange: { createMany: vi.fn() },
    };
    mocks.transaction.mockImplementation(async callback => callback(tx));
    await expect(importEntityRecords({ ...input, file })).resolves.toEqual({ importedCount: 2, createdCount: 0, updatedCount: 1 });
    expect(tx.entityRecord.createMany).not.toHaveBeenCalled();
    expect(tx.entityValue.deleteMany).toHaveBeenCalledWith({ where: { entityRecordId: "synthetic-night", entityFieldId: { in: ["note"] } } });
    const values = (tx.entityValue.createMany.mock.calls[0] as unknown as [{ data: { entityFieldId: string }[] }])[0].data;
    expect(values.length).toBeGreaterThan(0); expect(values.some(v => v.entityFieldId === "capture-original")).toBe(false);
    expect(tx.entityRelation.deleteMany).not.toHaveBeenCalled(); expect(tx.entityRelation.createMany).not.toHaveBeenCalled();
  });

});
