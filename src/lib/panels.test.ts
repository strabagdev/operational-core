import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { userCanAccessAppView } from "@/lib/app-view-access";
import { latestByRelationRecords } from "@/lib/latest-by-relation";
import { prisma } from "@/lib/prisma";

import { composePanelMetricValues, getApiPanel, panelConfigRevision } from "./panels";

vi.mock("@/lib/app-view-access", () => ({
  userCanAccessAppView: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    appView: {
      findFirst: vi.fn(),
    },
    entityRecord: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    entityType: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

const userCanAccessAppViewMock = vi.mocked(userCanAccessAppView);
const appViewFindFirst = vi.mocked(prisma.appView.findFirst);
const entityTypeFindFirst = vi.mocked(prisma.entityType.findFirst);
const entityTypeFindMany = vi.mocked(prisma.entityType.findMany);
const entityRecordCount = vi.mocked(prisma.entityRecord.count);
const entityRecordFindMany = vi.mocked(prisma.entityRecord.findMany);

beforeEach(() => {
  vi.clearAllMocks();
  userCanAccessAppViewMock.mockResolvedValue(true);
  appViewFindFirst.mockResolvedValue({
    active: true,
    config: panelConfig(),
    contractId: "contract_1",
    icon: null,
    id: "panel_1",
    name: "Panel Operativo",
    slug: "panel-operativo",
    sortOrder: 1,
    type: "PANEL",
  } as never);
  entityTypeFindFirst.mockResolvedValue(panelEntityType() as never);
  entityTypeFindMany.mockResolvedValue([] as never);
  entityRecordCount.mockResolvedValue(1 as never);
  entityRecordFindMany.mockResolvedValue([panelRecord("record_1")] as never);
});

describe("getApiPanel", () => {
  it.each(["asc","desc"] as const)("applies every typed sort criterion before paging, nulls last, stable IDs (%s)",async direction=>{
    const dataset={...panelConfig().datasets[0],sort:[{fieldId:"date_field",direction:"desc"},{fieldId:"revision_field",direction}],transformation:{type:"RECORDS",fieldIds:["date_field","revision_field"],pagination:{pageSize:2}}};
    appViewFindFirst.mockResolvedValue({...panelConfig(),id:"panel_1",name:"Panel",slug:"p",type:"PANEL",config:panelConfig({datasets:[dataset]})} as never);
    const missing={...panelRecord("null"),values:panelRecord("null").values.filter(v=>v.entityFieldId!=="revision_field")};
    const rows=[missing,panelRecord("b","2026-09-05",-2),panelRecord("a","2026-09-05",-2),panelRecord("positive","2026-09-05",10),panelRecord("old","2026-09-04",20)];
    entityRecordFindMany.mockResolvedValue(rows as never);
    const ids:string[]=[];for(const page of [1,2,3]){const result=await getApiPanel({appViewId:"panel_1",contractId:"contract_1",userId:"user_1",query:{page:String(page)}});expect(result.ok).toBe(true);if(result.ok)ids.push(...result.data.datasets[0].rows.map(r=>r.id));}
    expect(ids).toEqual(direction==="asc"?["a","b","positive","null","old"]:["positive","a","b","null","old"]);expect(new Set(ids).size).toBe(5);
  });

  it.each([["RECORDS", false], ["RECORDS", true], ["LATEST_BY_RELATION", false],
    ["LATEST_BY_RELATION", true]] as const)(
    "projects multiple direct relations without multiplying %s rows (filtered: %s)",
    async (type, filtered) => {
      const areaId = "related:area_link:area_name";
      const tagId = "related:tag_link:tag_status";
      const source = {
        ...panelEntityType(),
        fields: [...panelEntityType().fields,
          { id: "area_link", name: "Area", type: "RELATION", isActive: true, key: "area", sortOrder: 8,
            options: [], config: { targetEntityTypeId: "areas", relationKind: "ONE" } },
          { id: "tag_link", name: "Etiquetas", type: "RELATION", isActive: true, key: "tags_rel", sortOrder: 9,
            options: [], config: { targetEntityTypeId: "tags", relationKind: "MANY" } }],
      };
      entityTypeFindFirst.mockResolvedValueOnce(source as never);
      entityTypeFindMany.mockResolvedValueOnce([
        { id: "areas", fields: [{ id: "area_name", name: "Nombre", type: "TEXT", isActive: true, options: [] }] },
        { id: "tags", fields: [{ id: "tag_status", name: "Estado", type: "SELECT", isActive: true,
          options: [{ id: "active_id", label: "Activo", value: "active", isActive: true, sortOrder: 1 }] }] },
      ] as never);
      const link = (sourceFieldId: string, targetRecordId: string, entityTypeId: string) => ({ sourceFieldId,
        targetRecordId, targetRecord: { id: targetRecordId, entityTypeId, displayName: targetRecordId } });
      const rows = ["row_1", "row_2"].map((id, index) => ({ ...panelRecord(id, `2026-09-0${index + 1}`),
        outgoingRelations: [link("area_link", "area_1", "areas"),
          link("tag_link", index ? "tag_2" : "tag_1", "tags"),
          ...(!index ? [link("tag_link", "tag_2", "tags")] : []),
          ...(type === "LATEST_BY_RELATION" ? [link("procedure_field", "group_1", "procedures")] : [])],
      }));
      entityRecordFindMany.mockResolvedValueOnce(rows as never).mockResolvedValueOnce([
        { id: "area_1", entityTypeId: "areas", displayName: "Operaciones", updatedAt: new Date(),
          values: [{ entityFieldId: "area_name", textValue: "Operaciones" }] },
        { id: "tag_1", entityTypeId: "tags", displayName: "Uno", updatedAt: new Date(),
          values: [{ entityFieldId: "tag_status", textValue: "active" }] },
        { id: "tag_2", entityTypeId: "tags", displayName: "Dos", updatedAt: new Date(),
          values: [{ entityFieldId: "tag_status", textValue: "inactive" }] },
      ] as never);
      const transformation = type === "RECORDS"
        ? { type, fieldIds: ["status_field"], pagination: { pageSize: 1 } }
        : { type, fieldIds: ["status_field", "date_field", "procedure_field"],
          relatedEntityTypeId: "procedures", relationFieldId: "procedure_field", orderFieldId: "date_field",
          pagination: { pageSize: 1 } };
      appViewFindFirst.mockResolvedValueOnce({ active: true, contractId: "contract_1", id: "panel_1",
        name: "Panel", slug: "panel", type: "PANEL", config: panelConfig({
          filters: [{ id: "tag_filter", label: "Estado", valueType: "OPTION" }],
          datasets: [{ id: "records", source: { type: "ENTITY", entityTypeId: "versions" }, transformation,
            relatedFields: [{ relationFieldId: "area_link", fieldId: "area_name" },
              { relationFieldId: "tag_link", fieldId: "tag_status" }],
            filters: [{ type: "PANEL_FILTER", filterId: "tag_filter", fieldId: tagId, operator: "EQ" }] }],
          metrics: [{ id: "by_area", name: "Area", datasetId: "records", aggregation: "COUNT", filterIds: [],
            conditions: [{ fieldId: areaId, operator: "EQUALS", value: { type: "TEXT", value: "Operaciones" } }] },
          { id: "filtered", name: "Filtrados", datasetId: "records", aggregation: "COUNT", filterIds: ["tag_filter"] }],
          modules: [{ id: "table", datasetId: "records", visualization: { type: "TABLE", config: {
            columns: [{ fieldId: areaId }, { fieldId: tagId }] } }, layout: { x: 0, y: 0, w: 12, h: 6 } }],
        }) } as never);
      const result = await getApiPanel({ appViewId: "panel_1", contractId: "contract_1",
        query: filtered ? { filters: JSON.stringify({ tag_filter: "active_id" }) } : {}, userId: "user_1" });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.data.datasets[0]?.pagination.total).toBe(type === "RECORDS" && !filtered ? 2 : 1);
      expect(result.data.datasets[0]?.schema.fields.map((field) => field.id)).toContain(tagId);
      expect(result.data.datasets[0]?.rows[0]?.values).toMatchObject({ [areaId]: "Operaciones" });
      expect(result.data.datasets[0]?.rows[0]?.values[tagId]).toEqual(type === "LATEST_BY_RELATION" && !filtered
        ? ["inactive"] : ["active", "inactive"]);
      expect(result.data.metrics[0]?.value).toBe(type === "RECORDS" ? 2 : 1);
      expect(result.data.metrics[1]?.value).toBe(type === "RECORDS" && !filtered ? 2 : 1);
      expect(entityRecordFindMany).toHaveBeenCalledTimes(2);
      expect(entityRecordFindMany.mock.calls[1]?.[0]).toMatchObject({ where: { id: { in: expect.arrayContaining(["area_1", "tag_1", "tag_2"]) } } });
    },
  );
  it.each([
    ["ADD", 2.5, 1.25, 3.75],
    ["SUBTRACT", 2.5, 4, -1.5],
    ["MULTIPLY", -2, 1.5, -3],
    ["DIVIDE", 3, 4, 0.75],
    ["DIVIDE", 0, 4, 0],
  ] as const)("composes numeric metrics with %s", (operation, a, b, expected) => {
    expect(composePanelMetricValues(a, b, operation)).toEqual({ value: expected, reason: null });
  });

  it("keeps missing, invalid, and zero-divisor operands unavailable", () => {
    expect(composePanelMetricValues(null, 2, "ADD").value).toBeNull();
    expect(composePanelMetricValues("2", 2, "ADD").value).toBeNull();
    expect(composePanelMetricValues(Infinity, 2, "ADD").value).toBeNull();
    expect(composePanelMetricValues(2, 0, "DIVIDE")).toEqual({ value: null, reason: "No se puede dividir por cero." });
    expect(composePanelMetricValues(Number.MAX_VALUE, 2, "MULTIPLY").value).toBeNull();
  });

  it("combines full metrics from two datasets in one filtered execution", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        filters: [{ id: "status", valueType: "OPTION" }],
        datasets: [
          { id: "records", source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [{ type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" }],
            transformation: { type: "RECORDS", fieldIds: ["status_field", "decimal_field"], pagination: { pageSize: 1 } } },
          { id: "other", source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [{ type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" }],
            transformation: { type: "RECORDS", fieldIds: ["status_field", "decimal_field"], pagination: { pageSize: 1 } } },
        ],
        metrics: [
          { id: "a", name: "Filtrados", datasetId: "records", aggregation: "COUNT", filterIds: ["status"] },
          { id: "b", name: "Total", datasetId: "other", aggregation: "SUM", fieldId: "decimal_field", filterIds: [] },
        ],
        modules: [{ id: "combined", datasetId: "records", visualization: { type: "KPI", config: {
          composition: { metricAId: "a", metricBId: "b", operation: "SUBTRACT" }, label: "Diferencia", format: "DECIMAL",
        } }, layout: { x: 0, y: 0, w: 2, h: 2 } }],
      }),
      contractId: "contract_1", id: "panel_1", name: "Panel", slug: "panel", type: "PANEL",
    } as never);
    const rows = [panelRecord("one", "2026-09-01", 1, "vigente", new Prisma.Decimal("1.2")),
      panelRecord("two", "2026-09-02", 2, "e1", new Prisma.Decimal("2.3"))];
    entityRecordFindMany.mockResolvedValueOnce(rows as never).mockResolvedValueOnce(rows as never);
    const result = await getApiPanel({ appViewId: "panel_1", contractId: "contract_1",
      query: { datasetId: "records", filters: JSON.stringify({ status: "status_current" }), pageSize: "1" }, userId: "user_1" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows).toHaveLength(1);
    expect(result.data.metrics.map((metric) => [metric.id, metric.value])).toEqual([["a", 1], ["b", 3.5]]);
    expect(result.data.moduleResults).toEqual([{ moduleId: "combined", value: -2.5, reason: null }]);
    expect(entityRecordFindMany).toHaveBeenCalledTimes(2);
  });

  it("keeps the primary dataset available when the secondary operand cannot load", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true, contractId: "contract_1", id: "panel_1", name: "Panel", slug: "panel", type: "PANEL",
      config: panelConfig({
        datasets: [panelConfig().datasets[0], { id: "other", source: { type: "ENTITY", entityTypeId: "versions" },
          transformation: { type: "RECORDS", fieldIds: ["revision_field"] } }],
        metrics: [{ id: "a", name: "A", datasetId: "records", aggregation: "COUNT", filterIds: [] },
          { id: "b", name: "B", datasetId: "other", aggregation: "COUNT", filterIds: [] }],
        modules: [panelConfig().modules[0], { id: "combined", datasetId: "records", visualization: { type: "KPI", config: {
          composition: { metricAId: "a", metricBId: "b", operation: "DIVIDE" }, label: "Razón", format: "PERCENT", percentScale: "RATIO",
        } }, layout: { x: 0, y: 6, w: 2, h: 2 } }],
      }),
    } as never);
    entityTypeFindFirst.mockResolvedValueOnce(panelEntityType() as never).mockResolvedValueOnce(null as never);
    const result = await getApiPanel({ appViewId: "panel_1", contractId: "contract_1", query: {}, userId: "user_1" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows).toHaveLength(1);
    expect(result.data.metrics).toMatchObject([{ id: "a", value: 1 }]);
    expect(result.data.moduleResults).toEqual([{
      moduleId: "combined", value: null, reason: "No se pudo cargar la métrica B con esta selección.",
    }]);
  });

  it("does not request a secondary dataset with a pending required filter", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true, contractId: "contract_1", id: "panel_1", name: "Panel", slug: "panel", type: "PANEL",
      config: panelConfig({
        filters: [{ id: "selection", label: "Periodo", valueType: "DATE", required: true }],
        datasets: [panelConfig().datasets[0], { id: "other", source: { type: "ENTITY", entityTypeId: "versions" },
          filters: [{ type: "PANEL_FILTER", filterId: "selection", fieldId: "date_field", operator: "EQ" }],
          transformation: { type: "RECORDS", fieldIds: ["date_field"] } }],
        metrics: [{ id: "a", name: "A", datasetId: "records", aggregation: "COUNT", filterIds: [] },
          { id: "b", name: "B", datasetId: "other", aggregation: "COUNT", filterIds: [] }],
        modules: [{ id: "combined", datasetId: "records", visualization: { type: "KPI", config: {
          composition: { metricAId: "a", metricBId: "b", operation: "ADD" }, label: "Total", format: "NUMBER",
        } }, layout: { x: 0, y: 0, w: 2, h: 2 } }],
      }),
    } as never);
    const result = await getApiPanel({ appViewId: "panel_1", contractId: "contract_1", query: {}, userId: "user_1" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.moduleResults).toEqual([{ moduleId: "combined", value: null,
      reason: "Selecciona Periodo para calcular la métrica B." }]);
    expect(entityTypeFindFirst).toHaveBeenCalledTimes(1);
  });

  it("preserves a typed DATETIME filter value instead of converting it to an empty date", async () => {
    appViewFindFirst.mockResolvedValueOnce({ active: true, contractId: "contract_1", id: "panel_1",
      name: "Panel", slug: "panel", type: "PANEL", config: panelConfig({
        filters: [{ id: "instant", valueType: "DATE", required: true }],
        datasets: [{ id: "records", source: { type: "ENTITY", entityTypeId: "versions" },
          filters: [{ type: "PANEL_FILTER", filterId: "instant", fieldId: "date_field", operator: "EQ" }],
          transformation: { type: "RECORDS", fieldIds: ["date_field"] } }],
      }) } as never);
    const entity = panelEntityType();
    entityTypeFindFirst.mockResolvedValueOnce({ ...entity, fields: entity.fields.map((field) => field.id === "date_field"
      ? { ...field, type: "DATETIME" } : field) } as never);
    const instant = "2026-09-02T12:30:00.000Z";
    const result = await getApiPanel({ appViewId: "panel_1", contractId: "contract_1",
      query: { filters: JSON.stringify({ instant }) }, userId: "user_1" });
    expect(result.ok).toBe(true);
    expect(JSON.stringify(entityRecordFindMany.mock.calls[0]?.[0]?.where)).toContain(instant);
  });
  it("authorizes the AppView and returns a RECORDS dataset keyed by stable field ids", async () => {
    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { page: "1", pageSize: "10" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(userCanAccessAppViewMock).toHaveBeenCalledWith({
      appViewId: "panel_1",
      contractId: "contract_1",
      userId: "user_1",
    });
    expect(appViewFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { active: true, contractId: "contract_1", id: "panel_1", type: "PANEL" },
    }));
    expect(entityTypeFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { contractId: "contract_1", id: "versions", isActive: true },
    }));
    expect(entityRecordFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ entityTypeId: "versions" }),
    }));
    expect(result.data.datasets[0]?.schema.fields.map((field) => field.id)).toEqual([
      "status_field",
      "date_field",
    ]);
    expect(result.data.datasets[0]?.rows[0]?.values).toEqual({
      status_field: "vigente",
      date_field: "2026-09-05",
    });
    expect(result.data.configRevision).toHaveLength(64);
    expect(typeof result.data.calculatedAt).toBe("string");
    expect(result.data.metrics).toEqual([]);
  });

  it("executes legacy PANEL configs with overlapping modules for read compatibility", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        modules: [
          {
            id: "kpi-1",
            title: "Indicador",
            datasetId: "records",
            visualization: {
              type: "KPI",
              config: { metricId: "total-registros", label: "Total", format: "NUMBER" },
            },
            layout: { x: 0, y: 1, w: 4, h: 2 },
          },
          panelConfig().modules[0],
        ],
        metrics: [
          { id: "total-registros", name: "Total", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { page: "1", pageSize: "10" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.modules.map((module) => module.layout)).toEqual([
      { x: 0, y: 1, w: 4, h: 2 },
      { x: 0, y: 0, w: 12, h: 6 },
    ]);
  });

  it("calculates COUNT metrics for RECORDS over all filtered rows instead of the visible page", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field", "date_field"],
              pagination: { pageSize: 1 },
            },
          },
        ],
        metrics: [
          { id: "total-registros", name: "Total", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [] },
        ],
        modules: [
          panelConfig().modules[0],
          {
            id: "total-kpi",
            title: "Total",
            datasetId: "records",
            visualization: {
              type: "KPI",
              config: { metricId: "total-registros", label: "Total", format: "NUMBER" },
            },
            layout: { x: 0, y: 6, w: 4, h: 2 },
          },
          {
            id: "total-kpi-copy",
            title: "Total copia",
            datasetId: "records",
            visualization: {
              type: "KPI",
              config: { metricId: "total-registros", label: "Total", format: "NUMBER" },
            },
            layout: { x: 4, y: 6, w: 4, h: 2 },
          },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_1", "2026-09-05"),
      panelRecord("record_2", "2026-09-06"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { page: "1", pageSize: "1" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows).toHaveLength(1);
    expect(result.data.metrics).toEqual([
      expect.objectContaining({
        id: "total-registros",
        datasetId: "records",
        value: 2,
        valueType: "NUMBER",
      }),
    ]);
    expect(entityRecordFindMany).toHaveBeenCalledTimes(1);
  });

  it("returns only metrics for the executed dataset without executing other datasets", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            transformation: { type: "RECORDS", fieldIds: ["status_field"], pagination: { pageSize: 1 } },
          },
          {
            id: "latest-procedures",
            source: { type: "ENTITY", entityTypeId: "versions" },
            transformation: {
              type: "LATEST_BY_RELATION",
              relatedEntityTypeId: "procedures",
              relationFieldId: "procedure_field",
              orderFieldId: "date_field",
              fieldIds: ["procedure_field", "status_field", "date_field"],
            },
          },
        ],
        metrics: [
          { id: "records-count", name: "Registros", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [] },
          { id: "latest-count", name: "Últimos", datasetId: "latest-procedures", aggregation: "COUNT", fieldId: null, filterIds: [] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_1"),
      panelRecord("record_2"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { datasetId: "records", pageSize: "1" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets.map((dataset) => dataset.id)).toEqual(["records"]);
    expect(result.data.metrics.map((metric) => metric.id)).toEqual(["records-count"]);
    expect(result.data.metrics[0]?.value).toBe(2);
    expect(entityTypeFindFirst).toHaveBeenCalledTimes(1);
    expect(entityRecordFindMany).toHaveBeenCalledTimes(1);
  });

  it("calculates COUNT for LATEST_BY_RELATION after grouping related records", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: latestByRelationPanelConfig({
        metrics: [
          { id: "procedures-current", name: "Procedimientos", datasetId: "latest-procedures", aggregation: "COUNT", fieldId: null, filterIds: [] },
        ],
        modules: [
          ...latestByRelationPanelConfig().modules,
          {
            id: "procedures-kpi",
            title: "Procedimientos",
            datasetId: "latest-procedures",
            visualization: {
              type: "KPI",
              config: { metricId: "procedures-current", label: "Procedimientos", format: "INTEGER" },
            },
            layout: { x: 0, y: 6, w: 4, h: 2 },
          },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      latestPanelRecord("version_2", "procedure_1", "2026-09-02"),
      latestPanelRecord("version_1", "procedure_1", "2026-09-01"),
      latestPanelRecord("version_3", "procedure_2", "2026-09-03"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { datasetId: "latest-procedures" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.pagination.total).toBe(2);
    expect(result.data.metrics[0]).toMatchObject({ id: "procedures-current", value: 2 });
  });

  it("applies metric PANEL filters before LATEST_BY_RELATION grouping and aggregation", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: latestByRelationPanelConfig({
        filters: [{ id: "status", valueType: "OPTION" }],
        datasets: [
          {
            id: "latest-procedures",
            source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [
              { type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" },
            ],
            transformation: {
              type: "LATEST_BY_RELATION",
              relatedEntityTypeId: "procedures",
              relationFieldId: "procedure_field",
              orderFieldId: "date_field",
              fieldIds: ["procedure_field", "status_field", "revision_field", "date_field"],
              pagination: { pageSize: 1 },
            },
          },
        ],
        metrics: [
          { id: "current-procedures", name: "Vigentes", datasetId: "latest-procedures", aggregation: "COUNT", fieldId: null, filterIds: ["status"] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      latestPanelRecord("version_newer_but_not_current", "procedure_1", "2026-09-03", undefined, "vencido"),
      latestPanelRecord("version_current", "procedure_1", "2026-09-02", undefined, "vigente"),
      latestPanelRecord("version_other_current", "procedure_2", "2026-09-01", undefined, "vigente"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { filters: JSON.stringify({ status: "status_current" }), page: "1", pageSize: "1" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.pagination.total).toBe(2);
    expect(result.data.datasets[0]?.rows.map((row) => row.id)).toEqual(["version_current"]);
    expect(result.data.metrics[0]).toMatchObject({ id: "current-procedures", value: 2 });
  });


  it("calculates COUNT_VALUES, COUNT_DISTINCT, SUM, AVG, MIN, and MAX metrics", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field", "date_field", "revision_field", "decimal_field", "boolean_field"],
              pagination: { pageSize: 2 },
            },
          },
        ],
        metrics: [
          { id: "status-values", name: "Valores", datasetId: "records", aggregation: "COUNT_VALUES", fieldId: "status_field", filterIds: [] },
          { id: "status-distinct", name: "Distintos", datasetId: "records", aggregation: "COUNT_DISTINCT", fieldId: "status_field", filterIds: [] },
          { id: "boolean-values", name: "Booleanos", datasetId: "records", aggregation: "COUNT_VALUES", fieldId: "boolean_field", filterIds: [] },
          { id: "boolean-distinct", name: "Booleanos distintos", datasetId: "records", aggregation: "COUNT_DISTINCT", fieldId: "boolean_field", filterIds: [] },
          { id: "revision-sum", name: "Suma", datasetId: "records", aggregation: "SUM", fieldId: "revision_field", filterIds: [] },
          { id: "revision-avg", name: "Promedio", datasetId: "records", aggregation: "AVG", fieldId: "revision_field", filterIds: [] },
          { id: "revision-min", name: "Revisión mínima", datasetId: "records", aggregation: "MIN", fieldId: "revision_field", filterIds: [] },
          { id: "revision-max", name: "Revisión máxima", datasetId: "records", aggregation: "MAX", fieldId: "revision_field", filterIds: [] },
          { id: "decimal-sum", name: "Suma decimal", datasetId: "records", aggregation: "SUM", fieldId: "decimal_field", filterIds: [] },
          { id: "decimal-avg", name: "Promedio decimal", datasetId: "records", aggregation: "AVG", fieldId: "decimal_field", filterIds: [] },
          { id: "date-min", name: "Mínimo", datasetId: "records", aggregation: "MIN", fieldId: "date_field", filterIds: [] },
          { id: "date-max", name: "Máximo", datasetId: "records", aggregation: "MAX", fieldId: "date_field", filterIds: [] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_1", "2026-09-05", 0, "vigente", new Prisma.Decimal("1.25"), false),
      panelRecord("record_2", "2026-09-06", 3, "vigente", new Prisma.Decimal("2.75"), true),
      panelRecord("record_3", "2026-09-01", 5, "vencido", new Prisma.Decimal("3"), false),
      panelRecord("record_4", "2026-09-10", 10, "", new Prisma.Decimal("4"), true),
      panelRecord("record_5", "2026-09-08", 2, null, new Prisma.Decimal("5"), false),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { page: "1", pageSize: "2" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows).toHaveLength(2);
    expect(Object.fromEntries(result.data.metrics.map((metric) => [metric.id, metric.value]))).toEqual({
      "status-values": 3,
      "status-distinct": 2,
      "boolean-values": 5,
      "boolean-distinct": 2,
      "revision-sum": 20,
      "revision-avg": 4,
      "revision-min": 0,
      "revision-max": 10,
      "decimal-sum": 16,
      "decimal-avg": 3.2,
      "date-min": "2026-09-01",
      "date-max": "2026-09-10",
    });
    expect(result.data.metrics.find((metric) => metric.id === "date-min")?.valueType).toBe("DATE");
  });

  it("applies optional PANEL filters only to metrics that include the filter id", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        filters: [{ id: "status", valueType: "OPTION" }],
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [
              { type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" },
            ],
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field", "date_field"],
              pagination: { pageSize: 1 },
            },
          },
        ],
        metrics: [
          { id: "all-records", name: "Todos", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [] },
          { id: "filtered-records", name: "Filtrados", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: ["status"] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_1", "2026-09-05", 1, "vigente"),
      panelRecord("record_2", "2026-09-06", 2, "vigente"),
      panelRecord("record_3", "2026-09-07", 3, "vencido"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { filters: JSON.stringify({ status: "status_current" }), pageSize: "1" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.pagination.total).toBe(2);
    expect(Object.fromEntries(result.data.metrics.map((metric) => [metric.id, metric.value]))).toEqual({
      "all-records": 3,
      "filtered-records": 2,
    });
    expect(entityRecordFindMany).toHaveBeenCalledTimes(1);
  });

  it("applies SELECT metric conditions without changing TABLE rows", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        metrics: [
          {
            id: "status-e1",
            name: "E1",
            datasetId: "records",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
            conditions: [
              { fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "status_e1" } },
            ],
          },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_e1", "2026-09-01", 1, "e1"),
      panelRecord("record_e2", "2026-09-02", 2, "e2"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: {},
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.pagination.total).toBe(2);
    expect(result.data.metrics[0]).toMatchObject({ id: "status-e1", value: 1 });
  });

  it("applies KPI conditions after LATEST_BY_RELATION grouping", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: latestByRelationPanelConfig({
        metrics: [
          {
            id: "procedures-e1",
            name: "E1",
            datasetId: "latest-procedures",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
            conditions: [
              { fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "status_e1" } },
            ],
          },
          {
            id: "procedures-e2",
            name: "E2",
            datasetId: "latest-procedures",
            aggregation: "COUNT",
            fieldId: null,
            filterIds: [],
            conditions: [
              { fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "status_e2" } },
            ],
          },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      latestPanelRecord("version_old_e1", "procedure_1", "2026-09-01", undefined, "e1"),
      latestPanelRecord("version_latest_e2", "procedure_1", "2026-09-02", undefined, "e2"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { datasetId: "latest-procedures" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows.map((row) => row.id)).toEqual(["version_latest_e2"]);
    expect(Object.fromEntries(result.data.metrics.map((metric) => [metric.id, metric.value]))).toEqual({
      "procedures-e1": 0,
      "procedures-e2": 1,
    });
    expect(entityRecordFindMany).toHaveBeenCalledTimes(1);
  });

  it("supports metric condition operators, empty semantics, typed zero, and false", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field", "revision_field", "boolean_field", "date_field"],
              pagination: { pageSize: 2 },
            },
          },
        ],
        metrics: [
          { id: "eq-e1", name: "EQ", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "status_e1" } }] },
          { id: "neq-e1", name: "NEQ", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "status_field", operator: "NOT_EQUALS", value: { type: "OPTION", optionId: "status_e1" } }] },
          { id: "in-status", name: "IN", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "status_field", operator: "IN", values: [{ type: "OPTION", optionId: "status_e1" }, { type: "OPTION", optionId: "status_e2" }] }] },
          { id: "not-in-status", name: "NOT IN", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "status_field", operator: "NOT_IN", values: [{ type: "OPTION", optionId: "status_e1" }] }] },
          { id: "empty-status", name: "Empty", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "status_field", operator: "IS_EMPTY" }] },
          { id: "zero-revision", name: "Zero", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "revision_field", operator: "EQUALS", value: { type: "NUMBER", value: 0 } }] },
          { id: "false-flag", name: "False", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "boolean_field", operator: "EQUALS", value: { type: "BOOLEAN", value: false } }] },
          { id: "date-match", name: "Date", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "date_field", operator: "EQUALS", value: { type: "DATE", value: "2026-09-02" } }] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_e1", "2026-09-01", 0, "e1", new Prisma.Decimal("1.2"), false),
      panelRecord("record_e2", "2026-09-02", 2, "e2"),
      panelRecord("record_empty", "2026-09-03", 3, null),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { page: "1", pageSize: "2" },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows).toHaveLength(2);
    expect(Object.fromEntries(result.data.metrics.map((metric) => [metric.id, metric.value]))).toEqual({
      "eq-e1": 1,
      "neq-e1": 2,
      "in-status": 2,
      "not-in-status": 2,
      "empty-status": 1,
      "zero-revision": 1,
      "false-flag": 1,
      "date-match": 1,
    });
  });

  it("supports MULTISELECT metric conditions and selected interactive filters", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        filters: [{ id: "tags", valueType: "OPTION" }],
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [{ type: "PANEL_FILTER", filterId: "tags", fieldId: "tags_field", operator: "IN" }],
            transformation: {
              type: "RECORDS",
              fieldIds: ["tags_field", "date_field"],
              pagination: { pageSize: 25 },
            },
          },
        ],
        metrics: [
          { id: "tag-a", name: "Tag A", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "tags_field", operator: "EQUALS", value: { type: "OPTION", optionId: "tag_a" } }] },
          { id: "tag-b-in", name: "Tag B", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "tags_field", operator: "IN", values: [{ type: "OPTION", optionId: "tag_b" }] }] },
          { id: "tag-b-interactive", name: "Tag B interactivo", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: ["tags"] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    const recordA = panelRecord("record_a");
    const recordAB = panelRecord("record_ab");

    entityRecordFindMany.mockResolvedValueOnce([
      { ...recordA, values: [...recordA.values, { entityFieldId: "tags_field", jsonValue: ["a"] }] },
      { ...recordAB, values: [...recordAB.values, { entityFieldId: "tags_field", jsonValue: ["a", "b"] }] },
      panelRecord("record_empty_tags"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { filters: JSON.stringify({ tags: "b" }) },
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.fromEntries(result.data.metrics.map((metric) => [metric.id, metric.value]))).toEqual({
      "tag-a": 2,
      "tag-b-in": 1,
      "tag-b-interactive": 1,
    });
  });

  it("intersects selected optional filters with fixed COUNT metric conditions", async () => {
    appViewFindFirst.mockResolvedValue({
      active: true,
      config: panelConfig({
        filters: [{ id: "sex", valueType: "OPTION" }],
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [{ type: "PANEL_FILTER", filterId: "sex", fieldId: "sex_field", operator: "EQ" }],
            transformation: {
              type: "RECORDS",
              fieldIds: ["sex_field", "status_field", "date_field"],
              pagination: { pageSize: 25 },
            },
          },
        ],
        metrics: [
          { id: "total", name: "Total", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: ["sex"], conditions: [] },
          { id: "current", name: "Vigentes", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: ["sex"], conditions: [{ fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "status_current" } }] },
          { id: "unlinked-current", name: "Vigentes sin sexo", datasetId: "records", aggregation: "COUNT", fieldId: null, filterIds: [], conditions: [{ fieldId: "status_field", operator: "EQUALS", value: { type: "OPTION", optionId: "status_current" } }] },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityTypeFindFirst.mockResolvedValue({
      ...panelEntityType(),
      fields: [...panelEntityType().fields, {
        config: null,
        id: "sex_field",
        isActive: true,
        key: "sexo",
        name: "Sexo",
        options: [
          { id: "sex_m", isActive: true, label: "M", sortOrder: 1, value: "M" },
          { id: "sex_f", isActive: true, label: "F", sortOrder: 2, value: "F" },
        ],
        sortOrder: 8,
        type: "SELECT",
      }],
    } as never);
    const records = [
      { ...panelRecord("m_current_1", "2026-09-01", 1, "vigente"), values: [...panelRecord("m_current_1", "2026-09-01", 1, "vigente").values, { entityFieldId: "sex_field", textValue: "M" }] },
      { ...panelRecord("m_current_2", "2026-09-02", 1, "vigente"), values: [...panelRecord("m_current_2", "2026-09-02", 1, "vigente").values, { entityFieldId: "sex_field", textValue: "M" }] },
      { ...panelRecord("m_other", "2026-09-03", 1, "e1"), values: [...panelRecord("m_other", "2026-09-03", 1, "e1").values, { entityFieldId: "sex_field", textValue: "M" }] },
      { ...panelRecord("f_current", "2026-09-04", 1, "vigente"), values: [...panelRecord("f_current", "2026-09-04", 1, "vigente").values, { entityFieldId: "sex_field", textValue: "F" }] },
      { ...panelRecord("f_other_1", "2026-09-05", 1, "e1"), values: [...panelRecord("f_other_1", "2026-09-05", 1, "e1").values, { entityFieldId: "sex_field", textValue: "F" }] },
      { ...panelRecord("f_other_2", "2026-09-06", 1, "e2"), values: [...panelRecord("f_other_2", "2026-09-06", 1, "e2").values, { entityFieldId: "sex_field", textValue: "F" }] },
    ];
    entityRecordFindMany.mockResolvedValue(records as never);

    const valuesFor = async (filters?: Record<string, unknown>) => {
      const result = await getApiPanel({
        appViewId: "panel_1",
        contractId: "contract_1",
        query: filters ? { filters: JSON.stringify(filters) } : {},
        userId: "user_1",
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return {};
      return Object.fromEntries(result.data.metrics.map((metric) => [metric.id, metric.value]));
    };

    await expect(valuesFor()).resolves.toEqual({ total: 6, current: 3, "unlinked-current": 3 });
    await expect(valuesFor({ sex: "sex_m" })).resolves.toEqual({ total: 3, current: 2, "unlinked-current": 3 });
    await expect(valuesFor({ sex: "sex_f" })).resolves.toEqual({ total: 3, current: 1, "unlinked-current": 3 });
    await expect(valuesFor({})).resolves.toEqual({ total: 6, current: 3, "unlinked-current": 3 });
  });

  it("applies PANEL_FILTER bindings before pagination", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        filters: [{ id: "status", valueType: "OPTION", required: true }],
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [
              { type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" },
            ],
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field", "date_field"],
              pagination: { pageSize: 25 },
            },
          },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);

    await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: { filters: JSON.stringify({ status: "status_current" }) },
      userId: "user_1",
    });

    expect(entityRecordFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([
          {
            values: {
              some: {
                entityFieldId: "status_field",
                textValue: "vigente",
              },
            },
          },
        ]),
      }),
    }));
  });

  it("sorts RECORDS datasets by configured field before paginating the response", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            sort: [{ fieldId: "date_field", direction: "desc" }],
            transformation: {
              type: "RECORDS",
              fieldIds: ["status_field", "date_field"],
              pagination: { pageSize: 1 },
            },
          },
        ],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      panelRecord("record_old", "2026-09-01"),
      panelRecord("record_new", "2026-09-05"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: {},
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.datasets[0]?.rows.map((row) => row.id)).toEqual(["record_new"]);
    expect(result.data.datasets[0]?.pagination).toMatchObject({
      page: 1,
      pageSize: 1,
      total: 2,
      hasMore: true,
    });
  });

  it("returns a 400 when required panel filters are missing", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: panelConfig({
        filters: [{ id: "status", valueType: "OPTION", required: true }],
        datasets: [
          {
            id: "records",
            source: { type: "ENTITY", entityTypeId: "versions" },
            filters: [
              { type: "PANEL_FILTER", filterId: "status", fieldId: "status_field", operator: "EQ" },
            ],
            transformation: { type: "RECORDS", fieldIds: ["status_field"] },
          },
        ],
        metrics: [
          { id: "a", name: "A", datasetId: "records", aggregation: "COUNT", filterIds: [] },
          { id: "b", name: "B", datasetId: "records", aggregation: "COUNT", filterIds: [] },
        ],
        modules: [{ id: "combined", datasetId: "records", visualization: { type: "KPI", config: {
          composition: { metricAId: "a", metricBId: "b", operation: "ADD" }, label: "Total", format: "NUMBER",
        } }, layout: { x: 0, y: 0, w: 2, h: 2 } }],
      }),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Panel Operativo",
      slug: "panel-operativo",
      sortOrder: 1,
      type: "PANEL",
    } as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: {},
      userId: "user_1",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(400);
    expect(entityRecordFindMany).not.toHaveBeenCalled();
  });

  it("reduces LATEST_BY_RELATION rows after configured filters and resolves ties by record id", async () => {
    appViewFindFirst.mockResolvedValueOnce({
      active: true,
      config: latestByRelationPanelConfig(),
      contractId: "contract_1",
      icon: null,
      id: "panel_1",
      name: "Dashboard Procedimientos",
      slug: "dashboard-procedimientos",
      sortOrder: 1,
      type: "PANEL",
    } as never);
    entityRecordFindMany.mockResolvedValueOnce([
      latestPanelRecord("version_2", "procedure_1", "2026-09-02"),
      latestPanelRecord("version_1", "procedure_1", "2026-09-01"),
      latestPanelRecord("version_a", "procedure_2", "2026-09-03"),
      latestPanelRecord("version_b", "procedure_2", "2026-09-03"),
    ] as never);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: {},
      userId: "user_1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(entityRecordFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([
          expect.objectContaining({
            values: expect.objectContaining({
              some: expect.objectContaining({ entityFieldId: "status_field" }),
            }),
          }),
        ]),
      }),
    }));
    expect(result.data.datasets[0]?.rows.map((row) => row.id)).toEqual(["version_a", "version_2"]);
    expect(result.data.modules[0]?.visualization.type).toBe("TABLE");
    if (result.data.modules[0]?.visualization.type !== "TABLE") return;
    expect(result.data.modules[0].visualization.config.columns.map((column) => column.fieldId)).toEqual([
      "procedure_field",
      "status_field",
      "revision_field",
      "date_field",
    ]);
  });

  it("returns forbidden when the assigned AppView access check fails", async () => {
    userCanAccessAppViewMock.mockResolvedValueOnce(false);

    const result = await getApiPanel({
      appViewId: "panel_1",
      contractId: "contract_1",
      query: {},
      userId: "user_1",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(403);
    expect(appViewFindFirst).not.toHaveBeenCalled();
  });
});

