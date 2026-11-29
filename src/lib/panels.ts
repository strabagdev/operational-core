import { PANEL_REPORT_LIMITS } from "./panel-report-model";
import { panelDateRange, panelDateBounds } from "./panel-report-period";
import { resolvePanelOperationalFilters, PanelOperationalCalendarError } from "./panel-operational-calendar";
import { captureTimeFieldIds } from "./capture-time";
import { panelCompatibility, PANEL_UPDATE_MESSAGE } from "./panel-consumer";
import { apiError } from "./api-response";
import { createHash } from "node:crypto";
import { Prisma, type EntityFieldType } from "@prisma/client";

import { userCanAccessAppView } from "@/lib/app-view-access";
import {
  type DatasetDefinition,
  type FilterExpr,
  type PanelConfig,
  type PanelMetricCondition,
  type PanelMetricConditionValue,
  type PanelMetric,
  type PanelMetricAggregation,
  parseAppViewConfig,
} from "@/lib/app-views";
import { badRequest, forbidden, notFound } from "@/lib/api-response";
import { dateOnlyToUtcDate } from "@/lib/date-only";
import { getRelationConfig } from "@/lib/field-validation";
import { latestByRelationRecords } from "@/lib/latest-by-relation";
import { groupPanelRecords, panelCountFields } from "@/lib/panel-dataset-options";
import { panelRelatedFieldId } from "@/lib/panel-related-fields";
import { prisma } from "@/lib/prisma";

export type PanelQuery = {
  datasetId?: string | null;
  filters?: string | null;
  page?: string | null;
  pageSize?: string | null;
  search?: string | null;
  /** Internal collector only; never parsed from request query parameters. */
  complete?: { maxSourceRows: number; maxOutputRows: number };
};

type PanelField = {
  captureTime?: {source:"DEVICE_CONFIRMATION"};
  config: Prisma.JsonValue | null;
  id: string;
  isActive: boolean;
  key: string;
  name: string;
  options: Array<{
    id: string;
    isActive: boolean;
    label: string;
    sortOrder: number;
    value: string;
  }>;
  sortOrder: number;
  type: EntityFieldType;
  emptyLabel?: string;
  computed?: boolean;
  related?: { relationFieldId: string; targetEntityTypeId: string; targetFieldId: string; relationKind: "ONE" | "MANY" };
};

type PanelRecord = {
  displayName: string;
  id: string;
  relatedValues?: Record<string, unknown[]>;
  computedValues?: Record<string, number | null>;
  outgoingRelations: Array<{
    sourceFieldId: string;
    targetRecord: {
      displayName: string;
      entityTypeId: string;
      id: string;
    };
    targetRecordId: string;
  }>;
  updatedAt: Date;
  values: Array<{
    booleanValue?: boolean | null;
    dateValue?: Date | null;
    decimalValue?: Prisma.Decimal | null;
    entityFieldId: string;
    integerValue?: number | null;
    jsonValue?: Prisma.JsonValue | null;
    textValue?: string | null;
  }>;
};

type PanelMetricResult = {
  calculatedAt: string;
  datasetId: string;
  id: string;
  value: number | string | null;
  valueType: "NUMBER" | "DATE" | "DATETIME";
};

export async function getApiPanel({
  appViewId,
  contractId,
  query,
  userId,
  consumerFeatures = [],
}: {
  appViewId: string;
  contractId: string;
  query: PanelQuery;
  userId: string;
  consumerFeatures?: readonly string[];
}) {
  const canAccess = await userCanAccessAppView({ appViewId, contractId, userId });

  if (!canAccess) {
    return {
      ok: false as const,
      response: forbidden("No tienes acceso a esta experiencia.", "APP_VIEW_FORBIDDEN"),
    };
  }

  const appView = await prisma.appView.findFirst({
    where: {
      active: true,
      contractId,
      id: appViewId,
      type: "PANEL",
    },
  });

  if (!appView) {
    return {
      ok: false as const,
      response: notFound("Panel no encontrado.", "PANEL_NOT_FOUND"),
    };
  }

  const parsedConfig = parseAppViewConfig(appView);
  let config;
  try {config = parsedConfig.type === "PANEL" ? {...parsedConfig,filters:await resolvePanelOperationalFilters(parsedConfig.filters,contractId)} : parsedConfig;}
  catch(error){if(error instanceof PanelOperationalCalendarError)return {ok:false as const,response:apiError({status:409,code:"PANEL_OPERATIONAL_CALENDAR_UNAVAILABLE",message:error.message,headers:{"Cache-Control":"no-store"}})};throw error;}

  if (config.type !== "PANEL") {
    return {
      ok: false as const,
      response: badRequest("La experiencia no está configurada como panel.", "INVALID_PANEL"),
    };
  }

  const compatibility = panelCompatibility(config, panelConfigRevision(config), consumerFeatures);
  if (compatibility?.status === "update-required") return { ok: false as const,
    response: apiError({ status: 426, code: "PANEL_CLIENT_UPDATE_REQUIRED", message: PANEL_UPDATE_MESSAGE,
      details: { panelCompatibility: compatibility }, headers: { "Cache-Control": "no-store", Vary: "Accept" } }) };

  const dataset = resolveRequestedDataset(config, query.datasetId);

  if (!dataset) {
    return {
      ok: false as const,
      response: badRequest("Dataset no configurado en el panel.", "PANEL_DATASET_NOT_FOUND"),
    };
  }

  const panelFilterValues = parsePanelFilterValues(query.filters);

  if (!panelFilterValues.ok) {
    return panelFilterValues;
  }

  for(const binding of config.datasets.flatMap(d=>d.filters??[])) {
    if(binding.type==="PANEL_FILTER" && binding.operator==="DATE_RANGE") {
      try { const value=panelFilterValues.values[binding.filterId];if(value==null||value==="")continue;panelDateRange(value);const allowed=config.filters.find(f=>f.id===binding.filterId)?.temporal?.modes;if(!allowed?.includes(typeof value==="string"?"DAY":"PERIOD"))throw new Error("PANEL_RANGE_MODE"); }
      catch { return {ok:false as const,response:badRequest("Selecciona un día o un período DATE válido, con ambos extremos incluidos.","PANEL_DATE_RANGE_INVALID")}; }
    }
  }
  const executedDataset = await executePanelDataset({
    config,
    contractId,
    dataset,
    panelFilterValues: panelFilterValues.values,
    query,
  });

  if (!executedDataset.ok) {
    return executedDataset;
  }

  const calculatedAt = new Date().toISOString();
  const executionsByDatasetId = new Map([[dataset.id, executedDataset.execution]]);
  const unavailableDatasets = new Map<string, string>();
  const compositeModules = config.modules.filter((module) =>
    module.datasetId === dataset.id && module.visualization.type === "KPI" && Boolean(module.visualization.config.composition));
  const operandDatasetIds = new Set(compositeModules.flatMap((module) => {
    if (module.visualization.type !== "KPI" || !module.visualization.config.composition) return [];
    return [module.visualization.config.composition.metricBId];
  }).map((metricId) => config.metrics.find((metric) => metric.id === metricId)?.datasetId).filter((id): id is string => Boolean(id)));

  for (const operandDatasetId of operandDatasetIds) {
    if (executionsByDatasetId.has(operandDatasetId)) continue;
    const operandDataset = config.datasets.find((item) => item.id === operandDatasetId);
    if (!operandDataset) {
      unavailableDatasets.set(operandDatasetId, "La métrica B no tiene un dataset disponible.");
      continue;
    }
    const missingFilter = missingRequiredPanelFilter(config, operandDataset, panelFilterValues.values);
    if (missingFilter) {
      unavailableDatasets.set(operandDatasetId, `Selecciona ${missingFilter.label || missingFilter.id} para calcular la métrica B.`);
      continue;
    }
    try {
      const operandExecution = await executePanelDataset({
        config, contractId, dataset: operandDataset, panelFilterValues: panelFilterValues.values,
        query: { ...query, datasetId: operandDatasetId, page: "1", pageSize: "1" },
      });
      if (operandExecution.ok) executionsByDatasetId.set(operandDatasetId, operandExecution.execution);
      else unavailableDatasets.set(operandDatasetId, "No se pudo cargar la métrica B con esta selección.");
    } catch {
      unavailableDatasets.set(operandDatasetId, "No se pudo cargar la métrica B con esta selección.");
    }
  }
  const metrics = calculatePanelMetrics({ calculatedAt, config, executionsByDatasetId, panelFilterValues: panelFilterValues.values });
  const operandMetricIds = new Set(compositeModules.flatMap((module) =>
    module.visualization.type === "KPI" && module.visualization.config.composition
      ? [module.visualization.config.composition.metricBId]
      : []));

  return {
    ok: true as const,
    data: {
      appView: {
        id: appView.id,
        name: appView.name,
        slug: appView.slug,
      },
      schemaVersion: config.schemaVersion,
      ...(compatibility ? { panelCompatibility: compatibility } : {}),
      configRevision: panelConfigRevision(config),
      ...(config.reporting?.enabled?{reporting:{...config.reporting,limits:PANEL_REPORT_LIMITS}}:{}),
      calculatedAt,
      filters: config.filters,
      datasets: [executedDataset.data],
      metrics: metrics.filter((metric) => metric.datasetId === dataset.id || operandMetricIds.has(metric.id)),
      moduleResults: compositeModules.map((module) => {
        if (module.visualization.type !== "KPI" || !module.visualization.config.composition) return null;
        const { metricAId, metricBId, operation } = module.visualization.config.composition;
        const metricB = config.metrics.find((metric) => metric.id === metricBId);
        const result = metricB && unavailableDatasets.has(metricB.datasetId)
          ? { value: null, reason: unavailableDatasets.get(metricB.datasetId)! }
          : composePanelMetricValues(metrics.find((metric) => metric.id === metricAId)?.value,
              metrics.find((metric) => metric.id === metricBId)?.value, operation);
        return { moduleId: module.id, ...result };
      }).filter((result) => result !== null),
      modules: config.modules,
    },
  };
}

