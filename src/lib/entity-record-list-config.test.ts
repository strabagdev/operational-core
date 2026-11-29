import { describe, expect, it } from "vitest";
import { parseEntityRecordListConfig, validateEntityRecordListConfig, isSortableRecordField } from "./entity-record-list-config";
import { resolveEntityRecordSort } from "./entity-records";

const field = (id: string, type = "DATE", overrides = {}) => ({ id, name: id, type, isActive: true,
  multiple: false, options: [], config: { display: { showInList: true } }, sortOrder: 0, ...overrides }) as never;
const config = { version: 1, sort: [{ fieldId: "day", direction: "desc" }, { fieldId: "instant", direction: "asc" }] };

describe("entity-scoped record list defaults", () => {
  it("keeps ordered IDs and directions, with null/empty defaults opting out", () => {
    expect(parseEntityRecordListConfig(config)).toEqual(config);
    expect(parseEntityRecordListConfig(null)).toBeNull();
    expect(parseEntityRecordListConfig(undefined)).toBeNull();
    expect(parseEntityRecordListConfig({ version: 1, sort: [] })).toBeNull();
  });
  it.each([
    { version: 2, sort: [] }, { version: 1, sort: [{ fieldId: "day", direction: "DESC" }] },
    { version: 1, sort: [{ fieldId: "day", direction: "desc", name: "ignored" }] },
    { version: 1, sort: [config.sort[0], config.sort[0]] }, { version: 1, sort: [], extra: true },
  ])("rejects malformed, duplicated or name-based criteria: %j", value => {
    expect(() => parseEntityRecordListConfig(value)).toThrow();
  });
  it.each(["TEXT", "TEXTAREA", "EMAIL", "PHONE", "URL", "INTEGER", "DECIMAL", "MONEY", "DATE", "DATETIME", "TIME", "BOOLEAN", "SELECT"])("supports %s in the existing typed sorter", type => {
    expect(isSortableRecordField(field("f", type))).toBe(true);
  });
  it.each([field("x", "RELATION"), field("x", "MULTISELECT"), field("x", "FILE"), field("x", "DATE", { isActive: false }), field("x", "TEXT", { multiple: true })])("rejects unsupported/inactive/multiple definitions", f => {
    expect(() => validateEntityRecordListConfig({ version: 1, sort: [{ fieldId: "x", direction: "asc" }] }, [f])).toThrow();
  });
  it("rejects IDs absent from the authorized visible candidates", () => {
    expect(() => validateEntityRecordListConfig(config, [field("day")])).toThrow(/eliminado/);
  });
  it("extends the existing resolver and keeps user order separate", () => {
    const fields = [field("day"), field("instant", "DATETIME")];
    const shared = resolveEntityRecordSort({ fields, defaultConfig: config });
    expect(shared.explicit).toBe(false);
    expect(shared.criteria?.map(x => [x.field.id, x.direction])).toEqual([["day", "desc"], ["instant", "asc"]]);
    expect(resolveEntityRecordSort({ fields, defaultConfig: config, sortKey: "field:instant", direction: "desc" })).toMatchObject({ explicit: true, field: { id: "instant" }, direction: "desc" });
    expect(resolveEntityRecordSort({ fields })).toEqual({ key: "createdAt", direction: "desc", explicit: false });
    expect(resolveEntityRecordSort({ fields, defaultConfig: { version: 1, sort: [{ fieldId: "removed", direction: "desc" }] } })).toMatchObject({ key: "createdAt", issue: expect.stringContaining("no está disponible") });
  });
});
