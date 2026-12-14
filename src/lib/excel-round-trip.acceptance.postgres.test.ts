/** Reproducible, synthetic acceptance files. Never point this at an application database. */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, type EntityFieldType } from "@prisma/client";
import { prisma } from "./prisma";
import { encodeExcelText } from "./excel-round-trip";
import { generateEntityExport, generateEntityTemplate, getEntityImportContext, importEntityRecords } from "./entity-import";

const enabled = process.env.EXCEL_ACCEPTANCE_GENERATE === "1" || !!process.env.EXCEL_ACCEPTANCE_REVIEW_FILE;
const suite = enabled ? describe.sequential : describe.skip;
const prefix = "excel_acceptance_v1_";
const id = (key: string) => prefix + key;
const timestamp = new Date("2026-12-14T15:00:00.000Z");
// Deliberately public, solely for fictitious fixtures. Never configure a deployed application with it.
const publicKey = "opco-public-excel-acceptance-only-v1";
const args = (entity = "retiros") => ({ contractId: id("contract"), entityTypeId: id(entity), userId: id("user") });
let connected = false;
async function clean() {
  await prisma.auditEvent.deleteMany({ where: { contractId: id("contract") } });
  await prisma.entityRelation.deleteMany({ where: { sourceRecord: { entityType: { contractId: id("contract") } } } });
  await prisma.organization.deleteMany({ where: { id: id("org"), name: "EXCEL ACCEPTANCE — FICTION ONLY" } });
  await prisma.user.deleteMany({ where: { id: id("user"), email: "excel-acceptance@example.invalid" } });
}
async function field(entity: string, key: string, name: string, type: EntityFieldType, order: number, config: Prisma.InputJsonValue = {}) {
  return prisma.entityField.create({ data: { id: id(`${entity}_${key}`), entityTypeId: id(entity), key, name, type, sortOrder: order, config } });
}
async function baseline() {
  await clean();
  await prisma.organization.create({ data: { id: id("org"), name: "EXCEL ACCEPTANCE — FICTION ONLY", slug: id("org") } });
  await prisma.user.create({ data: { id: id("user"), email: "excel-acceptance@example.invalid", passwordHash: "no-login-fictitious-user" } });
  await prisma.membership.create({ data: { organizationId: id("org"), userId: id("user"), role: "ADMIN" } });
  await prisma.contract.create({ data: { id: id("contract"), organizationId: id("org"), code: "FAKE-EXCEL", slug: id("contract"), name: "Contrato ficticio de aceptación", presentationTimeZone: "America/Santiago" } });
  for (const [key, name, nature] of [["personas", "Personas ficticias", "MASTER"], ["retiros", "Retiro de Colaciones", "TRANSACTION"], ["tipos", "Todos los tipos", "REFERENCE"]] as const) {
    await prisma.entityType.create({ data: { id: id(key), contractId: id("contract"), slug: key, name, nature } });
  }
  await field("personas", "nombre", "Nombre", "TEXT", 0, { display: { primary: true } });
  const names = ["Ana Ejemplo", "Bruno Ficticio", "Carla Demostración", "Diego Prueba"];
  for (const [n, name] of names.entries()) {
    await prisma.entityRecord.create({ data: { id: id(`persona_${n}`), entityTypeId: id("personas"), displayName: name, createdAt: timestamp, updatedAt: timestamp,
      values: { create: { entityFieldId: id("personas_nombre"), textValue: name } } } });
  }
  await field("retiros", "persona", "Persona", "RELATION", 0, { targetEntityTypeId: id("personas"), relationKind: "ONE", display: { primary: true } });
  await field("retiros", "fecha", "Fecha", "DATE", 1, { display: { showInList: true } });
  await field("retiros", "cantidad", "Cantidad", "INTEGER", 2, { integerReplacement: { version: 1, sourceFieldId: id("retiros_historica") } });
  await prisma.entityField.update({ where: { id: id("retiros_cantidad") }, data: { required: true } });
  await field("retiros", "historica", "Cantidad histórica", "TEXT", 3);
  await prisma.entityField.update({ where: { id: id("retiros_historica") }, data: { isActive: false } });
  await field("retiros", "estado", "Estado", "SELECT", 4);
  await prisma.fieldOption.createMany({ data: ["Retirado", "Pendiente"].map((label, n) => ({ id: id(`estado_${n}`), entityFieldId: id("retiros_estado"), label, value: n ? "pending" : "collected", sortOrder: n })) });
  await field("retiros", "observacion", "Observación", "TEXTAREA", 5);
  await field("retiros", "hora", "Hora", "TIME", 6);
  await field("retiros", "llevar", "Para llevar", "BOOLEAN", 7);
  await field("retiros", "captura", "Captura automática", "DATETIME", 8, { display: { showInList: true } });
  await field("retiros", "total", "Total calculado", "MONEY", 9, { excel: { access: "CALCULATED" } });
  await field("retiros", "referencia", "Referencia de solo lectura", "TEXT", 10, { excel: { access: "READ_ONLY" } });
  await prisma.appView.create({ data: { id: id("view"), contractId: id("contract"), name: "Retiro ficticio", slug: "retiro-ficticio", type: "WORKFLOW", config: {
    workflowKey: "state-update", sourceEntityTypeId: id("personas"), targetEntityTypeId: id("retiros"), subjectFieldId: id("retiros_persona"),
    stateFields: [{ fieldId: id("retiros_estado"), required: true }], dateFieldId: id("retiros_fecha"), extraFieldIds: [id("retiros_cantidad"), id("retiros_observacion"), id("retiros_hora"), id("retiros_llevar")],
    uniqueness: { mode: "subject-date" }, historyMode: "update-current", captureTime: { fieldId: id("retiros_captura"), timeZone: "America/Santiago" },
  } } });
  await prisma.entityType.update({ where: { id: id("retiros") }, data: { recordListConfig: { version: 1, sort: [{ fieldId: id("retiros_fecha"), direction: "desc" }, { fieldId: id("retiros_captura"), direction: "desc" }] } } });
  for (let n = 0; n < 4; n++) {
    await prisma.entityRecord.create({ data: { id: id(`retiro_${n}`), entityTypeId: id("retiros"), displayName: names[n], createdAt: new Date(timestamp.getTime() + n * 1000), updatedAt: timestamp,
      values: { create: [
        { entityFieldId: id("retiros_fecha"), dateValue: new Date(n === 3 ? "2026-12-13T00:00:00Z" : "2026-12-14T00:00:00Z") },
        { entityFieldId: id("retiros_cantidad"), integerValue: n + 1 }, { entityFieldId: id("retiros_historica"), textValue: "histórico intacto" },
        { entityFieldId: id("retiros_estado"), textValue: "collected" }, { entityFieldId: id("retiros_observacion"), textValue: n ? "" : "Sin sal 🌎\r\n_x0041_ literal" },
        { entityFieldId: id("retiros_hora"), textValue: "12:30" }, { entityFieldId: id("retiros_llevar"), booleanValue: n % 2 === 0 },
        { entityFieldId: id("retiros_captura"), dateValue: new Date(timestamp.getTime() + n * 60000) },
        { entityFieldId: id("retiros_total"), decimalValue: new Prisma.Decimal("1500.25") }, { entityFieldId: id("retiros_referencia"), textValue: `FAKE-${n}` },
      ] }, outgoingRelations: { create: { sourceFieldId: id("retiros_persona"), targetRecordId: id(`persona_${n}`) } } } });
  }
  const mixed: Array<[EntityFieldType, Partial<Prisma.EntityValueCreateManyInput>]> = [
    ["TEXT", { textValue: "Tipos ficticios 🌎" }], ["TEXTAREA", { textValue: "Línea uno\r\nLínea dos _x0041_" }], ["INTEGER", { integerValue: 0 }],
    ["DECIMAL", { decimalValue: new Prisma.Decimal("12.123456") }], ["MONEY", { decimalValue: new Prisma.Decimal("999.99") }], ["BOOLEAN", { booleanValue: false }],
    ["DATE", { dateValue: new Date("2026-09-06T00:00:00Z") }], ["DATETIME", { dateValue: new Date("2026-09-06T04:30:00.123Z") }], ["TIME", { textValue: "00:30" }],
    ["SELECT", { textValue: "active" }], ["MULTISELECT", { jsonValue: ["active"] }], ["EMAIL", { textValue: "persona@example.invalid" }],
    ["PHONE", { textValue: "+56 9 0000 0000" }], ["URL", { textValue: "https://example.invalid/ficticio" }],
    ["FILE", { jsonValue: { reference: "fictitious-file-no-download" } }], ["IMAGE", { jsonValue: { reference: "fictitious-image-no-download" } }], ["RELATION", {}],
  ];
  await prisma.entityRecord.create({ data: { id: id("mixed"), entityTypeId: id("tipos"), displayName: "Tipos ficticios 🌎", createdAt: timestamp, updatedAt: timestamp } });
  for (const [n, [type, value]] of mixed.entries()) {
    const key = type.toLowerCase();
    await field("tipos", key, type, type, n, type === "RELATION" ? { targetEntityTypeId: id("personas"), relationKind: "ONE" } : type === "TEXT" ? { display: { primary: true } } : {});
    if (type === "RELATION") await prisma.entityRelation.create({ data: { sourceRecordId: id("mixed"), sourceFieldId: id("tipos_relation"), targetRecordId: id("persona_0") } });
    else await prisma.entityValue.create({ data: { entityRecordId: id("mixed"), entityFieldId: id(`tipos_${key}`), ...value } });
    if (["SELECT", "MULTISELECT"].includes(type)) await prisma.fieldOption.create({ data: { id: id(`option_${key}`), entityFieldId: id(`tipos_${key}`), label: "Opción activa", value: "active" } });
  }
  await field("tipos", "empty", "Vacío", "TEXT", 17);
}
async function snapshot() {
  return prisma.entityRecord.findMany({ where: { entityType: { contractId: id("contract") } }, orderBy: { id: "asc" }, include: { values: { orderBy: { entityFieldId: "asc" } }, outgoingRelations: { orderBy: { targetRecordId: "asc" } } } });
}
async function workbook(buffer: Uint8Array) { const book = new ExcelJS.Workbook(); await book.xlsx.load(buffer as never); return book; }
async function serialize(book: ExcelJS.Workbook) {
  // ExcelJS does not re-escape literal ST_Xstring sequences when re-saving parsed cells.
  // Use the exporter's transport encoding; native Excel/LibreOffice handle this themselves.
  book.worksheets[0].eachRow(row => row.eachCell(cell => {
    if (typeof cell.value === "string") cell.value = encodeExcelText(cell.value);
  }));
  return Buffer.from(await book.xlsx.writeBuffer());
}
function change(book: ExcelJS.Workbook, header: string, value: string | number) {
  const sheet = book.worksheets[0]; const headers = sheet.getRow(1).values as string[];
  expect(headers).toContain(header); sheet.getCell(2, headers.indexOf(header)).value = value;
}