describe("panelConfigRevision", () => {
  it("is stable for equal configs and changes when configuration changes", () => {
    expect(panelConfigRevision({ type: "PANEL", ...panelConfig() } as never)).toBe(panelConfigRevision({ type: "PANEL", ...panelConfig() } as never));
    expect(panelConfigRevision({ type: "PANEL", ...panelConfig() } as never)).not.toBe(panelConfigRevision({ type: "PANEL", ...panelConfig({
      layout: { columns: 6 },
    }) } as never));
    expect(panelConfigRevision({ type: "PANEL", ...panelConfig() } as never)).not.toBe(panelConfigRevision({ type: "PANEL", ...panelConfig({
      datasets: [{ ...panelConfig().datasets[0], relatedFields: [{ relationFieldId: "link", fieldId: "target_field" }] }],
    }) } as never));
  });
});

describe("latestByRelationRecords", () => {
  it("selects the latest record by configured order field without using timestamps", () => {
    const records = [
      latestPanelRecord("version_old_updated_later", "procedure_1", "2026-09-01", new Date("2026-09-10T00:00:00.000Z")),
      latestPanelRecord("version_new", "procedure_1", "2026-09-03", new Date("2026-09-03T00:00:00.000Z")),
    ];

    expect(latestByRelationRecords({
      orderFieldId: "date_field",
      records,
      relationFieldId: "procedure_field",
    }).map((record) => record.id)).toEqual(["version_new"]);
  });
});

