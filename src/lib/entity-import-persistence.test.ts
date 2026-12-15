import ExcelJS from "exceljs";
import { Prisma } from "@prisma/client";
import { ROUND_TRIP_SHEET } from "./excel-round-trip";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  RELATION_IMPORT_EXPORT_SEPARATOR,
  generateEntityExport,
  importEntityRecords,
  getEntityImportContext,
  validateImportFile,
  type ExistingRecord,
} from "./entity-import";
import { prisma } from "./prisma";

const mocks = vi.hoisted(() => ({
  getAuthorizedRecordEntityType: vi.fn(),
}));

vi.mock("./entity-records", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./entity-records")>()),
  getAuthorizedRecordEntityType: mocks.getAuthorizedRecordEntityType,
}));

vi.mock("./prisma", () => ({
  prisma: {
    $transaction: vi.fn(),
    appView: {findMany:vi.fn(async()=>[])},
    entityValue: {
      findMany: vi.fn(async () => []),
    },
    entityRecord: {
      findMany: vi.fn(async () => []),
    },
    $queryRaw: vi.fn(async () => []),
  },
}));

const transaction = vi.mocked(prisma.$transaction);
const entityRecordFindMany = vi.mocked(prisma.entityRecord.findMany);
const queryRaw = vi.mocked(prisma.$queryRaw);

type TestImportField = Parameters<typeof validateImportFile>[0]["fields"][number];

function importField(overrides: Record<string, unknown> = {}): TestImportField {
  return {
    id: String(overrides.id ?? "field_name"),
    entityTypeId: "entity_1",
    name: String(overrides.name ?? "Nombre"),
    key: String(overrides.key ?? "nombre"),
    description: null,
    type: (overrides.type ?? "TEXT") as TestImportField["type"],
    required: Boolean(overrides.required ?? true),
    isUnique: Boolean(overrides.isUnique ?? false),
    searchable: Boolean(overrides.searchable ?? false),
    multiple: Boolean(overrides.multiple ?? false),
    sortOrder: Number(overrides.sortOrder ?? 1),
    config: (overrides.config ?? null) as TestImportField["config"],
    isActive: Boolean(overrides.isActive ?? true),
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    options: (overrides.options ?? []) as TestImportField["options"],
  };
}

function importContext(fields = [importField()]) {

  return {
    contract: { id: "contract_1" },
    entityType: {
      id: "entity_1",
      name: "Personas",
      fields,
    },
    importableFields: fields,
  };
}

