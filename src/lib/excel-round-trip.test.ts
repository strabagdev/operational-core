import ExcelJS from "exceljs";
import { EntityFieldType } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { buildExcelCompatibility, EXCEL_FIELD_BEHAVIOR, excelFieldAccess, writeRoundTripManifest, readRoundTripManifest, encodeExcelText, excelXmlWithSafeUnicode, assertPortableExcelText, sameExcelCell } from "./excel-round-trip";

const field = (id: string, type: EntityFieldType = "TEXT", config: unknown = {}) => ({ id, name: id, type, config, isActive: true, sortOrder: 0, createdAt: new Date(0) });

describe("central Excel field policy", () => {
  it("defines a policy for every Prisma field type, including non-editable FILE/IMAGE", () => {
    expect(Object.keys(EXCEL_FIELD_BEHAVIOR).sort()).toEqual(Object.values(EntityFieldType).sort());
    for (const type of Object.values(EntityFieldType)) {
      expect(["EDITABLE", "READ_ONLY"]).toContain(excelFieldAccess(field(type, type)));
      expect(EXCEL_FIELD_BEHAVIOR[type].codec).toBeTruthy();
    }
    expect(excelFieldAccess(field("file", "FILE"))).toBe("READ_ONLY");
    expect(excelFieldAccess(field("image", "IMAGE"))).toBe("READ_ONLY");
  });

  it.each([
    { readOnly: true }, { calculated: true },
    { excel: { access: "READ_ONLY" } }, { excel: { access: "CALCULATED" } },
  ])("recognizes server-side non-editable semantics: %j", config => {
    const schema = buildExcelCompatibility([field("managed", "TEXT", config), field("normal")]);
    expect(schema.exported).toHaveLength(2);
    expect(schema.editable.map(field => field.id)).toEqual(["normal"]);
    expect(schema.readOnly.map(field => field.id)).toEqual(["managed"]);
  });

  it("keeps automatic and replaced-source values read-only regardless of an EDITABLE hint", () => {
    const schema = buildExcelCompatibility([
      field("automatic", "DATETIME", { excel: { access: "EDITABLE" } }),
      field("old", "TEXT"),
      field("canonical", "INTEGER", { integerReplacement: { version: 1, sourceFieldId: "old" } }),
    ], ["automatic"]);
    expect(schema.editable.map(field => field.id)).toEqual(["canonical"]);
    expect(schema.readOnly.map(field => field.id)).toEqual(["automatic", "old"]);
  });

  it.each(["", " name ", "__record_id", "__record_updated_at"])("rejects ambiguous/reserved names: %j", name => {
    expect(() => buildExcelCompatibility([{ ...field("id"), name }])).toThrow("ambigua");
  });

  it("serializes signed metadata in Excel-sized Unicode-safe chunks", async () => {
    vi.stubEnv("AUTH_SECRET", "synthetic-unicode-round-trip-key");
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet("Datos");
      const manifest = { version: 1 as const, contractId: "contract", entityTypeId: "entity", fields: [], records: [{ id: "record", updatedAt: new Date(0).toISOString(), fingerprint: "test", cells: ["🌎".repeat(17000)] }] };
      writeRoundTripManifest(workbook, manifest);
      const reopened = new ExcelJS.Workbook();
      await reopened.xlsx.load(await workbook.xlsx.writeBuffer() as never);
      expect(readRoundTripManifest(reopened)).toEqual(manifest);
    } finally { vi.unstubAllEnvs(); }
  });

  it("accepts original raw version-1 manifests while emitting ASCII base64 for new files", async () => {
    vi.stubEnv("AUTH_SECRET", "synthetic-legacy-key");
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet("Datos");
      const manifest = { version: 1 as const, contractId: "contract", entityTypeId: "entity", fields: [], records: [] };
      writeRoundTripManifest(workbook, manifest);
      const sheet = workbook.getWorksheet("__opco_round_trip")!;
      const signature = sheet.getCell("A1").value;
      workbook.removeWorksheet(sheet.id);
      const legacy = workbook.addWorksheet("__opco_round_trip", { state: "veryHidden" });
      legacy.addRow([signature]);
      legacy.addRow([JSON.stringify(manifest)]);
      const reopened = new ExcelJS.Workbook();
      await reopened.xlsx.load(await workbook.xlsx.writeBuffer() as never);
      expect(readRoundTripManifest(reopened)).toEqual(manifest);
    } finally { vi.unstubAllEnvs(); }
  });

  it("preserves Unicode across XML chunk boundaries and literal OOXML escape-looking text", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Datos");
    const values = ["🌎".repeat(7000), "literal _x0041_", "texto\r\nsegundo"];
    sheet.addRow(values.map(encodeExcelText));
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(await excelXmlWithSafeUnicode(Buffer.from(await workbook.xlsx.writeBuffer())) as never);
    expect(reopened.worksheets[0].getCell("A1").text).toBe(values[0]);
    expect(reopened.worksheets[0].getCell("B1").text).toBe(values[1]);
    expect(sameExcelCell(reopened.worksheets[0].getCell("C1").text, values[2])).toBe(true);
    expect(sameExcelCell("a\nb", "ab")).toBe(false);
  });

  it("bounds the shared portable text envelope without truncating data", () => {
    expect(() => assertPortableExcelText("a".repeat(16300), "Texto")).not.toThrow();
    expect(() => assertPortableExcelText("a".repeat(16301), "Texto")).toThrow("16.300");
    expect(() => assertPortableExcelText("a".repeat(32768), "Texto")).toThrow("32.767");
    expect(() => assertPortableExcelText("control\u0001", "Texto")).toThrow("control");
    expect(() => assertPortableExcelText("a".repeat(15000) + "\n" + "b".repeat(15000), "Texto")).not.toThrow();
  });

  it("rejects duplicate editable/read-only names and unknown modes", () => {
    expect(() => buildExcelCompatibility([field("same"), { ...field("other", "IMAGE"), name: "same" }])).toThrow("ambigua");
    expect(() => excelFieldAccess(field("invalid", "TEXT", { excel: { access: "GUESS" } }))).toThrow("desconocido");
  });
});