suite("fictitious native Excel acceptance kit", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || url.port !== "55437" || url.pathname !== "/opco_excel_round_trip" || process.env.AUTH_SECRET !== publicKey) throw new Error("SYNTHETIC_ACCEPTANCE_DATABASE_AND_PUBLIC_KEY_REQUIRED");
    connected = true; await baseline();
  });
  afterAll(async () => { try { if (connected) { await clean(); expect(await prisma.entityRecord.count({ where: { id: { startsWith: prefix } } })).toBe(0); } } finally { await prisma.$disconnect(); } });

  it("generates signed files through production exporters and verifies every scenario", async () => {
    if (process.env.EXCEL_ACCEPTANCE_REVIEW_FILE) {
      const scenario = process.env.EXCEL_ACCEPTANCE_CASE ?? "base";
      if (!["base", "editables", "readonly", "concurrencia", "tipos", "plantilla"].includes(scenario)) throw new Error("UNKNOWN_ACCEPTANCE_CASE");
      const before = await snapshot();
      if (scenario === "concurrencia") await prisma.entityRecord.update({ where: { id: id("retiro_2") }, data: { updatedAt: new Date("2026-12-15T00:00:00Z") } });
      const concurrent = await snapshot();
      const file = new File([await readFile(resolve(process.env.EXCEL_ACCEPTANCE_REVIEW_FILE))], "native-excel.xlsx");
      const run = () => importEntityRecords({ ...args(scenario === "tipos" ? "tipos" : scenario === "plantilla" ? "personas" : "retiros"), file });
      if (scenario === "concurrencia") { await expect(run()).rejects.toThrow(); expect(await snapshot()).toEqual(concurrent); }
      else {
        expect(await run()).toMatchObject({ createdCount: scenario === "plantilla" ? 1 : 0, updatedCount: scenario === "editables" ? 1 : 0 });
        if (["base", "readonly", "tipos"].includes(scenario)) {
          expect(await snapshot()).toEqual(before);
          expect(await prisma.auditEvent.count({ where: { contractId: id("contract") } })).toBe(0);
        }
        if (scenario === "editables") {
          const after = await snapshot(); expect(after).toHaveLength(before.length);
          for (const old of before) {
            const current = after.find(record => record.id === old.id)!;
            if (old.id !== id("retiro_2")) expect(current).toEqual(old);
            else {
              expect(current.outgoingRelations).toEqual(old.outgoingRelations);
              const edited = [id("retiros_cantidad"), id("retiros_observacion")];
              expect(current.values.filter(v => !edited.includes(v.entityFieldId))).toEqual(old.values.filter(v => !edited.includes(v.entityFieldId)));
              expect(current.values.find(v => v.entityFieldId === edited[0])?.integerValue).toBe(7);
              expect(current.values.find(v => v.entityFieldId === edited[1])?.textValue).toBe("Editado en aceptación");
            }
          }
          expect(await prisma.auditChange.count({ where: { auditEvent: { contractId: id("contract") } } })).toBe(2);
        }
      }
      return;
    }
    const output = resolve("artifacts/excel-acceptance"); await mkdir(output, { recursive: true });
    const exported = await generateEntityExport(args()); expect(exported!.count).toBe(4);
    const base = Buffer.from(exported!.buffer); const book = await workbook(base);
    expect([2, 3, 4, 5].map(row => book.worksheets[0].getCell(row, 1).value)).toEqual([2, 1, 0, 3].map(n => id(`retiro_${n}`)));
    const edit = await workbook(base); change(edit, "Cantidad", 7); change(edit, "Observación", "Editado en aceptación");
    const readonly = await workbook(base); change(readonly, "Captura automática", "2099-01-01T00:00:00.000Z"); change(readonly, "Total calculado", 999999); change(readonly, "Referencia de solo lectura", "NO PERSISTIR");
    const types = await generateEntityExport(args("tipos"));
    const templateContext = await getEntityImportContext(id("contract"), id("personas"), id("user"));
    const template = await generateEntityTemplate({ entityName: templateContext!.entityType.name, fields: templateContext!.importableFields }); const templateBook = await workbook(Buffer.from(template as never)); templateBook.worksheets[0].getCell("A2").value = "Elena Plantilla Ficticia";
    const files = new Map<string, Buffer>([
      ["01-retiro-colaciones-base.xlsx", base], ["02-retiro-colaciones-editables.xlsx", await serialize(edit)],
      ["03-retiro-colaciones-solo-lectura.xlsx", await serialize(readonly)], ["04-retiro-colaciones-concurrencia.xlsx", base],
      ["05-todos-los-tipos.xlsx", Buffer.from(types!.buffer)], ["06-plantilla-personas.xlsx", await serialize(templateBook)],
    ]);
    const before = await snapshot();
    for (const name of ["01-retiro-colaciones-base.xlsx", "03-retiro-colaciones-solo-lectura.xlsx", "05-todos-los-tipos.xlsx"]) {
      const result = await importEntityRecords({ ...args(name.startsWith("05") ? "tipos" : "retiros"), file: new File([new Uint8Array(files.get(name)!)], name) });
      expect(await snapshot(), name).toEqual(before);
      expect(result, name).toMatchObject({ createdCount: 0, updatedCount: 0 });
      expect(await snapshot()).toEqual(before);
    }
    expect(await prisma.auditEvent.count({ where: { contractId: id("contract") } })).toBe(0);
    expect(await importEntityRecords({ ...args(), file: new File([new Uint8Array(files.get("02-retiro-colaciones-editables.xlsx")!)], "edit.xlsx") })).toMatchObject({ createdCount: 0, updatedCount: 1 });
    const after = await snapshot();
    for (const record of before) {
      const current = after.find(row => row.id === record.id)!;
      if (record.id !== id("retiro_2")) expect(current).toEqual(record);
      else {
        expect(current.outgoingRelations).toEqual(record.outgoingRelations);
        expect(current.values.filter(v => ![id("retiros_cantidad"), id("retiros_observacion")].includes(v.entityFieldId))).toEqual(record.values.filter(v => ![id("retiros_cantidad"), id("retiros_observacion")].includes(v.entityFieldId)));
        expect(current.values.find(v => v.entityFieldId === id("retiros_cantidad"))?.integerValue).toBe(7);
      }
    }
    expect(await importEntityRecords({ ...args("personas"), file: new File([new Uint8Array(files.get("06-plantilla-personas.xlsx")!)], "template.xlsx") })).toMatchObject({ createdCount: 1, updatedCount: 0 });
    const concurrent = await snapshot();
    await expect(importEntityRecords({ ...args(), file: new File([new Uint8Array(base)], "stale.xlsx") })).rejects.toThrow(); expect(await snapshot()).toEqual(concurrent);
    files.set("README.md", await readFile("docs/EXCEL_ACCEPTANCE.md"));
    files.set("expected-results.json", Buffer.from(JSON.stringify({ fixture: prefix, main: "55d80260dd955d297dd99fc39825234978fcadcb", fictitiousOnly: true, contractTimeZone: "America/Santiago", initialRetiroCount: 4, exportedRetiroOrder: [2, 1, 0, 3], editRecord: id("retiro_2"), expectedQuantity: 7, nativeMicrosoftExcelVerified: false }, null, 2)));
    const checksums = [...files].map(([name, bytes]) => `${createHash("sha256").update(bytes).digest("hex")}  ${name}`).join("\n") + "\n";
    files.set("SHA256SUMS", Buffer.from(checksums));
    const zip = new JSZip(); for (const [name, bytes] of files) { await writeFile(resolve(output, name), bytes); zip.file(name, bytes); }
    await writeFile(resolve(output, "excel-acceptance.zip"), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  }, 60000);
});