function panelConfig(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    layout: { columns: 12 },
    filters: [],
    datasets: [
      {
        id: "records",
        source: { type: "ENTITY", entityTypeId: "versions" },
        transformation: {
          type: "RECORDS",
          fieldIds: ["status_field", "date_field"],
          pagination: { pageSize: 25 },
        },
      },
    ],
    metrics: [],
    calculatedFields: [],
    modules: [
      {
        id: "table",
        datasetId: "records",
        visualization: {
          type: "TABLE",
          config: {
            columns: [
              { fieldId: "status_field" },
              { fieldId: "date_field", format: "DD-MM-YYYY" },
            ],
          },
        },
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ],
    ...overrides,
  };
}

function latestByRelationPanelConfig(overrides: Record<string, unknown> = {}) {
  return panelConfig({
    datasets: [
      {
        id: "latest-procedures",
        source: { type: "ENTITY", entityTypeId: "versions" },
        transformation: {
          type: "LATEST_BY_RELATION",
          relatedEntityTypeId: "procedures",
          relationFieldId: "procedure_field",
          orderFieldId: "date_field",
          requiredValueFieldId: "status_field",
          fieldIds: ["procedure_field", "status_field", "revision_field", "date_field"],
          pagination: { pageSize: 25 },
        },
      },
    ],
    modules: [
      {
        id: "procedure-table",
        datasetId: "latest-procedures",
        visualization: {
          type: "TABLE",
          config: {
            columns: [
              { fieldId: "procedure_field" },
              { fieldId: "status_field" },
              { fieldId: "revision_field" },
              { fieldId: "date_field", format: "DD-MM-YYYY" },
            ],
          },
        },
        layout: { x: 0, y: 0, w: 12, h: 6 },
      },
    ],
    ...overrides,
  });
}