async function workbookFile(rowCount: number, headers = ["Nombre"], rows?: unknown[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Plantilla");

  const versioned = headers[0] === "__record_id" && headers[1] !== "__record_updated_at";
  sheet.addRow(versioned ? [headers[0], "__record_updated_at", ...headers.slice(1)] : headers);

  if (rows) {
    for (const row of rows) {
      sheet.addRow(versioned ? [row[0], row[0] ? "2026-01-01T00:00:00.000Z" : "", ...row.slice(1)] : row);
    }
  } else {
    for (let index = 0; index < rowCount; index += 1) {
      sheet.addRow([`Persona ${index + 1}`]);
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();

  return new File([buffer], "plantilla.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

function tx() {
  return {
    appView: {findMany:vi.fn(async()=>[])},
    $queryRaw:vi.fn(async()=>[]),
    entityRecord: {
      create: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: entityRecordFindMany,
      createMany: vi.fn(async ({ data }) => ({ count: data.length })),
    },
    entityRelation: {
      createMany: vi.fn(async ({ data }) => ({ count: data.length })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    entityValue: {
      findMany: vi.mocked(prisma.entityValue.findMany),
      createMany: vi.fn(async ({ data }) => ({ count: data.length })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    auditEvent: {
      create: vi.fn(),
      createMany: vi.fn(async ({ data }) => ({ count: data.length })),
    },
    auditChange: {
      createMany: vi.fn(async ({ data }) => ({ count: data.length })),
    },
    entityField: {
      findMany: vi.fn(async ({where}) => {
        const context = await mocks.getAuthorizedRecordEntityType.mock.results.at(-1)?.value;
        return context?.entityType.fields.filter((field: {id:string}) => where.id.in.includes(field.id)) ?? [];
      }),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    entityType: {
      findFirst: vi.fn(async () => (await mocks.getAuthorizedRecordEntityType.mock.results.at(-1)?.value)?.entityType ?? null),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    fieldOption: {
      create: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    $executeRaw: vi.fn(async () => ({ count: 1 })),
  };
}

function value(entityFieldId: string, overrides: Record<string, unknown> = {}): ExistingRecord["values"][number] {
  return {
    entityFieldId,
    textValue: null,
    integerValue: null,
    decimalValue: null,
    booleanValue: null,
    dateValue: null,
    jsonValue: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", "synthetic-excel-round-trip-test-secret");
  entityRecordFindMany.mockReset().mockResolvedValue([]);
  queryRaw.mockReset().mockResolvedValue([]);
  vi.mocked(prisma.appView.findMany).mockResolvedValue([]);
  mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext());
});

describe("entity import persistence", () => {
  it.each([false, true])("matches mixed preview counters to writes and rejects the entire invalid batch (%s)", async invalid => {
    const fields = [importField(), importField({ id: "number", name: "Cantidad", key: "number", type: "INTEGER" })];
    const existing = [
      { id: "record_1", displayName: "Unchanged", updatedAt: new Date("2026-01-01T00:00:00.000Z"), values: [value("field_name", { textValue: "Unchanged" }), value("number", { integerValue: 7 })] },
      { id: "record_2", displayName: "Editable", updatedAt: new Date("2026-01-01T00:00:00.000Z"), values: [value("field_name", { textValue: "Editable" }), value("number", { integerValue: 8 })] },
    ];
    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany.mockResolvedValue(existing as never);
    const currentTx = tx();
    transaction.mockImplementation(async callback => callback(currentTx as never));
    const data: unknown[][] = [
      ["record_1", "2026-01-01T00:00:00.000Z", "Unchanged", "7"],
      ["record_2", "2026-01-01T00:00:00.000Z", "Edited", "10"],
      ["", "", "New", "9"],
    ];
    if (invalid) data.push(["", "", "Invalid", "not an integer"]);
    const file = await workbookFile(data.length, ["__record_id", "__record_updated_at", "Nombre", "Cantidad"], data);
    const preview = await validateImportFile({ fields, file, existingRecords: existing as never });
    expect(preview).toMatchObject({ success: !invalid, rowsRead: invalid ? 4 : 3, validRows: 3,
      createRows: 1, updateRows: 1, unchangedRows: 1, changeCount: 2, errorRows: invalid ? 1 : 0 });
    const confirm = () => importEntityRecords({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1", file });
    if (invalid) {
      await expect(confirm()).rejects.toThrow("Corrige los errores");
      expectNoWrites(currentTx);
    } else {
      expect(await confirm()).toEqual({ createdCount: preview.createRows, updatedCount: preview.updateRows, importedCount: preview.validRows });
      expect(currentTx.entityRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["record_2"] }, entityTypeId: "entity_1" } }));
      const events = currentTx.auditEvent.createMany.mock.calls[0][0].data;
      expect(events).toHaveLength(2);
      expect(events.some((event: Prisma.AuditEventCreateManyInput) => event.entityRecordId === "record_1")).toBe(false);
    }
  });

  it.each([
    { automaticAtExport: false, edit: true, automaticPrimary: false },
    { automaticAtExport: true, edit: true, automaticPrimary: false },
    { automaticAtExport: true, edit: true, automaticPrimary: true },
    { automaticAtExport: true, edit: false, automaticPrimary: false },
  ])("round trips exported records ($automaticAtExport automatic, $edit edited) without creating records or writing automatic values", async ({ automaticAtExport, edit, automaticPrimary }) => {
    const fields = [
      importField({ config: { display: { primary: !automaticPrimary } } }),
      importField({ id: "captured", name: "Captura", type: "DATETIME", required: false, sortOrder: 2, config: { display: { primary: automaticPrimary } } }),
    ];
    const original = {
      id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: automaticPrimary ? "2026-01-21T12:00:00.000Z" : "Ana",
      values: [value("field_name", { textValue: "Ana" }), value("captured", { dateValue: new Date("2026-01-21T12:00:00.000Z") })],
    };
    const config = { targetEntityTypeId: "entity_1", captureTime: { fieldId: "captured", timeZone: "UTC" } };
    if (automaticAtExport) vi.mocked(prisma.appView.findMany).mockResolvedValue([{ config }] as never);
    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany.mockResolvedValueOnce([{ id: "record_1" }] as never).mockResolvedValueOnce([original] as never);
    const exported = await generateEntityExport({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported!.buffer as never);
    expect(workbook.worksheets[0].getCell("D1").value).toBe("Captura");
    expect(workbook.worksheets[0].getCell("D2").value).toContain(automaticAtExport ? "UTC" : "2026-01-21T12:00:00.000Z");
    if (edit) {
      workbook.worksheets[0].getCell("C2").value = "Ana editada";
      workbook.worksheets[0].getCell("D2").value = "changed automatic value";
    }
    vi.mocked(prisma.appView.findMany).mockResolvedValue([{ config }] as never);
    const currentTx = tx();
    currentTx.appView.findMany.mockResolvedValue([{ config }] as never);
    transaction.mockImplementation(async callback => callback(currentTx as never));
    entityRecordFindMany.mockResolvedValueOnce([original] as never);
    const buffer = await workbook.xlsx.writeBuffer();
    const result = await importEntityRecords({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1", file: new File([buffer], "export.xlsx") });
    expect(result).toEqual({ createdCount: 0, updatedCount: edit ? 1 : 0, importedCount: 1 });
    expect(currentTx.entityRecord.createMany).not.toHaveBeenCalled();
    if (automaticPrimary) expect(currentTx.$executeRaw).not.toHaveBeenCalled();
    if (edit) {
      expect(currentTx.entityValue.deleteMany).toHaveBeenCalledWith({ where: { entityRecordId: "record_1", entityFieldId: { in: ["field_name"] } } });
      expect(currentTx.entityValue.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ entityFieldId: "field_name", textValue: "Ana editada" })] });
    } else {
      expect(currentTx.entityValue.deleteMany).not.toHaveBeenCalled();
      expect(currentTx.entityValue.createMany).not.toHaveBeenCalled();
      expect(currentTx.entityRecord.updateMany).not.toHaveBeenCalled();
      expect(currentTx.auditEvent.createMany).not.toHaveBeenCalled();
    }
    expect(currentTx.auditChange.createMany.mock.calls.flatMap(call => call[0].data).every(change => change.entityFieldId !== "captured")).toBe(true);
  });

  it("exports records with __record_id and human importable values", async () => {
    const fields = [
      importField({ id: "date", name: "Fecha", type: "DATE", sortOrder: 1 }),
      importField({ id: "money", name: "Monto", type: "MONEY", sortOrder: 2 }),
      importField({
        id: "status",
        name: "Estado",
        type: "SELECT",
        sortOrder: 3,
        options: [
          { id: "opt_aprobado", label: "Aprobado", value: "aprobado", sortOrder: 1, isActive: true },
        ],
      }),
      importField({
        id: "tags",
        name: "Tags",
        type: "MULTISELECT",
        sortOrder: 4,
        options: [
          { id: "opt_a", label: "A", value: "a", sortOrder: 1, isActive: true },
          { id: "opt_b", label: "B", value: "b", sortOrder: 2, isActive: true },
        ],
      }),
    ];
    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany
      .mockResolvedValueOnce([{ id: "record_1" }] as never)
      .mockResolvedValueOnce([
      {
        id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        displayName: "Persona 1",
        values: [
          value("date", { dateValue: new Date("2026-01-21T00:00:00.000Z") }),
          value("money", { decimalValue: { toString: () => "5269808713" } }),
          value("status", { textValue: "aprobado" }),
          value("tags", { jsonValue: ["a", "b"] }),
        ],
      },
    ] as never);

    const result = await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      query: "persona",
      userId: "user_1",
    });
    const workbook = new ExcelJS.Workbook();

    await workbook.xlsx.load(result?.buffer as never);

    expect(result?.count).toBe(1);
    expect(workbook.worksheets[0].getRow(1).values).toMatchObject([
      undefined,
      "__record_id",
      "__record_updated_at",
      "Fecha",
      "Monto",
      "Estado",
      "Tags",
    ]);
    expect(workbook.worksheets[0].getRow(2).values).toMatchObject([
      undefined,
      "record_1",
      "2026-01-01T00:00:00.000Z",
      "2026-01-21",
      "5269808713",
      "Aprobado",
      "A; B",
    ]);
    expect(entityRecordFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ entityTypeId: "entity_1" }),
      }),
    );
    expect(entityRecordFindMany.mock.calls[0]?.[0]).toMatchObject({
      select: { id: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    expect(entityRecordFindMany.mock.calls[1]?.[0]).toMatchObject({
      where: {
        id: { in: ["record_1"] },
        entityTypeId: "entity_1",
      },
    });
    expect(entityRecordFindMany.mock.calls[1]?.[0]).not.toHaveProperty("take");
    expect(entityRecordFindMany.mock.calls[1]?.[0]).not.toHaveProperty("skip");
  });

  it("exports RELATION fields as target displayName values without technical ids", async () => {
    const fields = [
      importField({
        id: "field_department",
        name: "Departamento",
        type: "RELATION",
        required: false,
        config: { targetEntityTypeId: "departments", relationKind: "ONE" },
      }),
      importField({
        id: "field_departments",
        name: "Departamentos",
        type: "RELATION",
        required: false,
        multiple: true,
        sortOrder: 2,
        config: { targetEntityTypeId: "departments", relationKind: "MANY" },
      }),
    ];

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany
      .mockResolvedValueOnce([{ id: "record_1" }] as never)
      .mockResolvedValueOnce([
        {
          id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          displayName: "Persona 1",
          values: [],
          outgoingRelations: [
            {
              sourceFieldId: "field_department",
              targetRecord: {
                displayName: "Oficina Técnica",
                entityTypeId: "departments",
                id: "target_record_1",
              },
              targetRecordId: "target_record_1",
            },
            {
              sourceFieldId: "field_departments",
              targetRecord: {
                displayName: "Minería",
                entityTypeId: "departments",
                id: "target_record_2",
              },
              targetRecordId: "target_record_2",
            },
            {
              sourceFieldId: "field_departments",
              targetRecord: {
                displayName: "Bodega",
                entityTypeId: "departments",
                id: "target_record_3",
              },
              targetRecordId: "target_record_3",
            },
          ],
        },
      ] as never);

    const result = await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      userId: "user_1",
    });
    const workbook = new ExcelJS.Workbook();

    await workbook.xlsx.load(result?.buffer as never);

    expect(workbook.worksheets[0].getRow(2).values).toMatchObject([
      undefined,
      "record_1",
      "2026-01-01T00:00:00.000Z",
      "Oficina Técnica",
      `Minería${RELATION_IMPORT_EXPORT_SEPARATOR}Bodega`,
    ]);
    expect(JSON.stringify(workbook.worksheets[0].getRow(2).values)).not.toContain("target_record");
    expect(entityRecordFindMany.mock.calls[1]?.[0]).toMatchObject({
      include: expect.objectContaining({
        outgoingRelations: expect.objectContaining({
          include: expect.objectContaining({
            targetRecord: expect.objectContaining({
              select: expect.objectContaining({ displayName: true }),
            }),
          }),
        }),
      }),
    });
  });

  it.each([
    ["displayName", "asc", [{ displayName: "asc" }, { id: "asc" }] as const],
    ["displayName", "desc", [{ displayName: "desc" }, { id: "asc" }] as const],
    ["updatedAt", "asc", [{ updatedAt: "asc" }, { displayName: "asc" }, { id: "asc" }] as const],
    ["updatedAt", "desc", [{ updatedAt: "desc" }, { displayName: "asc" }, { id: "asc" }] as const],
  ])("exports using visual %s %s ordering", async (sortKey, direction, orderBy) => {
    entityRecordFindMany
      .mockResolvedValueOnce([{ id: "record_2" }, { id: "record_1" }] as never)
      .mockResolvedValueOnce([
        { id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "B", values: [] },
        { id: "record_2", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "A", values: [] },
      ] as never);

    const result = await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      sort: { key: sortKey, direction },
      userId: "user_1",
    });
    const workbook = new ExcelJS.Workbook();

    await workbook.xlsx.load(result?.buffer as never);

    expect(entityRecordFindMany.mock.calls[0]?.[0]).toMatchObject({
      select: { id: true },
      orderBy,
    });
    expect(entityRecordFindMany.mock.calls[1]?.[0]).not.toHaveProperty("take");
    expect(workbook.worksheets[0].getColumn(1).values).toMatchObject([
      undefined,
      "__record_id",
      "record_2",
      "record_1",
    ]);
  });

  it.each([
    ["TEXT", "field_text", "asc"],
    ["INTEGER", "field_integer", "desc"],
    ["MONEY", "field_money", "asc"],
    ["DATE", "field_date", "desc"],
    ["SELECT", "field_select", "asc"],
  ] as const)("exports using visual dynamic %s ordering", async (type, fieldId, direction) => {
    const fields = [
      importField({
        id: "field_name",
        name: "Nombre",
        config: { display: { primary: true } },
        sortOrder: 0,
      }),
      importField({
        id: fieldId,
        name: "Orden",
        type,
        required: false,
        config: { display: { showInList: true } },
        options: type === "SELECT"
          ? [
              { id: "opt_b", label: "Borrador", value: "draft", sortOrder: 1, isActive: true },
              { id: "opt_a", label: "Aprobado", value: "approved", sortOrder: 2, isActive: true },
            ]
          : [],
        sortOrder: 1,
      }),
    ];

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    queryRaw.mockResolvedValueOnce([{ id: "record_2" }, { id: "record_1" }]);
    entityRecordFindMany.mockResolvedValueOnce([
      { id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "B", values: [] },
      { id: "record_2", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "A", values: [] },
    ] as never);

    const result = await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      sort: { key: `field:${fieldId}`, direction },
      userId: "user_1",
    });
    const workbook = new ExcelJS.Workbook();

    await workbook.xlsx.load(result?.buffer as never);

    expect(queryRaw).toHaveBeenCalledTimes(1);
    const sql = queryRaw.mock.calls[0]?.[0] as { strings?: string[] };
    expect(sql.strings?.join(" ")).toContain("IS NULL");
    expect(sql.strings?.join(" ")).not.toContain("LIMIT");
    if (type === "SELECT") {
      expect(sql.strings?.join(" ")).toContain("CASE");
    }
    expect(entityRecordFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: ["record_2", "record_1"] },
          entityTypeId: "entity_1",
        },
      }),
    );
    expect(workbook.worksheets[0].getColumn(1).values).toMatchObject([
      undefined,
      "__record_id",
      "record_2",
      "record_1",
    ]);
  });

  it("exports filtered search results using the requested visual sort", async () => {
    entityRecordFindMany
      .mockResolvedValueOnce([{ id: "record_3" }, { id: "record_1" }] as never)
      .mockResolvedValueOnce([
        { id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "Enero B", values: [] },
        { id: "record_3", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "Enero A", values: [] },
      ] as never);

    await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      query: "enero",
      sort: { key: "displayName", direction: "asc" },
      userId: "user_1",
    });

    expect(entityRecordFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: expect.objectContaining({
        entityTypeId: "entity_1",
        OR: expect.any(Array),
      }),
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
    });
  });

  it("falls back safely for invalid export sort params", async () => {
    entityRecordFindMany
      .mockResolvedValueOnce([{ id: "record_1" }] as never)
      .mockResolvedValueOnce([{ id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"), displayName: "Persona", values: [] }] as never);

    await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      sort: { key: "field:does_not_exist", direction: "drop table" },
      userId: "user_1",
    });

    expect(entityRecordFindMany.mock.calls[0]?.[0]).toMatchObject({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("exports all matching records instead of the visible page size", async () => {
    const ids = Array.from({ length: 414 }, (_, index) => ({ id: `record_${index + 1}` }));
    const records = ids.map((item) => ({
      id: item.id,
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      displayName: item.id,
      values: [],
    }));

    entityRecordFindMany
      .mockResolvedValueOnce(ids as never)
      .mockResolvedValueOnce(records.reverse() as never);

    const result = await generateEntityExport({
      contractId: "contract_1",
      entityTypeId: "entity_1",
      userId: "user_1",
    });

    expect(result?.count).toBe(414);
    expect(entityRecordFindMany.mock.calls[0]?.[0]).not.toHaveProperty("take");
    expect(entityRecordFindMany.mock.calls[0]?.[0]).not.toHaveProperty("skip");
    expect(entityRecordFindMany.mock.calls[1]?.[0]).not.toHaveProperty("take");
    expect(entityRecordFindMany.mock.calls[1]?.[0]).not.toHaveProperty("skip");
  });

  it("does not import when the entity type is outside the authorized contract", async () => {
    mocks.getAuthorizedRecordEntityType.mockResolvedValueOnce(null);

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "foreign_entity",
        file: await workbookFile(1),
        userId: "user_1",
      }),
    ).resolves.toBeNull();

    expect(transaction).not.toHaveBeenCalled();
  });

  it("imports 414 valid rows with batched writes inside one transaction", async () => {
    const currentTx = tx();
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(414),
        userId: "user_1",
      }),
    ).resolves.toEqual({ createdCount: 414, importedCount: 414, updatedCount: 0 });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(currentTx.entityRecord.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([expect.objectContaining({ displayName: "Persona 1" })]),
    });
    expect(currentTx.entityRecord.createMany.mock.calls[0][0].data[0]).not.toHaveProperty("status");
    expect(currentTx.entityRecord.createMany.mock.calls[0][0].data).toHaveLength(414);
    expect(currentTx.entityValue.createMany.mock.calls[0][0].data).toHaveLength(414);
    expect(currentTx.auditEvent.createMany.mock.calls[0][0].data).toHaveLength(414);
    expect(currentTx.auditChange.createMany.mock.calls[0][0].data).toHaveLength(414);
    expect(currentTx.entityRecord.create).not.toHaveBeenCalled();
    expect(currentTx.auditEvent.create).not.toHaveBeenCalled();
    expectConfigurationDelegatesNotTouched(currentTx);
  });

  it("imports SELECT labels as EntityValue text without changing field configuration", async () => {
    const estadoField = importField({
      id: "field_estado",
      name: "Estado",
      key: "estado",
      type: "SELECT",
      options: [
        { id: "opt_operativo", label: "Operativo", value: "operativo", sortOrder: 1, isActive: true },
        { id: "opt_mantencion", label: "En mantención", value: "en_mantencion", sortOrder: 2, isActive: true },
        { id: "opt_fuera", label: "Fuera de servicio", value: "fuera_de_servicio", sortOrder: 3, isActive: true },
      ],
    });
    const originalType = estadoField.type;
    const currentTx = tx();

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext([estadoField]));
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(3, ["Estado"], [["Operativo"], ["En mantención"], ["Operativo"]]),
        userId: "user_1",
      }),
    ).resolves.toEqual({ createdCount: 3, importedCount: 3, updatedCount: 0 });

    expect(estadoField.type).toBe(originalType);
    expect(currentTx.entityValue.createMany.mock.calls[0][0].data).toMatchObject([
      { entityFieldId: "field_estado", textValue: "operativo" },
      { entityFieldId: "field_estado", textValue: "en_mantencion" },
      { entityFieldId: "field_estado", textValue: "operativo" },
    ]);
    expectConfigurationDelegatesNotTouched(currentTx);
  });

  it("imports MULTISELECT labels as EntityValue jsonValue without changing field configuration", async () => {
    const estadoField = importField({
      id: "field_estado",
      name: "Estados",
      key: "estados",
      type: "MULTISELECT",
      options: [
        { id: "opt_operativo", label: "Operativo", value: "operativo", sortOrder: 1, isActive: true },
        { id: "opt_mantencion", label: "Mantención", value: "mantencion", sortOrder: 2, isActive: true },
      ],
    });
    const currentTx = tx();

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext([estadoField]));
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(1, ["Estados"], [["Operativo; Mantención"]]),
        userId: "user_1",
      }),
    ).resolves.toEqual({ createdCount: 1, importedCount: 1, updatedCount: 0 });

    expect(estadoField.type).toBe("MULTISELECT");
    expect(currentTx.entityValue.createMany.mock.calls[0][0].data[0]).toMatchObject({
      entityFieldId: "field_estado",
      jsonValue: ["operativo", "mantencion"],
    });
    expectConfigurationDelegatesNotTouched(currentTx);
  });

  it("imports RELATION displayNames as EntityRelation targetRecordId rows", async () => {
    const relationField = importField({
      id: "field_department",
      name: "Departamento",
      key: "departamento",
      type: "RELATION",
      required: false,
      config: { targetEntityTypeId: "departments", relationKind: "ONE" },
    });
    const currentTx = tx();

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext([relationField]));
    entityRecordFindMany.mockResolvedValueOnce([
      {
        id: "target_department_1",
        displayName: "Oficina Técnica",
        entityTypeId: "departments",
      },
    ] as never);
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(1, ["Departamento"], [["Oficina Técnica"]]),
        userId: "user_1",
      }),
    ).resolves.toEqual({ createdCount: 1, importedCount: 1, updatedCount: 0 });

    expect(entityRecordFindMany).toHaveBeenCalledWith({
      where: {
        displayName: { in: ["Oficina Técnica"] },
        entityType: {
          id: "departments",
          contractId: "contract_1",
        },
      },
      select: {
        id: true,
        displayName: true,
        entityTypeId: true,
      },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
    });
    expect(currentTx.entityValue.createMany).not.toHaveBeenCalled();
    expect(currentTx.entityRelation.createMany.mock.calls[0][0].data).toEqual([
      {
        sourceRecordId: expect.any(String),
        sourceFieldId: "field_department",
        targetRecordId: "target_department_1",
      },
    ]);
    expectConfigurationDelegatesNotTouched(currentTx);
  });

  it("updates exported records and creates new rows in one transaction", async () => {
    const currentTx = tx();
    const fields = [importField({ id: "field_name", name: "Nombre", required: true })];

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany.mockResolvedValueOnce([
      {
        id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        displayName: "Ana",
        values: [value("field_name", { textValue: "Ana" })],
      },
    ] as never);
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(2, ["__record_id", "Nombre"], [["record_1", "Ana editada"], ["", "Luis"]]),
        userId: "user_1",
      }),
    ).resolves.toEqual({ createdCount: 1, importedCount: 2, updatedCount: 1 });

    expect(currentTx.$executeRaw).toHaveBeenCalled();
    expect(currentTx.entityValue.deleteMany).toHaveBeenCalledWith({
      where: {
        entityRecordId: "record_1",
        entityFieldId: { in: ["field_name"] },
      },
    });
    expect(currentTx.entityRecord.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(currentTx.entityValue.createMany.mock.calls[0][0].data).toHaveLength(2);
    expect(currentTx.auditEvent.createMany.mock.calls[0][0].data).toHaveLength(2);
    expectConfigurationDelegatesNotTouched(currentTx);
  });

  it("rolls back creates when an update persistence step fails", async () => {
    const currentTx = tx();

    currentTx.entityValue.deleteMany.mockRejectedValueOnce(new Error("delete failed"));
    entityRecordFindMany.mockResolvedValueOnce([
      {
        id: "record_1", updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        displayName: "Ana",
        values: [value("field_name", { textValue: "Ana" })],
      },
    ] as never);
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(2, ["__record_id", "Nombre"], [["record_1", "Ana editada"], ["", "Luis"]]),
        userId: "user_1",
      }),
    ).rejects.toThrow("delete failed");

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(currentTx.entityRecord.createMany).not.toHaveBeenCalled();
  });

  it("rejects missing SELECT labels without falling back to text import", async () => {
    const estadoField = importField({
      id: "field_estado",
      name: "Estado",
      key: "estado",
      type: "SELECT",
      options: [
        { id: "opt_operativo", label: "Operativo", value: "operativo", sortOrder: 1, isActive: true },
      ],
    });
    const currentTx = tx();

    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext([estadoField]));
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(1, ["Estado"], [["Operativo X"]]),
        userId: "user_1",
      }),
    ).rejects.toMatchObject({
      errors: [
        {
          row: 2,
          field: "Estado",
          message: "La opción “Operativo X” no existe para el campo Estado.",
        },
      ],
    });

    expect(currentTx.entityValue.createMany).not.toHaveBeenCalled();
    expect(estadoField.type).toBe("SELECT");
    expectConfigurationDelegatesNotTouched(currentTx);
  });

  it("does not swallow transaction failures, preserving all-or-nothing semantics", async () => {
    const currentTx = tx();
    currentTx.auditChange.createMany.mockRejectedValueOnce(new Error("audit failed"));
    transaction.mockImplementation(async (callback) => callback(currentTx as never));

    await expect(
      importEntityRecords({
        contractId: "contract_1",
        entityTypeId: "entity_1",
        file: await workbookFile(10),
        userId: "user_1",
      }),
    ).rejects.toThrow("audit failed");

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(currentTx.entityRecord.createMany).toHaveBeenCalled();
    expect(currentTx.auditChange.createMany).toHaveBeenCalled();
  });
});