export function composePanelMetricValues(
  a: number | string | null | undefined,
  b: number | string | null | undefined,
  operation: "ADD" | "SUBTRACT" | "MULTIPLY" | "DIVIDE",
) {
  const left = typeof a === "number" ? a : null;
  const right = typeof b === "number" ? b : null;
  if (left === null || right === null || !Number.isFinite(left) || !Number.isFinite(right)) {
    return { value: null, reason: "Una métrica no tiene un valor numérico disponible." };
  }
  if (operation === "DIVIDE" && right === 0) {
    return { value: null, reason: "No se puede dividir por cero." };
  }
  const value = operation === "ADD" ? left + right
    : operation === "SUBTRACT" ? left - right
    : operation === "MULTIPLY" ? left * right
    : left / right;
  return Number.isFinite(value)
    ? { value, reason: null }
    : { value: null, reason: "El resultado no es un número finito." };
}

export function panelConfigRevision(config: PanelConfig) {
  return createHash("sha256").update(stableStringify(config)).digest("hex");
}

function resolveRequestedDataset(config: PanelConfig, datasetId: string | null | undefined) {
  if (datasetId?.trim()) {
    return config.datasets.find((dataset) => dataset.id === datasetId.trim()) ?? null;
  }

  return config.datasets[0] ?? null;
}

function parsePanelFilterValues(raw: string | null | undefined) {
  if (!raw?.trim()) {
    return { ok: true as const, values: {} as Record<string, unknown> };
  }

  try {
    const value = JSON.parse(raw);

    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("invalid filters");
    }

    return { ok: true as const, values: value as Record<string, unknown> };
  } catch {
    return {
      ok: false as const,
      response: badRequest("Los filtros del panel no son válidos.", "INVALID_PANEL_FILTERS"),
    };
  }
}