function panelEntityType() {
  return {
    fields: [
      {
        config: null,
        id: "status_field",
        isActive: true,
        key: "estatus",
        name: "Estatus",
        options: [
          { id: "status_current", isActive: true, label: "Vigente", sortOrder: 1, value: "vigente" },
          { id: "status_e1", isActive: true, label: "E1", sortOrder: 2, value: "e1" },
          { id: "status_e2", isActive: true, label: "E2", sortOrder: 3, value: "e2" },
        ],
        sortOrder: 1,
        type: "SELECT",
      },
      {
        config: null,
        id: "date_field",
        isActive: true,
        key: "fecha",
        name: "Fecha",
        options: [],
        sortOrder: 2,
        type: "DATE",
      },
      {
        config: null,
        id: "revision_field",
        isActive: true,
        key: "revision",
        name: "Revisión",
        options: [],
        sortOrder: 3,
        type: "INTEGER",
      },
      {
        config: null,
        id: "decimal_field",
        isActive: true,
        key: "monto",
        name: "Monto",
        options: [],
        sortOrder: 4,
        type: "DECIMAL",
      },
      {
        config: null,
        id: "boolean_field",
        isActive: true,
        key: "activo",
        name: "Activo",
        options: [],
        sortOrder: 5,
        type: "BOOLEAN",
      },
      {
        config: null,
        id: "tags_field",
        isActive: true,
        key: "tags",
        name: "Tags",
        options: [
          { id: "tag_a", isActive: true, label: "A", sortOrder: 1, value: "a" },
          { id: "tag_b", isActive: true, label: "B", sortOrder: 2, value: "b" },
        ],
        sortOrder: 6,
        type: "MULTISELECT",
      },
      {
        config: { targetEntityTypeId: "procedures", relationKind: "ONE" },
        id: "procedure_field",
        isActive: true,
        key: "procedimiento",
        name: "Procedimiento",
        options: [],
        sortOrder: 7,
        type: "RELATION",
      },
    ],
    id: "versions",
    name: "Versionado",
  };
}