async function roundTripFixture() {
  const fields = [
    importField({ id: "name", name: "Nombre", config: { display: { primary: true } }, sortOrder: 0 }),
    importField({ id: "integer", name: "Entero", type: "INTEGER", sortOrder: 1 }),
    importField({ id: "decimal", name: "Decimal", type: "DECIMAL", sortOrder: 2 }),
    importField({ id: "money", name: "Dinero", type: "MONEY", sortOrder: 3 }),
    importField({ id: "false", name: "Falso", type: "BOOLEAN", sortOrder: 4 }),
    importField({ id: "empty", name: "Vacío", type: "BOOLEAN", required: false, sortOrder: 5 }),
    importField({ id: "date", name: "Fecha", type: "DATE", sortOrder: 6 }),
    importField({ id: "datetime", name: "Instante", type: "DATETIME", sortOrder: 7 }),
    importField({ id: "time", name: "Hora", type: "TIME", sortOrder: 8 }),
    importField({ id: "choice", name: "Opción", type: "SELECT", options: [{ id: "inactive", label: "Histórico", value: "old", isActive: false, sortOrder: 1 }], sortOrder: 9 }),
    importField({ id: "tags", name: "Etiquetas", type: "MULTISELECT", options: [{ id: "tag", label: "A; B", value: "a", isActive: true, sortOrder: 1 }], sortOrder: 10 }),
    importField({ id: "relation", name: "Relaciones", type: "RELATION", multiple: true, config: { targetEntityTypeId: "targets", relationKind: "MANY" }, sortOrder: 11 }),
    importField({ id: "readonly", name: "Lectura", config: { excel: { access: "READ_ONLY" } }, sortOrder: 12 }),
    importField({ id: "calculated", name: "Cálculo", type: "DECIMAL", config: { excel: { access: "CALCULATED" } }, sortOrder: 13 }),
    importField({ id: "file", name: "Archivo", type: "FILE", sortOrder: 14 }),
    importField({ id: "image", name: "Imagen", type: "IMAGE", sortOrder: 15 }),
  ];
  const original = {
    id: "record_1", updatedAt: new Date("2026-12-14T12:00:00.000Z"), displayName: "Ana",
    values: [
      value("name", { textValue: "Ana" }), value("integer", { integerValue: 0 }),
      value("decimal", { decimalValue: new Prisma.Decimal("123.4500") }), value("money", { decimalValue: new Prisma.Decimal("999999.01") }),
      value("false", { booleanValue: false }), value("empty"),
      value("date", { dateValue: new Date("2026-12-14T00:00:00.000Z") }),
      value("datetime", { dateValue: new Date("2026-12-14T15:02:03.123Z") }), value("time", { textValue: "09:05" }),
      value("choice", { textValue: "old" }), value("tags", { jsonValue: ["a"] }),
      value("readonly", { textValue: "Original" }), value("calculated", { decimalValue: new Prisma.Decimal(42) }),
      value("file", { jsonValue: { storageKey: "synthetic-file" } }), value("image", { jsonValue: { storageKey: "synthetic-image" } }),
    ],
    outgoingRelations: ["target_1", "target_2"].map(targetRecordId => ({ sourceFieldId: "relation", targetRecordId, targetRecord: { displayName: "Nombre | repetido", id: targetRecordId, entityTypeId: "targets" } })),
  };
  mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
  entityRecordFindMany.mockResolvedValueOnce([{ id: "record_1" }] as never).mockResolvedValueOnce([original] as never);
  const result = await generateEntityExport({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result!.buffer as never);
  const currentTx = tx();
  transaction.mockImplementation(async callback => callback(currentTx as never));
  entityRecordFindMany.mockResolvedValue([original] as never);
  const cell = (name: string) => {
    const headers = workbook.worksheets[0].getRow(1).values as string[];
    return workbook.worksheets[0].getCell(2, headers.indexOf(name));
  };
  const file = async () => new File([await workbook.xlsx.writeBuffer()], "round-trip.xlsx");
  const run = async () => importEntityRecords({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1", file: await file() });
  return { fields, original, workbook, currentTx, cell, file, run };
}

async function previewFixture(fixture: Awaited<ReturnType<typeof roundTripFixture>>) {
  const context = await getEntityImportContext("contract_1", "entity_1", "user_1");
  return validateImportFile({ contractId: "contract_1", entityTypeId: "entity_1", fields: context!.importableFields,
    readOnlyFields: context!.readOnlyFields, file: await fixture.file(), existingRecords: [fixture.original] as never });
}

function expectNoWrites(currentTx: ReturnType<typeof tx>) {
  expect(currentTx.entityRecord.createMany).not.toHaveBeenCalled();
  expect(currentTx.entityRecord.updateMany).not.toHaveBeenCalled();
  expect(currentTx.entityValue.deleteMany).not.toHaveBeenCalled();
  expect(currentTx.entityValue.createMany).not.toHaveBeenCalled();
  expect(currentTx.entityRelation.deleteMany).not.toHaveBeenCalled();
  expect(currentTx.entityRelation.createMany).not.toHaveBeenCalled();
  expect(currentTx.auditEvent.createMany).not.toHaveBeenCalled();
  expect(currentTx.auditChange.createMany).not.toHaveBeenCalled();
}

describe("permanent Excel round-trip contract", () => {
  it.each([
    ["TEXTAREA", "Primera\nsegunda", "Otra\nlínea"],
    ["EMAIL", "first@example.invalid", "second@example.invalid"],
    ["PHONE", "+56 9 0000 0000", "+56 2 1111 2222"],
    ["URL", "https://example.invalid/a", "https://example.invalid/b"],
  ])("round trips and edits the explicit %s text codec", async (type, initial, edited) => {
    const fields = [importField({ config: { display: { primary: true } } }), importField({ id: "typed", name: "Contenido", type, sortOrder: 2 })];
    const original = { id: "record_1", updatedAt: new Date("2026-12-14T15:00:00.000Z"), displayName: "Ana", values: [value("field_name", { textValue: "Ana" }), value("typed", { textValue: initial })] };
    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany.mockResolvedValueOnce([{ id: "record_1" }] as never).mockResolvedValueOnce([original] as never);
    const exported = await generateEntityExport({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported!.buffer as never);
    const currentTx = tx();
    entityRecordFindMany.mockResolvedValue([original] as never);
    transaction.mockImplementation(async callback => callback(currentTx as never));
    const run = async () => importEntityRecords({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1", file: new File([await workbook.xlsx.writeBuffer()], "tipos.xlsx") });
    expect((await run())?.updatedCount).toBe(0);
    expectNoWrites(currentTx);
    workbook.worksheets[0].getCell("D2").value = edited;
    expect((await run())?.updatedCount).toBe(1);
    expect(currentTx.entityValue.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ entityFieldId: "typed", textValue: edited })] });
    expect(currentTx.entityValue.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { entityRecordId: "record_1", entityFieldId: { in: ["typed"] } } });
  });

  it("does nothing for a mixed entity, retaining empty/false/zero/precision/instants and ambiguous historical labels", async () => {
    const fixture = await roundTripFixture();
    expect(fixture.workbook.getWorksheet(ROUND_TRIP_SHEET)?.state).toBe("veryHidden");
    expect(await previewFixture(fixture)).toMatchObject({ success: true, rowsRead: 1, createRows: 0, updateRows: 0, unchangedRows: 1, errorRows: 0 });
    expect(await fixture.run()).toEqual({ createdCount: 0, updatedCount: 0, importedCount: 1 });
    expectNoWrites(fixture.currentTx);
  });

  it.each(["Lectura", "Cálculo", "Archivo", "Imagen"])("ignores edits to %s, including formulas without cached results", async name => {
    const fixture = await roundTripFixture();
    fixture.cell(name).value = { formula: "1+1" };
    expect(await previewFixture(fixture)).toMatchObject({ updateRows: 0, unchangedRows: 1 });
    expect(await fixture.run()).toEqual({ createdCount: 0, updatedCount: 0, importedCount: 1 });
    expectNoWrites(fixture.currentTx);
  });

  it.each([
    ["Nombre", "Ana editada", "name", { textValue: "Ana editada" }],
    ["Entero", -7, "integer", { integerValue: -7 }],
    ["Decimal", "123.450", "decimal", null],
    ["Dinero", "12.34", "money", { decimalValue: new Prisma.Decimal("12.34") }],
    ["Falso", "Verdadero", "false", { booleanValue: true }],
    ["Vacío", "Falso", "empty", { booleanValue: false }],
    ["Hora", "23:59", "time", { textValue: "23:59" }],
    ["Fecha", "2026-12-15", "date", { dateValue: new Date("2026-12-15T00:00:00.000Z") }],
    ["Instante", "2026-12-14T12:02:03.123-03:00", "datetime", null],
  ])("writes only an actual edit to %s (%s)", async (name, next, fieldId, expected) => {
    const fixture = await roundTripFixture();
    fixture.cell(name as string).value = next as string | number;
    const preview = await previewFixture(fixture);
    const result = await fixture.run();
    expect(preview.updateRows).toBe(result?.updatedCount);
    expect(preview.createRows).toBe(result?.createdCount);
    expect(preview.unchangedRows).toBe(expected ? 0 : 1);
    expect(result?.createdCount).toBe(0);
    if (!expected) {
      expect(result?.updatedCount).toBe(0);
      expectNoWrites(fixture.currentTx);
    } else {
      expect(result?.updatedCount).toBe(1);
      expect(fixture.currentTx.entityValue.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { entityRecordId: "record_1", entityFieldId: { in: [fieldId] } } });
      expect(fixture.currentTx.entityValue.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ entityFieldId: fieldId, ...expected })] });
      expect(fixture.currentTx.entityRelation.deleteMany).not.toHaveBeenCalled();
      expect(fixture.currentTx.auditChange.createMany.mock.calls[0][0].data).toHaveLength(1);
    }
  });

  it("changes only an edited relation and audits it without touching scalar values", async () => {
    const fixture = await roundTripFixture();
    fixture.cell("Relaciones").value = "Nuevo destino";
    const targets = [{ id: "target_3", entityTypeId: "targets", displayName: "Nuevo destino" }];
    entityRecordFindMany.mockResolvedValueOnce(targets as never);
    expect(await previewFixture(fixture)).toMatchObject({ createRows: 0, updateRows: 1, unchangedRows: 0 });
    entityRecordFindMany.mockResolvedValueOnce([fixture.original] as never).mockResolvedValueOnce(targets as never);
    expect((await fixture.run())?.updatedCount).toBe(1);
    expect(fixture.currentTx.entityValue.deleteMany).not.toHaveBeenCalled();
    expect(fixture.currentTx.entityRelation.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { sourceRecordId: "record_1", sourceFieldId: { in: ["relation"] } } });
    expect(fixture.currentTx.entityRelation.createMany).toHaveBeenCalledWith({ data: [{ sourceRecordId: "record_1", sourceFieldId: "relation", targetRecordId: "target_3" }], skipDuplicates: true });
    expect(fixture.currentTx.auditEvent.createMany).toHaveBeenCalled();
  });

  it.each(["timestamp", "value", "relation"])("rejects concurrent %s changes before any write", async kind => {
    const fixture = await roundTripFixture();
    fixture.cell("Nombre").value = "Intento antiguo";
    expect(await previewFixture(fixture)).toMatchObject({ success: true, updateRows: 1, unchangedRows: 0 });
    const current = { ...fixture.original };
    if (kind === "timestamp") current.updatedAt = new Date("2026-12-14T12:00:01.000Z");
    if (kind === "value") current.values = fixture.original.values.map(item => item.entityFieldId === "integer" ? { ...item, integerValue: 9 } : item);
    if (kind === "relation") current.outgoingRelations = [];
    entityRecordFindMany.mockResolvedValue([current] as never);
    await expect(fixture.run()).rejects.toMatchObject({ errors: [expect.objectContaining({ field: "__record_updated_at" })] });
    expectNoWrites(fixture.currentTx);
  });

  it("uses the same contract during preview and confirmation", async () => {
    const fixture = await roundTripFixture();
    fixture.cell("Nombre").value = "Ana editada";
    const context = await getEntityImportContext("contract_1", "entity_1", "user_1");
    const preview = await validateImportFile({ contractId: "contract_1", entityTypeId: "entity_1", fields: context!.importableFields, readOnlyFields: context!.readOnlyFields, file: await fixture.file(), existingRecords: [fixture.original] as never });
    expect(preview).toMatchObject({ success: true, changeCount: 1, updateRows: 1 });
    entityRecordFindMany.mockResolvedValue([{ ...fixture.original, updatedAt: new Date("2026-12-14T12:00:01.000Z") }] as never);
    await expect(fixture.run()).rejects.toThrow("Corrige los errores");
    expectNoWrites(fixture.currentTx);
  });

  it("accepts renamed/reordered fields and a newly added optional field without clearing it", async () => {
    const fixture = await roundTripFixture();
    fixture.cell("Nombre").value = "Ana editada";
    fixture.fields[0].name = "Nombre actual";
    fixture.fields[0].sortOrder = 99;
    fixture.fields.push(importField({ id: "new", name: "Nuevo", required: false, sortOrder: 17 }));
    expect((await fixture.run())?.updatedCount).toBe(1);
    expect(fixture.currentTx.entityValue.createMany.mock.calls[0][0].data).toHaveLength(1);
  });

  it.each(["removed", "type", "required", "relation-target"])("rejects incompatible structure: %s", async change => {
    const fixture = await roundTripFixture();
    if (change === "removed") fixture.fields.shift();
    if (change === "type") fixture.fields[0].type = "INTEGER";
    if (change === "required") fixture.fields.push(importField({ id: "new", name: "Nuevo obligatorio", sortOrder: 17 }));
    if (change === "relation-target") fixture.fields.find(field => field.id === "relation")!.config = { targetEntityTypeId: "other", relationKind: "MANY" };
    await expect(fixture.run()).rejects.toThrow(/incompatible|faltantes/);
    expectNoWrites(fixture.currentTx);
  });

  it.each(["id", "identity-note", "version", "metadata", "duplicate", "extra"])("rejects invalid identity or structure: %s", async kind => {
    const fixture = await roundTripFixture();
    const sheet = fixture.workbook.worksheets[0];
    if (kind === "id") sheet.getCell("A2").value = "";
    if (kind === "identity-note") sheet.getCell("A2").note = "other identity";
    if (kind === "version") sheet.getCell("B2").value = "2026-12-14T12:00:01.000Z";
    if (kind === "metadata") fixture.workbook.getWorksheet(ROUND_TRIP_SHEET)!.getCell("A2").value = "altered";
    if (kind === "duplicate") sheet.addRow((sheet.getRow(2).values as unknown[]).slice(1));
    if (kind === "extra") { sheet.getCell(1, 19).value = "Columna desconocida"; sheet.getCell(2, 19).value = "x"; }
    await expect(fixture.run()).rejects.toThrow();
    expectNoWrites(fixture.currentTx);
  });

  it("retains automatic UTC instants while exporting their contract-zone presentation", async () => {
    const fields = [importField(), importField({ id: "captured", name: "Captura", type: "DATETIME", required: false, sortOrder: 2 })];
    const context = { ...importContext(fields), contract: { id: "contract_1", presentationTimeZone: "America/Santiago" } };
    mocks.getAuthorizedRecordEntityType.mockResolvedValue(context);
    const config = { targetEntityTypeId: "entity_1", captureTime: { fieldId: "captured", timeZone: "UTC" } };
    vi.mocked(prisma.appView.findMany).mockResolvedValue([{ config }] as never);
    const original = { id: "record_1", updatedAt: new Date("2026-12-14T15:00:00.000Z"), displayName: "Ana", values: [value("field_name", { textValue: "Ana" }), value("captured", { dateValue: new Date("2026-12-14T15:00:00.000Z") })] };
    entityRecordFindMany.mockResolvedValueOnce([{ id: "record_1" }] as never).mockResolvedValueOnce([original] as never);
    const exported = await generateEntityExport({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported!.buffer as never);
    expect(String(workbook.worksheets[0].getCell("D2").value)).toContain("12:00:00");
    expect(String(workbook.worksheets[0].getCell("D2").value)).toContain("UTC-03:00");
    expect(workbook.worksheets[0].getCell("D2").note).toContain("2026-12-14T15:00:00.000Z");
    workbook.worksheets[0].getCell("D2").value = "alterado";
    const currentTx = tx();
    currentTx.appView.findMany.mockResolvedValue([{ config }] as never);
    entityRecordFindMany.mockResolvedValue([original] as never);
    transaction.mockImplementation(async callback => callback(currentTx as never));
    expect((await importEntityRecords({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1", file: new File([await workbook.xlsx.writeBuffer()], "zonas.xlsx") }))?.updatedCount).toBe(0);
    expectNoWrites(currentTx);
  });

  it("keeps the original 5000-row safety envelope consistent on export", async () => {
    entityRecordFindMany.mockResolvedValueOnce(Array.from({ length: 5001 }, (_, i) => ({ id: `record_${i}` })) as never);
    await expect(generateEntityExport({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1" })).rejects.toThrow("lotes compatibles");
  });

  it("accepts newly appended create rows alongside signed updates", async () => {
    const fields = [importField()];
    const original = { id: "record_1", updatedAt: new Date("2026-12-14T15:00:00.000Z"), displayName: "Ana", values: [value("field_name", { textValue: "Ana" })] };
    mocks.getAuthorizedRecordEntityType.mockResolvedValue(importContext(fields));
    entityRecordFindMany.mockResolvedValueOnce([{ id: "record_1" }] as never).mockResolvedValueOnce([original] as never);
    const exported = await generateEntityExport({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported!.buffer as never);
    workbook.worksheets[0].getCell("C2").value = "Ana editada";
    workbook.worksheets[0].addRow(["", "", "Luis"]);
    const currentTx = tx();
    entityRecordFindMany.mockResolvedValue([original] as never);
    transaction.mockImplementation(async callback => callback(currentTx as never));
    expect(await importEntityRecords({ contractId: "contract_1", entityTypeId: "entity_1", userId: "user_1", file: new File([await workbook.xlsx.writeBuffer()], "mixto.xlsx") })).toEqual({ createdCount: 1, updatedCount: 1, importedCount: 2 });
    expect(currentTx.entityRecord.createMany.mock.calls[0][0].data).toHaveLength(1);
  });

  it("rechecks metadata inside confirmation before performing any write", async () => {
    const fixture = await roundTripFixture();
    fixture.cell("Nombre").value = "Ana editada";
    fixture.currentTx.entityType.findFirst.mockResolvedValue({ ...importContext(fixture.fields).entityType, fields: fixture.fields.map(field => field.id === "name" ? { ...field, required: false } : field) });
    await expect(fixture.run()).rejects.toThrow("definición cambió");
    expectNoWrites(fixture.currentTx);
  });

  it("rejects signed exports from another entity even if their column names match", async () => {
    const fixture = await roundTripFixture();
    await expect(importEntityRecords({ contractId: "other", entityTypeId: "entity_1", userId: "user_1", file: await fixture.file() })).rejects.toThrow("otro contrato");
    expectNoWrites(fixture.currentTx);
  });
});

function expectConfigurationDelegatesNotTouched(currentTx: ReturnType<typeof tx>) {
  expect(currentTx.entityField.update).not.toHaveBeenCalled();
  expect(currentTx.entityField.updateMany).not.toHaveBeenCalled();
  expect(currentTx.entityField.upsert).not.toHaveBeenCalled();
  expect(currentTx.entityType.update).not.toHaveBeenCalled();
  expect(currentTx.entityType.updateMany).not.toHaveBeenCalled();
  expect(currentTx.entityType.upsert).not.toHaveBeenCalled();
  expect(currentTx.fieldOption.create).not.toHaveBeenCalled();
  expect(currentTx.fieldOption.createMany).not.toHaveBeenCalled();
  expect(currentTx.fieldOption.update).not.toHaveBeenCalled();
  expect(currentTx.fieldOption.updateMany).not.toHaveBeenCalled();
  expect(currentTx.fieldOption.upsert).not.toHaveBeenCalled();
}
