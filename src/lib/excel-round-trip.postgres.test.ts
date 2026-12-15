import ExcelJS from "exceljs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, type EntityFieldType } from "@prisma/client";
import { prisma } from "./prisma";
import { ROUND_TRIP_SHEET } from "./excel-round-trip";
import { generateEntityExport, getEntityImportContext, importEntityRecords, validateImportFile } from "./entity-import";

const suite = process.env.EXCEL_ROUND_TRIP_PG === "1" ? describe.sequential : describe.skip;
const prefix = `excel_round_trip_${randomUUID().slice(0, 8)}`;
const id = (suffix: string) => `${prefix}_${suffix}`;
let connected = false;

suite("Excel round-trip on disposable PostgreSQL", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || url.port !== "55437" || url.pathname !== "/opco_excel_round_trip") {
      throw new Error("DISPOSABLE_LOCAL_EXCEL_DATABASE_REQUIRED");
    }
    expect(await prisma.$queryRaw`SELECT current_database() AS database`).toEqual([{ database: "opco_excel_round_trip" }]);
    connected = true;
    await prisma.organization.create({ data: { id: id("org"), name: "Synthetic Excel round-trip", slug: id("org") } });
    await prisma.user.create({ data: { id: id("user"), email: `${prefix}@example.invalid`, passwordHash: "synthetic-no-login" } });
    await prisma.membership.create({ data: { userId: id("user"), organizationId: id("org"), role: "ADMIN" } });
    await prisma.contract.create({ data: { id: id("contract"), organizationId: id("org"), name: "Synthetic Excel", slug: id("contract"), code: id("contract") } });
  });

  afterAll(async () => {
    try {
      if (connected) {
        await prisma.auditEvent.deleteMany({ where: { contractId: id("contract") } });
        await prisma.organization.deleteMany({ where: { id: id("org") } });
        await prisma.user.deleteMany({ where: { id: id("user") } });
        expect(await prisma.organization.count({ where: { id: id("org") } })).toBe(0);
        expect(await prisma.entityRecord.count({ where: { id: { startsWith: prefix } } })).toBe(0);
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  async function fixture(amountType: "DECIMAL" | "MONEY" = "DECIMAL") {
    const entityId = id(randomUUID());
    await prisma.entityType.create({ data: { id: entityId, contractId: id("contract"), name: `Synthetic fields ${entityId}`, slug: entityId } });
    const fields = [
      { id: `${entityId}_name`, key: "name", name: "Nombre", type: "TEXT" as const, sortOrder: 0, config: { display: { primary: true } } },
      { id: `${entityId}_amount`, key: "amount", name: "Monto", type: amountType, sortOrder: 1, config: {} },
      { id: `${entityId}_calculated`, key: "calculated", name: "Calculado", type: "INTEGER" as const, sortOrder: 2, config: { excel: { access: "CALCULATED" } } },
    ];
    await prisma.entityField.createMany({ data: fields.map(field => ({ ...field, entityTypeId: entityId })) });
    const recordId = `${entityId}_record`;
    await prisma.entityRecord.create({ data: { id: recordId, entityTypeId: entityId, displayName: "Original" } });
    await prisma.entityValue.createMany({ data: [
      { entityRecordId: recordId, entityFieldId: fields[0].id, textValue: "Original" },
      { entityRecordId: recordId, entityFieldId: fields[1].id, decimalValue: new Prisma.Decimal("123.4567") },
      { entityRecordId: recordId, entityFieldId: fields[2].id, integerValue: 42 },
    ] });
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: entityId, userId: id("user") });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported!.buffer as never);
    const file = async () => new File([await workbook.xlsx.writeBuffer()], "synthetic.xlsx");
    const run = async () => importEntityRecords({ contractId: id("contract"), entityTypeId: entityId, userId: id("user"), file: await file() });
    const read = () => prisma.entityRecord.findUniqueOrThrow({ where: { id: recordId }, include: { values: { orderBy: { entityFieldId: "asc" } }, outgoingRelations: true } });
    return { entityId, fields, recordId, workbook, file, run, read };
  }

  async function preview(entityId: string, file: File) {
    const context = await getEntityImportContext(id("contract"), entityId, id("user"));
    return validateImportFile({ contractId: id("contract"), entityTypeId: entityId,
      fields: context!.importableFields, readOnlyFields: context!.readOnlyFields, file });
  }

  it.each([false, true])("preview and persistence agree on mixed create/update/unchanged/error rows (invalid: %s)", async invalid => {
    const f = await fixture();
    const editableId = `${f.entityId}_editable`;
    await prisma.entityRecord.create({ data: { id: editableId, entityTypeId: f.entityId, displayName: "Editable",
      values: { create: [
        { entityFieldId: f.fields[0].id, textValue: "Editable" },
        { entityFieldId: f.fields[1].id, decimalValue: new Prisma.Decimal("20.5") },
        { entityFieldId: f.fields[2].id, integerValue: 42 },
      ] } } });
    const before = await prisma.entityRecord.findMany({ where: { entityTypeId: f.entityId }, orderBy: { id: "asc" }, include: { values: { orderBy: { entityFieldId: "asc" } } } });
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
    await f.workbook.xlsx.load(exported!.buffer as never);
    const sheet = f.workbook.worksheets[0];
    sheet.eachRow(row => { if (row.getCell(1).value === editableId) { row.getCell(3).value = "Edited"; row.getCell(4).value = "21.25"; } });
    sheet.addRow(["", "", "New", "3.5", 999]);
    if (invalid) sheet.addRow(["", "", "Invalid", "not-a-number", ""]);
    const result = await preview(f.entityId, await f.file());
    expect(result).toMatchObject({ success: !invalid, rowsRead: invalid ? 4 : 3,
      validRows: 3, createRows: 1, updateRows: 1, unchangedRows: 1, errorRows: invalid ? 1 : 0, changeCount: 2 });
    if (invalid) {
      await expect(f.run()).rejects.toThrow("Corrige los errores");
      expect(await prisma.entityRecord.findMany({ where: { entityTypeId: f.entityId }, orderBy: { id: "asc" }, include: { values: { orderBy: { entityFieldId: "asc" } } } })).toEqual(before);
      expect(await prisma.auditEvent.count({ where: { entityTypeId: f.entityId } })).toBe(0);
    } else {
      expect(await f.run()).toEqual({ createdCount: result.createRows, updatedCount: result.updateRows, importedCount: result.validRows });
      const after = await prisma.entityRecord.findMany({ where: { entityTypeId: f.entityId }, orderBy: { id: "asc" }, include: { values: { orderBy: { entityFieldId: "asc" } } } });
      expect(after).toHaveLength(3);
      expect(after.find(row => row.id === f.recordId)).toEqual(before.find(row => row.id === f.recordId));
      expect(after.find(row => row.id === editableId)!.values.filter(value => ![f.fields[0].id, f.fields[1].id].includes(value.entityFieldId))).toEqual(before.find(row => row.id === editableId)!.values.filter(value => ![f.fields[0].id, f.fields[1].id].includes(value.entityFieldId)));
      expect(await prisma.auditEvent.count({ where: { entityTypeId: f.entityId } })).toBe(2);
      expect(await prisma.auditChange.count({ where: { auditEvent: { entityTypeId: f.entityId } } })).toBe(4);
      const fresh = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
      await f.workbook.xlsx.load(fresh!.buffer as never);
      expect(await preview(f.entityId, await f.file())).toMatchObject({ createRows: 0, updateRows: 0, unchangedRows: 3 });
      expect((await f.run())?.updatedCount).toBe(0);
      expect(await prisma.auditEvent.count({ where: { entityTypeId: f.entityId } })).toBe(2);
    }
  });

  it("an untouched export preserves record versions, EAV IDs, values and audit counts", async () => {
    const f = await fixture();
    const before = await f.read();
    expect(await preview(f.entityId, await f.file())).toMatchObject({ createRows: 0, updateRows: 0, unchangedRows: 1, rowsRead: 1 });
    expect(await f.run()).toEqual({ createdCount: 0, updatedCount: 0, importedCount: 1 });
    expect(await f.read()).toEqual(before);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(0);
  });

  it("updates only one editable value, preserves calculated values/IDs and becomes a no-op after re-export", async () => {
    const f = await fixture();
    const before = await f.read();
    f.workbook.worksheets[0].getCell("C2").value = "Editado";
    f.workbook.worksheets[0].getCell("E2").value = 999;
    expect(await f.run()).toEqual({ createdCount: 0, updatedCount: 1, importedCount: 1 });
    const after = await f.read();
    expect(after.displayName).toBe("Editado");
    expect(after.values.filter(value => value.entityFieldId !== f.fields[0].id)).toEqual(before.values.filter(value => value.entityFieldId !== f.fields[0].id));
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await prisma.entityRecord.count({ where: { entityTypeId: f.entityId } })).toBe(1);
    expect(await prisma.auditChange.count({ where: { auditEvent: { entityRecordId: f.recordId } } })).toBe(1);
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
    await f.workbook.xlsx.load(exported!.buffer as never);
    expect((await f.run())?.updatedCount).toBe(0);
    expect(await f.read()).toEqual(after);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(1);
  });

  it("rejects stale versions and value changes made without bumping updatedAt", async () => {
    const f = await fixture();
    await prisma.entityValue.updateMany({ where: { entityRecordId: f.recordId, entityFieldId: f.fields[1].id }, data: { decimalValue: 987 } });
    const concurrent = await f.read();
    f.workbook.worksheets[0].getCell("C2").value = "Stale";
    expect(await preview(f.entityId, await f.file())).toMatchObject({ success: false, updateRows: 0, unchangedRows: 0, errorRows: 1 });
    await expect(f.run()).rejects.toThrow("Corrige los errores");
    expect(await f.read()).toEqual(concurrent);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(0);
  });

  it("permits only one of two concurrent imports of the same exported version", async () => {
    const f = await fixture();
    f.workbook.worksheets[0].getCell("C2").value = "Primero";
    const first = await f.file();
    f.workbook.worksheets[0].getCell("C2").value = "Segundo";
    const second = await f.file();
    const results = await Promise.allSettled([first, second].map(file => importEntityRecords({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user"), file })));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    expect(["Primero", "Segundo"]).toContain((await f.read()).displayName);
    expect(await prisma.entityRecord.count({ where: { entityTypeId: f.entityId } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(1);
  });

  it("prevents duplicate unique values across competing traditional-template creates", async () => {
    const f = await fixture();
    await prisma.entityField.update({ where: { id: f.fields[0].id }, data: { isUnique: true } });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Plantilla");
    sheet.addRow(["Nombre", "Monto"]);
    sheet.addRow(["Unique New", "1.25"]);
    const file = new File([await workbook.xlsx.writeBuffer()], "traditional.xlsx");
    const results = await Promise.allSettled([1, 2].map(() => importEntityRecords({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user"), file })));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    expect(await prisma.entityRecord.count({ where: { entityTypeId: f.entityId } })).toBe(2);
    expect(await prisma.entityValue.count({ where: { entityFieldId: f.fields[0].id, textValue: "Unique New" } })).toBe(1);
  });

  it("preserves origin/main integer replacement semantics with an inactive archived source", async () => {
    const f = await fixture();
    const source = `${f.entityId}_old`;
    const target = `${f.entityId}_integer`;
    await prisma.entityField.create({ data: { id: source, entityTypeId: f.entityId, key: "old_quantity", name: "Cantidad histórica", type: "TEXT", isActive: false } });
    await prisma.entityField.create({ data: { id: target, entityTypeId: f.entityId, key: "quantity", name: "Cantidad actual", type: "INTEGER", required: true, sortOrder: 4, config: { integerReplacement: { version: 1, sourceFieldId: source } } } });
    await prisma.entityValue.createMany({ data: [{ entityRecordId: f.recordId, entityFieldId: source, textValue: "500" }, { entityRecordId: f.recordId, entityFieldId: target, integerValue: 60 }] });
    const before = await f.read();
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
    await f.workbook.xlsx.load(exported!.buffer as never);
    expect((await f.run())?.updatedCount).toBe(0);
    const headers = f.workbook.worksheets[0].getRow(1).values as string[];
    f.workbook.worksheets[0].getCell(2, headers.indexOf("Cantidad actual")).value = 70;
    expect((await f.run())?.updatedCount).toBe(1);
    const after = await f.read();
    expect(after.values.find(value => value.entityFieldId === source)).toEqual(before.values.find(value => value.entityFieldId === source));
    expect(after.values.find(value => value.entityFieldId === target)?.integerValue).toBe(70);
  });

  it.each(["DECIMAL", "MONEY"] as const)("refuses silent storage rounding for %s edits", async type => {
    const f = await fixture(type);
    expect(await prisma.$queryRaw`SELECT numeric_precision AS "precision", numeric_scale AS "scale" FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'EntityValue' AND column_name = 'decimalValue'`).toEqual([{ precision: 20, scale: 6 }]);
    const before = await f.read();
    f.workbook.worksheets[0].getCell("D2").value = "1.1234567";
    await expect(f.run()).rejects.toThrow();
    expect(await f.read()).toEqual(before);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(0);
  });

  it("round trips and edits the full advertised 5000-row envelope", async () => {
    const f = await fixture();
    const records = Array.from({ length: 4999 }, (_, index) => ({ id: `${f.entityId}_bulk_${index}`, entityTypeId: f.entityId, displayName: `Synthetic ${index}` }));
    await prisma.entityRecord.createMany({ data: records });
    await prisma.entityValue.createMany({ data: records.map(record => ({ entityRecordId: record.id, entityFieldId: f.fields[0].id, textValue: record.displayName })) });
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
    expect(exported?.count).toBe(5000);
    expect(exported!.buffer.byteLength).toBeLessThanOrEqual(5 * 1024 * 1024);
    await f.workbook.xlsx.load(exported!.buffer as never);
    expect((await f.run())?.updatedCount).toBe(0);
    for (let row = 2; row <= 5001; row++) f.workbook.worksheets[0].getCell(row, 3).value = `Edited ${row}`;
    expect(await f.run()).toEqual({ createdCount: 0, updatedCount: 5000, importedCount: 5000 });
    expect(await prisma.entityRecord.count({ where: { entityTypeId: f.entityId } })).toBe(5000);
    expect(await prisma.auditEvent.count({ where: { entityTypeId: f.entityId } })).toBe(5000);
  }, 90000);

  const officeIt = process.env.EXCEL_ROUND_TRIP_LO === "1" ? it : it.skip;
  officeIt.each(["save", "edit", "sort", "filter", "paste", "new-sort"])("survives real LibreOffice %s", async operation => {
    const f = await fixture();
    const secondId = `${f.entityId}_second`;
    await prisma.entityRecord.create({ data: { id: secondId, entityTypeId: f.entityId, displayName: "Second" } });
    await prisma.entityValue.createMany({ data: [
      { entityRecordId: secondId, entityFieldId: f.fields[0].id, textValue: "Second" },
      { entityRecordId: secondId, entityFieldId: f.fields[1].id, decimalValue: new Prisma.Decimal("123.4567") },
      { entityRecordId: secondId, entityFieldId: f.fields[2].id, integerValue: 42 },
    ] });
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
    const before = await prisma.entityRecord.findMany({ where: { entityTypeId: f.entityId }, include: { values: { orderBy: { entityFieldId: "asc" } } }, orderBy: { id: "asc" } });
    const directory = await mkdtemp(join(tmpdir(), "opco-office-synthetic-"));
    try {
      const source = join(directory, "source.xlsx"), destination = join(directory, "saved.xlsx");
      await writeFile(source, Buffer.from(exported!.buffer));
      const { stdout } = await promisify(execFile)(process.env.EXCEL_OFFICE_PYTHON ?? "python3", ["scripts/test-excel-libreoffice.py", source, destination, operation], { timeout: 45000 });
      const office = JSON.parse(stdout) as { names: string[]; hiddenRows: number };
      if (["sort", "new-sort"].includes(operation)) expect(office.names).toEqual([...office.names].sort());
      if (operation === "filter") expect(office.hiddenRows).toBeGreaterThan(0);
      const result = await importEntityRecords({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user"), file: new File([await readFile(destination)], "office.xlsx") });
      expect(result?.createdCount).toBe(operation === "new-sort" ? 1 : 0);
      expect(result?.updatedCount).toBe(["edit", "paste"].includes(operation) ? 1 : 0);
      expect(await prisma.entityRecord.count({ where: { entityTypeId: f.entityId } })).toBe(operation === "new-sort" ? 3 : 2);
      const after = await prisma.entityRecord.findMany({ where: { entityTypeId: f.entityId }, include: { values: { orderBy: { entityFieldId: "asc" } } }, orderBy: { id: "asc" } });
      if (["save", "sort", "filter"].includes(operation)) expect(after).toEqual(before);
      for (const record of before) {
        expect(after.find(current => current.id === record.id)?.values.find(value => value.entityFieldId === f.fields[2].id)).toEqual(record.values.find(value => value.entityFieldId === f.fields[2].id));
      }
      expect(await prisma.auditEvent.count({ where: { entityTypeId: f.entityId } })).toBe(["edit", "paste", "new-sort"].includes(operation) ? 1 : 0);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 60000);

  officeIt("preserves all 17 field types, Unicode, CRLF, historical labels and chunked signatures in real LibreOffice", async () => {
    const f = await fixture();
    const targetEntity = `${f.entityId}_targets`;
    await prisma.entityType.create({ data: { id: targetEntity, contractId: id("contract"), name: targetEntity, slug: targetEntity } });
    await prisma.entityRecord.createMany({ data: [1, 2].map(i => ({ id: `${targetEntity}_${i}`, entityTypeId: targetEntity, displayName: "Nombre | ambiguo" })) });
    const extra: Array<{ key: string; type: EntityFieldType; config?: Prisma.InputJsonValue; value: Partial<Prisma.EntityValueCreateManyInput> }> = [
      { key: "long", type: "TEXTAREA", value: { textValue: "🌎".repeat(7000) + "\r\n" + "🌎".repeat(7000) + "\r\n_x0041_ final" } },
      { key: "email", type: "EMAIL", value: { textValue: "synthetic@example.invalid" } },
      { key: "phone", type: "PHONE", value: { textValue: "+56 9 1234 5678" } },
      { key: "url", type: "URL", value: { textValue: "https://example.invalid/path" } },
      { key: "money", type: "MONEY", value: { decimalValue: new Prisma.Decimal("1.123456") } },
      { key: "boolean", type: "BOOLEAN", value: { booleanValue: false } },
      { key: "date", type: "DATE", value: { dateValue: new Date("2026-12-14T00:00:00.000Z") } },
      { key: "datetime", type: "DATETIME", value: { dateValue: new Date("2026-12-14T15:02:03.123Z") } },
      { key: "time", type: "TIME", value: { textValue: "23:59" } },
      { key: "select", type: "SELECT", value: { textValue: "old" } },
      { key: "multi", type: "MULTISELECT", value: { jsonValue: ["old"] } },
      { key: "relation", type: "RELATION", config: { targetEntityTypeId: targetEntity, relationKind: "MANY" }, value: {} },
      { key: "file", type: "FILE", value: { jsonValue: { reference: "synthetic-file" } } },
      { key: "image", type: "IMAGE", value: { jsonValue: { reference: "synthetic-image" } } },
    ];
    for (const [index, item] of extra.entries()) {
      const fieldId = `${f.entityId}_${item.key}`;
      await prisma.entityField.create({ data: { id: fieldId, entityTypeId: f.entityId, key: item.key, name: item.key, type: item.type, multiple: item.type === "RELATION", sortOrder: index + 3, config: item.config ?? {} } });
      if (item.type === "RELATION") await prisma.entityRelation.createMany({ data: [1, 2].map(i => ({ sourceRecordId: f.recordId, sourceFieldId: fieldId, targetRecordId: `${targetEntity}_${i}` })) });
      else await prisma.entityValue.create({ data: { entityRecordId: f.recordId, entityFieldId: fieldId, ...item.value } });
      if (["SELECT", "MULTISELECT"].includes(item.type)) await prisma.fieldOption.create({ data: { entityFieldId: fieldId, label: "Histórico; α", value: "old", isActive: false } });
    }
    expect(new Set([...f.fields.map(field => field.type), ...extra.map(field => field.type)]).size).toBe(17);
    const before = await f.read();
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") });
    const directory = await mkdtemp(join(tmpdir(), "opco-office-synthetic-"));
    try {
      const source = join(directory, "source.xlsx"), destination = join(directory, "saved.xlsx");
      await writeFile(source, Buffer.from(exported!.buffer));
      await promisify(execFile)(process.env.EXCEL_OFFICE_PYTHON ?? "python3", ["scripts/test-excel-libreoffice.py", source, destination, "save"], { timeout: 45000 });
      const saved = await readFile(destination);
      const result = await importEntityRecords({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user"), file: new File([saved], "mixed-office.xlsx") });
      expect(result).toEqual({ createdCount: 0, updatedCount: 0, importedCount: 1 });
      expect(await f.read()).toEqual(before);
      expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(0);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 60000);

  it.each(["🌎".repeat(14000), "control\u0001value"])("refuses text known to be changed by office transport before emitting an export", async text => {
    const f = await fixture();
    await prisma.entityValue.updateMany({ where: { entityRecordId: f.recordId, entityFieldId: f.fields[0].id }, data: { textValue: text } });
    const before = await f.read();
    await expect(generateEntityExport({ contractId: id("contract"), entityTypeId: f.entityId, userId: id("user") })).rejects.toThrow(/16.300|control/);
    expect(await f.read()).toEqual(before);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(0);
  });

  it("rejects missing signed metadata instead of downgrading to a legacy update", async () => {
    const f = await fixture();
    await prisma.entityValue.updateMany({ where: { entityRecordId: f.recordId, entityFieldId: f.fields[1].id }, data: { decimalValue: 987 } });
    const concurrent = await f.read();
    f.workbook.removeWorksheet(ROUND_TRIP_SHEET);
    f.workbook.worksheets[0].getCell("C2").value = "Stale without metadata";
    await expect(f.run()).rejects.toThrow();
    expect(await f.read()).toEqual(concurrent);
    expect(await prisma.auditEvent.count({ where: { entityRecordId: f.recordId } })).toBe(0);
  });

  it("rejects duplicated IDs atomically", async () => {
    const f = await fixture();
    const before = await f.read();
    f.workbook.worksheets[0].getCell("C2").value = "No debe guardarse";
    f.workbook.worksheets[0].addRow((f.workbook.worksheets[0].getRow(2).values as unknown[]).slice(1));
    await expect(f.run()).rejects.toThrow("duplicado");
    expect(await f.read()).toEqual(before);
    expect(await prisma.entityRecord.count({ where: { entityTypeId: f.entityId } })).toBe(1);
  });
});