function panelRecord(
  id: string,
  date = "2026-09-05",
  revision = 2,
  status: string | null = "vigente",
  decimal = new Prisma.Decimal("1.2"),
  flag = true,
) {
  return {
    displayName: id,
    id,
    outgoingRelations: [],
    updatedAt: new Date("2026-09-05T10:00:00.000Z"),
    values: [
      { entityFieldId: "status_field", textValue: status },
      { entityFieldId: "date_field", dateValue: new Date(`${date}T00:00:00.000Z`) },
      { entityFieldId: "revision_field", integerValue: revision },
      { decimalValue: decimal, entityFieldId: "decimal_field" },
      { booleanValue: flag, entityFieldId: "boolean_field" },
    ],
  };
}

function latestPanelRecord(
  id: string,
  procedureId: string,
  date: string,
  updatedAt = new Date(`${date}T10:00:00.000Z`),
  status = "vigente",
) {
  return {
    displayName: id,
    id,
    outgoingRelations: [
      {
        sourceFieldId: "procedure_field",
        targetRecord: {
          displayName: procedureId,
          entityTypeId: "procedures",
          id: procedureId,
        },
        targetRecordId: procedureId,
      },
    ],
    updatedAt,
    values: [
      { entityFieldId: "date_field", dateValue: new Date(`${date}T00:00:00.000Z`) },
      { entityFieldId: "status_field", textValue: status },
      { entityFieldId: "revision_field", integerValue: 1 },
    ],
  };
}