async function executePanelDataset({
  config,
  contractId,
  dataset,
  panelFilterValues,
  query,
}: {
  config: PanelConfig;
  contractId: string;
  dataset: DatasetDefinition;
  panelFilterValues: Record<string, unknown>;
  query: PanelQuery;
}) {
  const missingFilter = missingRequiredPanelFilter(config, dataset, panelFilterValues);
  if (missingFilter) {
    return { ok: false as const, response: badRequest(`Selecciona ${missingFilter.label || missingFilter.id}.`, "PANEL_FILTER_REQUIRED") };
  }
  const entity = await prisma.entityType.findFirst({
    include: {
      fields: {
        include: {
          options: {
            orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
          },
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        where: { isActive: true },
      },
    },
    where: {
      contractId,
      id: dataset.source.entityTypeId,
      isActive: true,
    },
  });

  if (!entity) {
    return {
      ok: false as const,
      response: badRequest("La entidad del dataset no está disponible.", "INVALID_PANEL_ENTITY"),
    };
  }

  const fieldsById = new Map(entity.fields.map((field) => [field.id, field as PanelField]));
  if (config.modules.some(m=>m.datasetId===dataset.id && m.visualization.type==="TABLE" && m.visualization.config.columns.some(c=>c.captureTime))) {
    const managed=await captureTimeFieldIds(prisma,entity.id);
    for(const id of managed){const f=fieldsById.get(id);if(f)f.captureTime={source:"DEVICE_CONFIRMATION"};}
  }
  const relatedSelections = dataset.relatedFields ?? [];
  const relationTargetIds = Array.from(new Set(relatedSelections.map((selection) => {
    const relation = fieldsById.get(selection.relationFieldId);
    return relation?.type === "RELATION" ? getRelationConfig(relation.config).targetEntityTypeId : undefined;
  }).filter((id): id is string => Boolean(id))));
  const targetEntities = relatedSelections.length ? await prisma.entityType.findMany({
    where: { contractId, id: { in: relationTargetIds }, isActive: true },
    include: { fields: { where: { isActive: true, id: { in: relatedSelections.map((selection) => selection.fieldId) } },
      include: { options: { orderBy: [{ sortOrder: "asc" }, { label: "asc" }] } } } },
  }) : [];
  for (const selection of relatedSelections) {
    const relation = fieldsById.get(selection.relationFieldId);
    const targetId = relation?.type === "RELATION" ? getRelationConfig(relation.config).targetEntityTypeId : undefined;
    const targetEntity = targetEntities.find((item) => item.id === targetId);
    const targetField = targetEntity?.fields.find((field) => field.id === selection.fieldId && field.type !== "RELATION");
    if (!relation || !targetEntity || !targetField) {
      return { ok: false as const, response: badRequest("El campo relacionado del panel no está disponible.", "INVALID_PANEL_CONFIG") };
    }
    const virtualId = panelRelatedFieldId(relation.id, targetField.id);
    if (fieldsById.has(virtualId)) {
      return { ok: false as const, response: badRequest("El campo relacionado del panel está duplicado.", "INVALID_PANEL_CONFIG") };
    }
    fieldsById.set(virtualId, {
      ...targetField, id: virtualId, name: `${relation.name} · ${targetField.name}`,
      related: { relationFieldId: relation.id, targetEntityTypeId: targetEntity.id, targetFieldId: targetField.id,
        relationKind: getRelationConfig(relation.config).relationKind ?? "ONE" },
    });
  }
  for (const count of dataset.relationCounts ?? []) {
    const initial = count.difference ? fieldsById.get(count.difference.fieldId) : null;
    if (initial && count.difference) initial.emptyLabel = count.difference.emptyLabel;
  }
  for (const virtual of panelCountFields(dataset)) {
    if (fieldsById.has(virtual.id)) return { ok: false as const, response: badRequest("Un campo calculado colisiona con otro campo.", "INVALID_PANEL_CONFIG") };
    fieldsById.set(virtual.id, { ...virtual, computed: true, config: null, isActive: true, key: virtual.id, sortOrder: 0, options: [] });
  }
  const fieldIds = panelDatasetFieldIds(dataset);
  const fields = fieldIds
    .map((fieldId) => fieldsById.get(fieldId))
    .filter((field): field is PanelField => Boolean(field));

  if (fields.length !== fieldIds.length) {
    return {
      ok: false as const,
      response: badRequest("El panel necesita configuración.", "INVALID_PANEL_CONFIG"),
    };
  }
  const datasetFields = [...fields, ...relatedSelections.map((selection) =>
    fieldsById.get(panelRelatedFieldId(selection.relationFieldId, selection.fieldId))!),
    ...panelCountFields(dataset).map(field => fieldsById.get(field.id)!)];

  if(dataset.filters?.some(b=>b.type==="PANEL_FILTER"&&b.operator==="DATE_RANGE"&&fieldsById.get(b.fieldId)?.type!=="DATE"))return {ok:false as const,response:badRequest("El período requiere un campo DATE activo del dataset.","INVALID_PANEL_CONFIG")};
  const requiredFilterIds = config.filters
    .filter((filter) => filter.required && dataset.filters?.some((item) => item.type === "PANEL_FILTER" && item.filterId === filter.id))
    .map((filter) => filter.id);
  const requiredPanelFilterIds = new Set(requiredFilterIds);
  const filterWhere = panelFiltersWhere({
    filters: dataset.filters ?? [],
    fieldsById,
    includedPanelFilterIds: requiredPanelFilterIds,
    panelFilterValues,
    requiredFilterIds,
  });

  if (!filterWhere.ok) {
    return filterWhere;
  }

  const page = parsePositiveInt(query.page, 1);
  const defaultPageSize = dataset.transformation.pagination?.pageSize ?? 25;
  const pageSize = Math.min(parsePositiveInt(query.pageSize, defaultPageSize), 100);
  const baseWhere: Prisma.EntityRecordWhereInput = {
    entityTypeId: entity.id,
    AND: [
      ...filterWhere.conditions,
      ...(query.search?.trim() ? [panelSearchWhere(query.search.trim(), fields)] : []),
      ...(dataset.transformation.type === "LATEST_BY_RELATION" && dataset.transformation.requiredValueFieldId
        ? [panelFieldHasValueWhere(dataset.transformation.requiredValueFieldId)]
        : []),
    ],
  };

  if(query.complete) {
    const sourceRows=await prisma.entityRecord.count({where:baseWhere});
    if(sourceRows>query.complete.maxSourceRows) return {ok:false as const,response:badRequest(`El informe supera ${query.complete.maxSourceRows} filas fuente. Reduce el período o los filtros.`,"PANEL_REPORT_LIMIT")};
  }
  const records = await prisma.entityRecord.findMany({
    include: panelRecordInclude(fieldIds),
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    where: baseWhere,
  });
  const enriched = await enrichPanelRelatedValues(records as PanelRecord[], fieldsById, relatedSelections);
  if (!enriched.ok) {
    return { ok: false as const, response: badRequest("La cardinalidad o el destino de una relación del panel no es válido.", "PANEL_RELATION_INVALID") };
  }
  const counted = await enrichPanelRelationCounts(enriched.records, dataset, contractId, fieldsById, query.complete?.maxSourceRows);
  if (!counted.ok) return counted;
  const filteredRecords = enriched.records.filter((record) => filterWhere.postFilters.every((filter) => {
    const field = fieldsById.get(filter.fieldId);
    return field && filter.type === "PANEL_FILTER"
      ? panelRecordMatchesFilterValue({ field, filter, record, value: panelFilterValues[filter.filterId] })
      : false;
  }));
  const displayRecords = transformPanelDatasetRecords({
    dataset,
    fieldsById,
    records: applyPanelFiltersToRecords({
      fieldsById,
      filterIds: panelProvidedDatasetFilterIds(dataset, panelFilterValues, requiredPanelFilterIds),
      filters: dataset.filters ?? [],
      panelFilterValues,
      records: filteredRecords,
    }),
  });

  let groups: ReturnType<typeof groupPanelRecords<PanelRecord>> | undefined;
  if (dataset.groupBy) {
    const relation = fieldsById.get(dataset.groupBy.relationFieldId);
    if (dataset.transformation.type !== "RECORDS" || relation?.type !== "RELATION" || (getRelationConfig(relation.config).relationKind ?? "ONE") !== "ONE") {
      return { ok: false as const, response: badRequest("La agrupación requiere una relación ONE válida.", "INVALID_PANEL_CONFIG") };
    }
    const expectedTarget = getRelationConfig(relation.config).targetEntityTypeId;
    const target = expectedTarget ? await prisma.entityType.findFirst({ where: { id: expectedTarget, contractId, isActive: true }, select: { id: true } }) : null;
    if (!target || displayRecords.some(record => record.outgoingRelations.some(link => link.sourceFieldId === relation.id && link.targetRecord.entityTypeId !== expectedTarget))) {
      return { ok: false as const, response: badRequest("El destino de una relación de agrupación no es válido.", "PANEL_GROUP_RELATION_INVALID") };
    }
    try { groups = groupPanelRecords(displayRecords, relation.id); }
    catch { return { ok: false as const, response: badRequest("Un registro tiene más de un destino para la relación de agrupación.", "PANEL_GROUP_RELATION_INVALID") }; }
  }
  if(query.complete && displayRecords.length>query.complete.maxOutputRows) return {ok:false as const,response:badRequest(`El informe supera ${query.complete.maxOutputRows} filas. Reduce el período o los filtros.`,"PANEL_REPORT_LIMIT")};
  const total = groups ? groups.length : displayRecords.length;
  const pagedGroups = query.complete ? groups : groups?.slice((page - 1) * pageSize, page * pageSize);
  const visibleIds = new Set(pagedGroups?.flatMap(group => group.recordIds));
  const pagedRecords = groups ? displayRecords.filter(record => visibleIds.has(record.id))
    : query.complete ? displayRecords : displayRecords.slice((page - 1) * pageSize, page * pageSize);

  return {
    ok: true as const,
    data: panelDatasetResponse({
      dataset,
      fields: datasetFields,
      page: query.complete ? 1 : page,
      pageSize: query.complete ? Math.max(1,total) : pageSize,
      records: pagedRecords,
      total,
      ...(pagedGroups && dataset.groupBy ? { grouping: { ...dataset.groupBy, groups: pagedGroups, totalRecords: displayRecords.length } } : {}),
    }),
    execution: {
      dataset,
      fieldsById,
      records: filteredRecords,
    },
  };
}

async function enrichPanelRelationCounts(records: PanelRecord[], dataset: DatasetDefinition, contractId: string, fieldsById: Map<string, PanelField>, maxSourceRows?:number) {
  for (const count of dataset.relationCounts ?? []) {
    const source = await prisma.entityType.findFirst({ where: { id: count.sourceEntityTypeId, contractId, isActive: true },
      include: { fields: { where: { isActive: true }, include: { options: true } } } });
    const relation = source?.fields.find(field => field.id === count.relationFieldId && field.type === "RELATION");
    const relationConfig = relation ? getRelationConfig(relation.config) : null;
    const initial = count.difference ? fieldsById.get(count.difference.fieldId) : null;
    if (!source || !relationConfig || relationConfig.targetEntityTypeId !== dataset.source.entityTypeId || (relationConfig.relationKind ?? "ONE") !== "ONE" ||
      count.difference && (!initial || !["INTEGER", "DECIMAL", "MONEY"].includes(initial.type)) || count.filters?.some(filter => filter.type !== "FIELD_VALUE")) {
      return { ok: false as const, response: badRequest("La configuración del conteo relacionado no es válida.", "INVALID_PANEL_CONFIG") };
    }
    const sourceFields = new Map(source.fields.map(field => [field.id, field as PanelField]));
    const conditions = panelFiltersWhere({ filters: count.filters ?? [], fieldsById: sourceFields, includedPanelFilterIds: new Set(), panelFilterValues: {}, requiredFilterIds: [] });
    if (!conditions.ok) return conditions;
    const ids = new Set(records.map(record => record.id));
    if(maxSourceRows && ids.size && await prisma.entityRecord.count({where:{entityTypeId:source.id,AND:conditions.conditions,outgoingRelations:{some:{sourceFieldId:relation!.id,targetRecordId:{in:[...ids]}}}}})>maxSourceRows)return {ok:false as const,response:badRequest(`El histórico supera ${maxSourceRows} filas fuente. Reduce el alcance del informe.`,"PANEL_REPORT_LIMIT")};
    const events = ids.size ? await prisma.entityRecord.findMany({
      where: { entityTypeId: source.id, AND: conditions.conditions, outgoingRelations: { some: { sourceFieldId: relation!.id, targetRecordId: { in: [...ids] } } } },
      include: { outgoingRelations: { where: { sourceFieldId: relation!.id }, select: { targetRecordId: true, targetRecord: { select: { entityTypeId: true } } } } },
    }) : [];
    const counts = new Map<string, Set<string>>();
    for (const event of events) {
      const targets = new Set(event.outgoingRelations.map(link => link.targetRecordId));
      if (targets.size !== 1 || event.outgoingRelations.some(link => link.targetRecord.entityTypeId !== dataset.source.entityTypeId)) {
        return { ok: false as const, response: badRequest("La relación de un registro contado no es ONE o tiene otro destino.", "PANEL_RELATION_INVALID") };
      }
      const id = [...targets][0];
      if (!ids.has(id)) continue;
      const set = counts.get(id) ?? new Set<string>(); set.add(event.id); counts.set(id, set);
    }
    for (const record of records) {
      const total = counts.get(record.id)?.size ?? 0;
      record.computedValues ??= {};
      record.computedValues[`count:${count.id}`] = total;
      if (count.difference && initial) {
        const raw = record.values.find(value => value.entityFieldId === initial.id);
        const numeric = raw?.integerValue ?? raw?.decimalValue?.toNumber() ?? null;
        record.computedValues[`difference:${count.id}`] = composePanelMetricValues(numeric, total, "SUBTRACT").value;
      }
    }
  }
  return { ok: true as const };
}

async function enrichPanelRelatedValues(
  records: PanelRecord[],
  fieldsById: Map<string, PanelField>,
  selections: NonNullable<DatasetDefinition["relatedFields"]>,
): Promise<{ ok: true; records: PanelRecord[] } | { ok: false }> {
  if (selections.length === 0 || records.length === 0) return { ok: true, records };
  const fields = selections.map((selection) => fieldsById.get(panelRelatedFieldId(selection.relationFieldId, selection.fieldId))!);
  const relationFieldIds = new Set(selections.map((selection) => selection.relationFieldId));
  const targetIds = Array.from(new Set(records.flatMap((record) => record.outgoingRelations
    .filter((relation) => relationFieldIds.has(relation.sourceFieldId))
    .map((relation) => relation.targetRecordId))));
  const targets = await prisma.entityRecord.findMany({
    where: { id: { in: targetIds }, entityTypeId: { in: Array.from(new Set(fields.map((field) => field.related!.targetEntityTypeId))) } },
    include: { values: { where: { entityFieldId: { in: selections.map((item) => item.fieldId) } } } },
  });
  const targetsById = new Map(targets.map((target) => [target.id, target]));
  for (const record of records) {
    record.relatedValues = {};
    for (const field of fields) {
      const relation = field.related!;
      const links = record.outgoingRelations.filter((item) => item.sourceFieldId === relation.relationFieldId);
      if (relation.relationKind === "ONE" && links.length > 1) return { ok: false };
      const values: unknown[] = [];
      for (const link of links) {
        const target = targetsById.get(link.targetRecordId);
        if (!target || target.entityTypeId !== relation.targetEntityTypeId) return { ok: false };
        const value = serializePanelFieldValue({
          field: { ...field, id: relation.targetFieldId, related: undefined },
          record: { id: target.id, displayName: target.displayName, updatedAt: target.updatedAt,
            outgoingRelations: [], values: target.values },
        });
        if (Array.isArray(value)) values.push(...value);
        else if (value !== null && value !== undefined && value !== "") values.push(value);
      }
      record.relatedValues[field.id] = values;
    }
  }
  return { ok: true, records };
}

function missingRequiredPanelFilter(config: PanelConfig, dataset: DatasetDefinition, values: Record<string, unknown>) {
  return config.filters.find((filter) => filter.required &&
    dataset.filters?.some((binding) => binding.type === "PANEL_FILTER" && binding.filterId === filter.id) &&
    !panelFilterHasValue(values[filter.id]));
}

function panelDatasetFieldIds(dataset: DatasetDefinition) {
  const virtualIds = new Set((dataset.relatedFields ?? []).map((item) => panelRelatedFieldId(item.relationFieldId, item.fieldId)));
  const filterFieldIds = [...(dataset.filters??[]).map(f=>f.fieldId),...(dataset.sort??[]).map(f=>f.fieldId)].filter(id=>!virtualIds.has(id)&&!id.startsWith("count:")&&!id.startsWith("difference:"));
  const relationFieldIds = [...(dataset.relatedFields ?? []).map((field) => field.relationFieldId),
    ...(dataset.groupBy ? [dataset.groupBy.relationFieldId] : []),
    ...(dataset.relationCounts ?? []).flatMap(count => count.difference ? [count.difference.fieldId] : [])];

  if (dataset.transformation.type === "RECORDS") {
    return Array.from(new Set([
      ...dataset.transformation.fieldIds,
      ...filterFieldIds,
      ...relationFieldIds,
    ]));
  }

  return Array.from(new Set([
    ...dataset.transformation.fieldIds,
    ...filterFieldIds,
    ...relationFieldIds,
    dataset.transformation.relationFieldId,
    dataset.transformation.orderFieldId,
    dataset.transformation.requiredValueFieldId,
  ].filter((fieldId): fieldId is string => Boolean(fieldId))));
}

function transformPanelDatasetRecords({
  dataset,
  fieldsById,
  records,
}: {
  dataset: DatasetDefinition;
  fieldsById: Map<string, PanelField>;
  records: PanelRecord[];
}) {
  const selected = dataset.transformation.type === "LATEST_BY_RELATION" ? latestByRelationRecords({
    orderFieldId:dataset.transformation.orderFieldId,records,relationFieldId:dataset.transformation.relationFieldId,
  }) : records;
  if(!dataset.sort?.length)return selected;
  return [...selected].sort((a,b)=>{
    for(const sort of dataset.sort??[]) {
      const field=fieldsById.get(sort.fieldId);
      if(!field)throw new Error("INVALID_PANEL_SORT_FIELD");
      const av=panelSortableRecordValue(a,field),bv=panelSortableRecordValue(b,field);
      if(av===null||bv===null){if(av!==bv)return av===null?1:-1;continue;}
      const comparison=(field.type==="INTEGER"||field.type==="DECIMAL"||field.type==="MONEY")
        ? new Prisma.Decimal(av).comparedTo(new Prisma.Decimal(bv)) : av.localeCompare(bv);
      if(comparison)return sort.direction==="asc"?comparison:-comparison;
    }
    return a.id.localeCompare(b.id);
  });
}

function panelRecordInclude(fieldIds: string[]) {
  return {
    outgoingRelations: {
      include: {
        targetRecord: {
          select: {
            displayName: true,
            entityTypeId: true,
            id: true,
          },
        },
      },
      orderBy: { targetRecord: { displayName: "asc" } },
      where: { sourceFieldId: { in: fieldIds } },
    },
    values: {
      select: {
        booleanValue: true,
        dateValue: true,
        decimalValue: true,
        entityFieldId: true,
        integerValue: true,
        jsonValue: true,
        textValue: true,
      },
      where: { entityFieldId: { in: fieldIds } },
    },
  } satisfies Prisma.EntityRecordInclude;
}

function panelDatasetResponse({
  dataset,
  fields,
  page,
  pageSize,
  records,
  total,
  grouping,
}: {
  grouping?: NonNullable<DatasetDefinition["groupBy"]> & { groups: ReturnType<typeof groupPanelRecords<PanelRecord>>; totalRecords: number };
  dataset: DatasetDefinition;
  fields: PanelField[];
  page: number;
  pageSize: number;
  records: PanelRecord[];
  total: number;
}) {
  const responseFields = [...dataset.transformation.fieldIds,
    ...(dataset.relatedFields ?? []).map((item) => panelRelatedFieldId(item.relationFieldId, item.fieldId)),
    ...panelCountFields(dataset).map(field => field.id)]
    .map((fieldId) => fields.find((field) => field.id === fieldId))
    .filter((field): field is PanelField => Boolean(field));

  return {
    id: dataset.id,
    ...(grouping ? { grouping } : {}),
    ...(dataset.groupBy || dataset.relationCounts?.length ? { coverage: { source: "SERVER" as const, includesPending: false as const } } : {}),
    schema: {
      fields: responseFields.map((field) => ({
        id: field.id,
        name: field.name,
        options: field.options
          .filter((option) => option.isActive)
          .map((option) => ({
            id: option.id,
            label: option.label,
            value: option.value,
          })),
        type: field.type,
        ...(field.captureTime?{captureTime:field.captureTime}:{}),
        ...(field.emptyLabel ? { emptyLabel: field.emptyLabel } : {}),
      })),
    },
    rows: records.map((record) => ({
      id: record.id,
      values: Object.fromEntries(responseFields.map((field) => [
        field.id,
        serializePanelFieldValue({
          field,
          record,
        }),
      ])),
    })),
    pagination: {
      page,
      pageSize,
      total,
      hasMore: page * pageSize < total,
      ...(grouping ? { unit: "GROUP" as const } : {}),
    },
  };
}

function panelFiltersWhere({
  filters,
  fieldsById,
  includedPanelFilterIds,
  panelFilterValues,
  requiredFilterIds,
}: {
  filters: FilterExpr[];
  fieldsById: Map<string, PanelField>;
  includedPanelFilterIds?: Set<string>;
  panelFilterValues: Record<string, unknown>;
  requiredFilterIds: string[];
}) {
  const conditions: Prisma.EntityRecordWhereInput[] = [];
  const postFilters: Array<Extract<FilterExpr, { type: "PANEL_FILTER" }>> = [];

  for (const filterId of requiredFilterIds) {
    if (panelFilterValues[filterId] === undefined || panelFilterValues[filterId] === null || panelFilterValues[filterId] === "") {
      return {
        ok: false as const,
        response: badRequest("Falta un filtro requerido del panel.", "PANEL_FILTER_REQUIRED"),
      };
    }
  }

  for (const filter of filters) {
    const field = fieldsById.get(filter.fieldId);

    if (!field) {
      return {
        ok: false as const,
        response: badRequest("El filtro del dataset referencia un campo inválido.", "INVALID_PANEL_CONFIG"),
      };
    }

    if (filter.type === "PANEL_FILTER") {
      if (includedPanelFilterIds && !includedPanelFilterIds.has(filter.filterId)) {
        continue;
      }

      const value = panelFilterValues[filter.filterId];
      if (value === undefined || value === null || value === "") {
        continue;
      }
      if (field.related) {
        postFilters.push(filter);
        continue;
      }
      conditions.push(panelFieldValueWhere({ field, operator: filter.operator, value }));
      continue;
    }

    if (filter.operator === "HAS_VALUE") {
      conditions.push(panelFieldHasValueWhere(filter.fieldId));
      continue;
    }

    conditions.push(panelFieldValueWhere({
      field,
      operator: filter.operator,
      value: filter.operator === "IN" ? filter.values ?? [] : filter.value,
    }));
  }

  return { ok: true as const, conditions, postFilters };
}

function panelProvidedDatasetFilterIds(
  dataset: DatasetDefinition,
  panelFilterValues: Record<string, unknown>,
  excludedFilterIds = new Set<string>(),
) {
  return new Set((dataset.filters ?? [])
    .filter((filter) => filter.type === "PANEL_FILTER")
    .map((filter) => filter.filterId)
    .filter((filterId) => !excludedFilterIds.has(filterId))
    .filter((filterId) => panelFilterHasValue(panelFilterValues[filterId])));
}

function applyPanelFiltersToRecords({
  fieldsById,
  filterIds,
  filters,
  panelFilterValues,
  records,
}: {
  fieldsById: Map<string, PanelField>;
  filterIds: Set<string>;
  filters: FilterExpr[];
  panelFilterValues: Record<string, unknown>;
  records: PanelRecord[];
}) {
  if (filterIds.size === 0) {
    return records;
  }

  const selectedFilters = filters.filter((filter) => filter.type === "PANEL_FILTER" && filterIds.has(filter.filterId));

  return records.filter((record) => selectedFilters.every((filter) => {
    if (filter.type !== "PANEL_FILTER") return true;
    const field = fieldsById.get(filter.fieldId);
    const value = panelFilterValues[filter.filterId];

    return field ? panelRecordMatchesFilterValue({ field, filter, record, value }) : false;
  }));
}

function panelFilterHasValue(value: unknown) {
  return value !== undefined && value !== null && value !== "";
}

function panelRecordMatchesFilterValue({
  field,
  filter,
  record,
  value,
}: {
  field: PanelField;
  filter: Extract<FilterExpr, { type: "PANEL_FILTER" }>;
  record: PanelRecord;
  value: unknown;
}) {
  if (!panelFilterHasValue(value)) {
    return true;
  }

  if(filter.operator==="DATE_RANGE") {
    const range=panelDateRange(value);return panelRecordComparableValues(record,field).some(v=>typeof v==="string"&&v>=range.from&&v<=range.to);
  }
  const rawValues = filter.operator === "IN" && Array.isArray(value) ? value : [value];
  const storedValues = rawValues
    .map((item) => panelStoredFilterValue(field, item))
    .filter((item) => item !== undefined)
    .map((item) => panelComparableFilterValue(field, item));

  if (storedValues.length === 0) {
    return false;
  }

  const recordValues = panelRecordComparableValues(record, field);

  return recordValues.some((recordValue) => storedValues.includes(recordValue));
}

function panelRecordComparableValues(record: PanelRecord, field: PanelField) {
  if (field.related) {
    return (record.relatedValues?.[field.id] ?? [])
      .map((value) => panelComparableFilterValue(field, value));
  }
  if (field.type === "RELATION") {
    return record.outgoingRelations
      .filter((relation) => relation.sourceFieldId === field.id)
      .map((relation) => relation.targetRecordId);
  }

  const value = record.values.find((item) => item.entityFieldId === field.id);

  if (!value) return [];
  if (field.type === "MULTISELECT" && Array.isArray(value.jsonValue)) {
    return value.jsonValue.filter((item): item is string => typeof item === "string");
  }
  if (value.integerValue !== null && value.integerValue !== undefined) return [String(value.integerValue)];
  if (value.decimalValue !== null && value.decimalValue !== undefined) return [value.decimalValue.toString()];
  if (value.booleanValue !== null && value.booleanValue !== undefined) return [String(value.booleanValue)];
  if (value.dateValue !== null && value.dateValue !== undefined) {
    return [field.type === "DATETIME" ? value.dateValue.toISOString() : formatDateOnly(value.dateValue)];
  }
  if (value.textValue !== null && value.textValue !== undefined) return [value.textValue];
  if (value.jsonValue !== null && value.jsonValue !== undefined) return [JSON.stringify(value.jsonValue)];

  return [];
}

function panelComparableFilterValue(field: PanelField, value: unknown) {
  if (value instanceof Date) {
    return field.type === "DATETIME" ? value.toISOString() : formatDateOnly(value);
  }

  return String(value);
}

function panelFieldValueWhere({
  field,
  operator,
  value,
}: {
  field: PanelField;
  operator: "EQ" | "IN" | "DATE_RANGE";
  value: unknown;
}): Prisma.EntityRecordWhereInput {
  if(operator==="DATE_RANGE"){if(field.type!=="DATE")throw new Error("INVALID_PANEL_RANGE_FIELD");return {values:{some:{entityFieldId:field.id,dateValue:panelDateBounds(value)}}};}
  const values = operator === "IN" && Array.isArray(value) ? value : [value];

  if (field.type === "RELATION") {
    const targetRecordIds = values.filter((item): item is string => typeof item === "string");

    if (targetRecordIds.length === 0) {
      return { id: "__panel_filter_no_match__" };
    }

    return {
      outgoingRelations: {
        some: {
          sourceFieldId: field.id,
          targetRecordId: operator === "IN" ? { in: targetRecordIds } : targetRecordIds[0],
        },
      },
    };
  }

  const storedValues = values.map((item) => panelStoredFilterValue(field, item)).filter((item) => item !== undefined);

  if (storedValues.length === 0) {
    return { id: "__panel_filter_no_match__" };
  }

  if (operator === "IN") {
    return {
      OR: storedValues.map((storedValue) => ({
        values: {
          some: {
            entityFieldId: field.id,
            ...panelStoredValueWhere(field, storedValue),
          },
        },
      })),
    };
  }

  return {
    values: {
      some: {
        entityFieldId: field.id,
        ...panelStoredValueWhere(field, storedValues[0]),
      },
    },
  };
}

function panelStoredFilterValue(field: PanelField, value: unknown) {
  if ((field.type === "SELECT" || field.type === "MULTISELECT") && typeof value === "string") {
    return field.options.find((option) => option.id === value)?.value ?? value;
  }
  if (field.type === "INTEGER" && typeof value === "number") return value;
  if ((field.type === "DECIMAL" || field.type === "MONEY") && typeof value === "number") return value;
  if (field.type === "BOOLEAN" && typeof value === "boolean") return value;
  if (field.type === "DATE" && typeof value === "string") return dateOnlyToUtcDate(value) ?? undefined;
  if (field.type === "DATETIME" && typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  if (typeof value === "string") return value;

  return undefined;
}

function panelStoredValueWhere(field: PanelField, value: unknown) {
  if (field.type === "MULTISELECT") {
    return { jsonValue: { array_contains: [value as string] } };
  }
  if (field.type === "INTEGER") {
    return { integerValue: value as number };
  }
  if (field.type === "DECIMAL" || field.type === "MONEY") {
    return { decimalValue: value as number };
  }
  if (field.type === "BOOLEAN") {
    return { booleanValue: value as boolean };
  }
  if (field.type === "DATE" || field.type === "DATETIME") {
    return { dateValue: value as Date };
  }

  return { textValue: value as string };
}

function panelSortableRecordValue(record: PanelRecord, field: PanelField): string | null {
  if(field.computed){const value=record.computedValues?.[field.id];return value==null?null:String(value);}
  if(field.related){const values=record.relatedValues?.[field.id];return values?.length?values.map(v=>v instanceof Date?v.toISOString():String(v)).join(" · "):null;}
  if (field.type === "RELATION") {
    const labels=record.outgoingRelations.filter(r=>r.sourceFieldId===field.id).map(r=>r.targetRecord.displayName);return labels.length?labels.join(" "):null;
  }

  const value = record.values.find((item) => item.entityFieldId === field.id);

  if (!value) return null;
  if (value.dateValue) return value.dateValue.toISOString();
  if (value.integerValue !== null && value.integerValue !== undefined) return String(value.integerValue);
  if (value.decimalValue !== null && value.decimalValue !== undefined) return value.decimalValue.toString();
  if (value.booleanValue !== null && value.booleanValue !== undefined) return value.booleanValue ? "1" : "0";
  if (value.textValue!==null&&value.textValue!==undefined) return value.textValue;
  if(value.jsonValue!=null)return JSON.stringify(value.jsonValue);
  return null;
}

function panelFieldHasValueWhere(fieldId: string): Prisma.EntityRecordWhereInput {
  return {
    values: {
      some: {
        entityFieldId: fieldId,
        OR: [
          { textValue: { not: null } },
          { integerValue: { not: null } },
          { decimalValue: { not: null } },
          { booleanValue: { not: null } },
          { dateValue: { not: null } },
          { jsonValue: { not: Prisma.JsonNull } },
        ],
      },
    },
  };
}

function panelSearchWhere(search: string, fields: PanelField[]): Prisma.EntityRecordWhereInput {
  return {
    OR: [
      { displayName: { contains: search, mode: "insensitive" } },
      {
        outgoingRelations: {
          some: {
            sourceFieldId: { in: fields.filter((field) => field.type === "RELATION").map((field) => field.id) },
            targetRecord: {
              displayName: { contains: search, mode: "insensitive" },
            },
          },
        },
      },
    ],
  };
}

function serializePanelFieldValue({
  field,
  record,
}: {
  field: PanelField;
  record: PanelRecord;
}) {
  if (field.computed) return record.computedValues?.[field.id] ?? null;
  if (field.related) {
    const values = record.relatedValues?.[field.id] ?? [];
    return field.related.relationKind === "MANY" || field.type === "MULTISELECT" ? values : values[0] ?? null;
  }
  if (field.type === "RELATION") {
    const relations = record.outgoingRelations
      .filter((relation) => relation.sourceFieldId === field.id)
      .map((relation) => ({
        displayName: relation.targetRecord.displayName,
        entityTypeId: relation.targetRecord.entityTypeId,
        id: relation.targetRecordId,
      }));
    const relationKind = getRelationConfig(field.config).relationKind ?? "ONE";

    return relationKind === "MANY" ? relations : relations[0] ?? null;
  }

  const value = record.values.find((item) => item.entityFieldId === field.id);

  if (!value) return null;
  if (value.textValue !== null && value.textValue !== undefined) return value.textValue;
  if (value.integerValue !== null && value.integerValue !== undefined) return value.integerValue;
  if (value.decimalValue !== null && value.decimalValue !== undefined) return value.decimalValue.toString();
  if (value.booleanValue !== null && value.booleanValue !== undefined) return value.booleanValue ? "true" : "false";
  if (value.dateValue !== null && value.dateValue !== undefined) {
    return field.type === "DATETIME" ? value.dateValue.toISOString() : formatDateOnly(value.dateValue);
  }
  if (value.jsonValue !== null && value.jsonValue !== undefined) return value.jsonValue;

  return null;
}

function calculatePanelMetrics({
  calculatedAt,
  config,
  executionsByDatasetId,
  panelFilterValues,
}: {
  calculatedAt: string;
  config: PanelConfig;
  executionsByDatasetId: Map<string, {
    dataset: DatasetDefinition;
    fieldsById: Map<string, PanelField>;
    records: PanelRecord[];
  }>;
  panelFilterValues: Record<string, unknown>;
}): PanelMetricResult[] {
  const requiredPanelFilterIds = new Set(config.filters
    .filter((filter) => filter.required)
    .map((filter) => filter.id));
  const transformedRecordsByDatasetAndFilters = new Map<string, PanelRecord[]>();

  function metricTransformedRecords(metric: PanelMetric, execution: {
    dataset: DatasetDefinition;
    fieldsById: Map<string, PanelField>;
    records: PanelRecord[];
  }) {
    const filterIds = metric.filterIds
      .filter((filterId) => !requiredPanelFilterIds.has(filterId))
      .sort();
    const cacheKey = `${metric.datasetId}:${JSON.stringify(filterIds)}`;
    const cached = transformedRecordsByDatasetAndFilters.get(cacheKey);

    if (cached) {
      return cached;
    }

    const records = transformPanelDatasetRecords({
      dataset: execution.dataset,
      fieldsById: execution.fieldsById,
      records: applyPanelFiltersToRecords({
        fieldsById: execution.fieldsById,
        filterIds: new Set(filterIds),
        filters: execution.dataset.filters ?? [],
        panelFilterValues,
        records: execution.records,
      }),
    });

    transformedRecordsByDatasetAndFilters.set(cacheKey, records);
    return records;
  }

  return config.metrics
    .filter((metric) => executionsByDatasetId.has(metric.datasetId))
    .map((metric) => {
      const execution = executionsByDatasetId.get(metric.datasetId);
      const field = metric.fieldId ? execution?.fieldsById.get(metric.fieldId) : undefined;
      const filteredRecords = execution
        ? applyPanelMetricConditions({
            fieldsById: execution.fieldsById,
            conditions: metric.conditions ?? [],
            records: metricTransformedRecords(metric, execution),
          })
        : [];

      return {
        id: metric.id,
        datasetId: metric.datasetId,
        value: execution ? aggregatePanelMetric(metric, filteredRecords, field) : null,
        valueType: panelMetricValueType(metric.aggregation, field),
        calculatedAt,
      };
    });
}

function applyPanelMetricConditions({
  conditions,
  fieldsById,
  records,
}: {
  conditions: PanelMetricCondition[];
  fieldsById: Map<string, PanelField>;
  records: PanelRecord[];
}) {
  if (conditions.length === 0) {
    return records;
  }

  return records.filter((record) => conditions.every((condition) => {
    const field = fieldsById.get(condition.fieldId);

    return field ? panelRecordMatchesMetricCondition({ condition, field, record }) : false;
  }));
}

function panelRecordMatchesMetricCondition({
  condition,
  field,
  record,
}: {
  condition: PanelMetricCondition;
  field: PanelField;
  record: PanelRecord;
}) {
  const recordValues = panelMetricConditionRecordValues(record, field);

  if (condition.operator === "IS_EMPTY") {
    return recordValues.length === 0;
  }
  if (condition.operator === "IS_NOT_EMPTY") {
    return recordValues.length > 0;
  }

  const conditionValues = condition.operator === "IN" || condition.operator === "NOT_IN"
    ? condition.values ?? []
    : condition.value
      ? [condition.value]
      : [];
  const comparableValues = conditionValues
    .map((value) => panelMetricConditionComparableValue(value, field))
    .filter((value): value is string | number | boolean => value !== undefined);
  const matches = comparableValues.length > 0 &&
    recordValues.some((recordValue) => comparableValues.some((conditionValue) => Object.is(recordValue, conditionValue)));

  if (condition.operator === "EQUALS" || condition.operator === "IN") {
    return matches;
  }

  return !matches;
}

function panelMetricConditionRecordValues(record: PanelRecord, field: PanelField): Array<string | number | boolean> {
  if (field.related) {
    return (record.relatedValues?.[field.id] ?? []).flatMap((value): Array<string | number | boolean> => {
      if (typeof value === "number" || typeof value === "boolean") return [value];
      if (typeof value !== "string") return [];
      if (["INTEGER", "DECIMAL", "MONEY"].includes(field.type)) {
        const number = Number(value);
        return Number.isFinite(number) ? [number] : [];
      }
      if (field.type === "BOOLEAN") return [value === "true"];
      return value ? [value] : [];
    });
  }
  if (field.type === "RELATION") {
    return record.outgoingRelations
      .filter((relation) => relation.sourceFieldId === field.id)
      .map((relation) => relation.targetRecordId);
  }

  const value = record.values.find((item) => item.entityFieldId === field.id);

  if (!value) return [];
  if (value.integerValue !== null && value.integerValue !== undefined) return [value.integerValue];
  if (value.decimalValue !== null && value.decimalValue !== undefined) return [value.decimalValue.toNumber()];
  if (value.booleanValue !== null && value.booleanValue !== undefined) return [value.booleanValue];
  if (value.dateValue !== null && value.dateValue !== undefined) {
    return [field.type === "DATETIME" ? value.dateValue.toISOString() : formatDateOnly(value.dateValue)];
  }
  if (value.textValue !== null && value.textValue !== undefined && value.textValue !== "") return [value.textValue];
  if (Array.isArray(value.jsonValue)) {
    return value.jsonValue
      .filter((item): item is string | number | boolean =>
        typeof item === "string" || typeof item === "number" || typeof item === "boolean",
      );
  }
  if (value.jsonValue !== null && value.jsonValue !== undefined) {
    if (typeof value.jsonValue === "string" || typeof value.jsonValue === "number" || typeof value.jsonValue === "boolean") {
      return [value.jsonValue];
    }
  }

  return [];
}

function panelMetricConditionComparableValue(value: PanelMetricConditionValue, field: PanelField) {
  if ((field.type === "SELECT" || field.type === "MULTISELECT") && value.type === "OPTION") {
    return field.options.find((option) => option.id === value.optionId)?.value;
  }
  if (field.type === "BOOLEAN" && value.type === "BOOLEAN") return value.value;
  if ((field.type === "TEXT" || field.type === "TEXTAREA") && value.type === "TEXT") return value.value;
  if ((field.type === "INTEGER" || field.type === "DECIMAL" || field.type === "MONEY") && value.type === "NUMBER") return value.value;
  if (field.type === "DATE" && value.type === "DATE") {
    const date = dateOnlyToUtcDate(value.value);

    return date ? formatDateOnly(date) : undefined;
  }
  if (field.type === "DATETIME" && value.type === "DATETIME") return new Date(value.value).toISOString();

  return undefined;
}

function aggregatePanelMetric(
  metric: PanelMetric,
  records: PanelRecord[],
  field: PanelField | undefined,
): PanelMetricResult["value"] {
  if (metric.aggregation === "COUNT") {
    return records.length;
  }

  if (!field) {
    return null;
  }

  const values = records
    .map((record) => panelMetricValue(record, field))
    .filter((value): value is number | string | boolean => value !== null && value !== "");

  if (metric.aggregation === "COUNT_VALUES") {
    return values.length;
  }

  if (metric.aggregation === "COUNT_DISTINCT") {
    return new Set(values.map(panelMetricDistinctKey)).size;
  }

  if (metric.aggregation === "SUM") {
    return numericPanelMetricValues(values).reduce((total, value) => total + value, 0);
  }

  if (metric.aggregation === "AVG") {
    const numericValues = numericPanelMetricValues(values);

    return numericValues.length
      ? numericValues.reduce((total, value) => total + value, 0) / numericValues.length
      : null;
  }

  if (metric.aggregation === "MIN" || metric.aggregation === "MAX") {
    const comparableValues = values.filter((value): value is number | string =>
      typeof value === "number" || typeof value === "string");

    if (comparableValues.length === 0) {
      return null;
    }

    const sortedValues = [...comparableValues].sort((left, right) => {
      if (typeof left === "number" && typeof right === "number") {
        return left - right;
      }

      return String(left).localeCompare(String(right));
    });

    return metric.aggregation === "MIN" ? sortedValues[0] : sortedValues[sortedValues.length - 1];
  }

  return null;
}

function panelMetricValue(record: PanelRecord, field: PanelField) {
  if (field.computed) return record.computedValues?.[field.id] ?? null;
  if (field.type === "RELATION") {
    const values = record.outgoingRelations
      .filter((relation) => relation.sourceFieldId === field.id)
      .map((relation) => relation.targetRecordId);

    return values.length > 0 ? values.join(",") : null;
  }

  const value = record.values.find((item) => item.entityFieldId === field.id);

  if (!value) return null;
  if (value.integerValue !== null && value.integerValue !== undefined) return value.integerValue;
  if (value.decimalValue !== null && value.decimalValue !== undefined) return value.decimalValue.toNumber();
  if (value.booleanValue !== null && value.booleanValue !== undefined) return value.booleanValue;
  if (value.dateValue !== null && value.dateValue !== undefined) {
    return field.type === "DATETIME" ? value.dateValue.toISOString() : formatDateOnly(value.dateValue);
  }
  if (value.textValue !== null && value.textValue !== undefined) return value.textValue;
  if (value.jsonValue !== null && value.jsonValue !== undefined) return JSON.stringify(value.jsonValue);

  return null;
}

function numericPanelMetricValues(values: Array<number | string | boolean>) {
  return values
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
}

function panelMetricDistinctKey(value: number | string | boolean) {
  return `${typeof value}:${String(value)}`;
}

function panelMetricValueType(aggregation: PanelMetricAggregation, field: PanelField | undefined): PanelMetricResult["valueType"] {
  if ((aggregation === "MIN" || aggregation === "MAX") && field?.type === "DATE") {
    return "DATE";
  }
  if ((aggregation === "MIN" || aggregation === "MAX") && field?.type === "DATETIME") {
    return "DATETIME";
  }

  return "NUMBER";
}

function parsePositiveInt(value: string | null | undefined, fallback: number) {
  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function formatDateOnly(value: Date) {
  return value.toISOString().slice(0, 10);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }

  return JSON.stringify(value);
}
