import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getEntityRecords, getEntityRecordIdsForSort } from "./entity-records";
import { updateEntityRecordListConfig } from "./entity-config";
import { generateEntityExport } from "./entity-import";
import ExcelJS from "exceljs";
import { prisma } from "./prisma";

const local = process.env.RUN_RECORD_LIST_SORT_POSTGRES_TESTS === "1" ? describe.sequential : describe.skip;
const prefix = "record_sort_" + randomUUID().replaceAll("-", "");
const id = (key: string) => prefix + "_" + key;
const config = { version: 1, sort: [{ fieldId: id("day"), direction: "desc" }, { fieldId: id("instant"), direction: "desc" }] };
const request = (extra = {}) => ({ contractId: id("contract"), entityTypeId: id("entity"), userId: id("admin"), pageSize: 25, ...extra });
const r = (n: number) => id("r" + String(n).padStart(3, "0"));
const expected = [104, ...Array.from({ length: 75 }, (_, i) => 103 - i), ...Array.from({ length: 29 }, (_, i) => 28 - i)].map(r);
let connected = false;

local("record list order on isolated PostgreSQL", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || url.port !== "56841" || url.pathname !== "/opco_sort_synthetic") throw new Error("ISOLATED_DATABASE_REQUIRED");
    const [db] = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    expect(db.name).toBe("opco_sort_synthetic"); connected = true;
    await prisma.organization.create({ data: { id: id("org"), name: "Synthetic order", slug: id("org") } });
    await prisma.user.createMany({ data: ["admin", "member", "outsider"].map(key => ({ id: id(key), email: id(key) + "@example.invalid", passwordHash: "synthetic-no-login" })) });
    await prisma.membership.createMany({ data: [{ organizationId: id("org"), userId: id("admin"), role: "ADMIN" }, { organizationId: id("org"), userId: id("member"), role: "MEMBER" }] });
    await prisma.contract.create({ data: { id: id("contract"), organizationId: id("org"), code: id("contract"), name: "Synthetic", slug: id("contract") } });
    await prisma.entityType.createMany({ data: ["entity", "other"].map(key => ({ id: id(key), contractId: id("contract"), name: key, slug: id(key) })) });
    for (const [key, entity, type] of [["day", "entity", "DATE"], ["instant", "entity", "DATETIME"], ["quantity", "other", "INTEGER"], ["caption", "other", "TEXT"]] as const) {
      await prisma.entityField.create({ data: { id: id(key), entityTypeId: id(entity), key, name: key, type, config: { display: { showInList: true } } } });
    }
    for (let n = 0; n < 105; n++) {
      const late = n < 29;
      const capture = new Date(n === 104 ? "2026-11-29T00:48:16Z" : (late ? Date.parse("2026-11-28T02:00:00Z") : Date.parse("2026-11-28T17:00:00Z")) + (late ? n : n - 29) * 60000);
      const createdAt = new Date(late ? Date.parse("2026-11-29T00:37:00Z") + n * 1000 : capture.getTime() + 2000);
      await prisma.entityRecord.create({ data: { id: r(n), entityTypeId: id("entity"), displayName: "Synthetic " + n, createdAt, updatedAt: createdAt,
        values: { create: [{ entityFieldId: id("day"), dateValue: new Date(late ? "2026-11-27" : "2026-11-28") }, { entityFieldId: id("instant"), dateValue: capture }] } } });
    }
  });
  afterAll(async () => {
    try {
      if (connected) {
        await prisma.organization.deleteMany({ where: { id: id("org") } });
        await prisma.user.deleteMany({ where: { id: { in: [id("admin"), id("member"), id("outsider")] } } });
        expect(await prisma.entityRecord.count({ where: { id: { startsWith: prefix } } })).toBe(0);
      }
    } finally { await prisma.$disconnect(); }
  });

  it("preserves the old order without configuration, then sorts all 105 before five pages without modifying values", async () => {
    const before = await prisma.entityValue.findMany({ where: { entityRecord: { entityTypeId: id("entity") } }, orderBy: { id: "asc" } });
    const old = await getEntityRecords(request());
    expect(old!.listOrder.source).toBe("LEGACY"); expect(old!.records[1].id).toBe(r(28));
    await updateEntityRecordListConfig(id("contract"), id("entity"), id("admin"), config);
    const ids: string[] = [];
    for (let page = 1; page <= 5; page++) {
      const result = await getEntityRecords(request({ page }));
      expect(result!.pagination.totalRecords).toBe(105); expect(result!.sort).toBeNull();
      expect(result!.listOrder.source).toBe("SHARED_DEFAULT"); ids.push(...result!.records.map(row => row.id));
    }
    expect(ids).toEqual(expected); expect(new Set(ids).size).toBe(105);
    expect(await prisma.entityValue.findMany({ where: { entityRecord: { entityTypeId: id("entity") } }, orderBy: { id: "asc" } })).toEqual(before);
  });
  it("overrides temporarily and returns to shared default while preserving search and export", async () => {
    const result = await getEntityRecords(request({ sort: { key: `field:${id("day")}`, direction: "asc" }, query: "Synthetic" }));
    expect(result!.listOrder.source).toBe("USER"); expect(result!.records[0].values.find(v => v.entityFieldId === id("day"))!.dateValue!.toISOString().slice(0, 10)).toBe("2026-11-27");
    const again = await getEntityRecords(request()); expect(again!.records.map(row => row.id)).toEqual(expected.slice(0, 25));
    const absent = await getEntityRecords(request({ query: "does-not-exist" })); expect(absent!.records).toEqual([]); expect(absent!.pagination.totalRecords).toBe(0);
    const ids = await getEntityRecordIdsForSort({ entityTypeId: id("entity"), fields: again!.entityType.fields, defaultConfig: config }); expect(ids.ids).toEqual(expected);
    const exported = await generateEntityExport({ contractId: id("contract"), entityTypeId: id("entity"), userId: id("admin"), query: "Synthetic" });
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(exported!.buffer);
    const exportIds: string[] = []; workbook.worksheets[0].eachRow((row, number) => { if (number > 1) exportIds.push(String(row.getCell(1).value)); });
    expect(exportIds).toEqual(expected);
  });
  it("keeps nulls last for every criterion and uses ID, not display name, for equal values", async () => {
    try {
      for (const [n, day, capture] of [[201, "2026-11-29", "2026-11-29T15:00:00Z"], [202, "2026-11-29", "2026-11-29T15:00:00Z"], [203, "2026-11-29", null], [204, null, "2026-11-30T18:00:00Z"], [205, null, null]] as const) {
        await prisma.entityRecord.create({ data: { id: r(n), entityTypeId: id("entity"), displayName: n === 201 ? "ZZZ" : "AAA", values: { create: [...(day ? [{ entityFieldId: id("day"), dateValue: new Date(day) }] : []), ...(capture ? [{ entityFieldId: id("instant"), dateValue: new Date(capture) }] : [])] } } });
      }
      const first = await getEntityRecords(request()); const last = await getEntityRecords(request({ page: 5 }));
      expect(first!.records.slice(0, 3).map(row => row.id)).toEqual([r(201), r(202), r(203)]);
      expect(last!.records.slice(-2).map(row => row.id)).toEqual([r(204), r(205)]);
    } finally { await prisma.entityRecord.deleteMany({ where: { id: { in: [201, 202, 203, 204, 205].map(r) } } }); }
  });
  it("supports another entity's numeric and text criteria independently", async () => {
    for (const [key, amount, caption] of [["a", 10, "Z"], ["b", 2, "A"], ["c", 10, "A"], ["d", null, "0"]] as const) {
      await prisma.entityRecord.create({ data: { id: id("other_" + key), entityTypeId: id("other"), displayName: key, values: { create: [{ entityFieldId: id("caption"), textValue: caption }, ...(amount == null ? [] : [{ entityFieldId: id("quantity"), integerValue: amount }])] } } });
    }
    await updateEntityRecordListConfig(id("contract"), id("other"), id("admin"), { version: 1, sort: [{ fieldId: id("quantity"), direction: "desc" }, { fieldId: id("caption"), direction: "asc" }] });
    const other = await getEntityRecords(request({ entityTypeId: id("other") }));
    expect(other!.records.map(row => row.id)).toEqual(["c", "a", "b", "d"].map(key => id("other_" + key)));
    expect((await getEntityRecords(request()))!.records.map(row => row.id)).toEqual(expected.slice(0, 25));
  });
  it("rejects foreign fields and unauthorized writers; read access does not grant configuration", async () => {
    await expect(updateEntityRecordListConfig(id("contract"), id("entity"), id("admin"), { version: 1, sort: [{ fieldId: id("quantity"), direction: "asc" }] })).rejects.toThrow(/campo/);
    expect(await updateEntityRecordListConfig(id("contract"), id("entity"), id("member"), null)).toBeNull();
    expect(await getEntityRecords(request({ userId: id("outsider") }))).toBeNull();
    expect((await prisma.entityType.findUniqueOrThrow({ where: { id: id("entity") } })).recordListConfig).toEqual(config);
  });
  it("warns and falls back as a whole after deactivation, preserving metadata and values", async () => {
    try {
      await prisma.entityField.update({ where: { id: id("instant") }, data: { isActive: false } });
      const result = await getEntityRecords(request()); expect(result!.listOrder.issue).toMatch(/no está disponible/);
      expect(result!.listOrder.source).toBe("LEGACY"); expect(result!.records[1].id).toBe(r(28));
      expect(result!.entityType.recordListConfig).toEqual(config);
    } finally { await prisma.entityField.update({ where: { id: id("instant") }, data: { isActive: true } }); }
  });
});
