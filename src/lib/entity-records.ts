import { currentIntegerWriteEntity, translateIntegerForm } from "./integer-field-replacement";
import { sortableRecordFieldTypes, validateEntityRecordListConfig } from "./entity-record-list-config";
import { formatPresentationDateTime } from "./presentation-time-zone";
import { protectCaptureValues } from "./capture-time";
import { assertGenericEntityWritesAllowed, assertRecordDeletionAllowed, assertRelationMutationAllowed } from "./workflow-write-policy";
import { formatConfiguredDecimal } from "./decimal-precision";
import { Prisma, type EntityField } from "@prisma/client";

import {
  buildRelationChanges,
  buildValueChanges,
  createAuditEvent,
} from "@/lib/audit";
import { getAuthorizedContract } from "@/lib/contracts";
import { formatDateOnly } from "@/lib/date-only";
import { orderEntityFields } from "@/lib/entity-field-order";
import { buildEntityRecordDisplayName } from "@/lib/entity-record-display";
import {
  FieldValidationError,
  fieldInputName,
  getRelationConfig,
  getPrimaryDisplayField,
  getRecordDisplayName,
  getRecordListFields,
  getRecordListSortFields,
  isEmptySerializedValue,
  normalizeRawFieldValue,
  parseFieldConfig,
  validateRecordValues,
  validateRelationInputs,
  type RelationInput,
  type SerializedFieldValue,
} from "@/lib/field-validation";
import { formatMoneyValue, getMoneyConfig } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { lockEntityRecordForUpdate } from "@/lib/entity-record-write-lock";

type FieldWithOptions = EntityField & {
  options: Array<{
    id: string;
    label: string;
    value: string;
    sortOrder: number;
    isActive: boolean;
  }>;
};

type ValueInput = SerializedFieldValue;
type UniqueFieldCandidate = FieldWithOptions & {
  isUnique: boolean;
};

export type UniqueFieldConflictDetails = {
  conflictingRecordId: string | null;
  entityTypeId: string;
  fieldId: string;
  fieldName: string;
  rejectedValue: string | number | boolean | null | Array<string | number | boolean | null>;
  fields: Array<{
    expectedType: "UNIQUE_FIELD_VALUE";
    fieldId: string;
    fieldLabel: string;
    fieldType: string;
    messages: string[];
    rejectedValue: string | number | boolean | null | Array<string | number | boolean | null>;
    source: "field";
  }>;
};

export class UniqueFieldConflictError extends Error {
  details: UniqueFieldConflictDetails;

  constructor(details: UniqueFieldConflictDetails) {
    super(`${details.fieldName} debe ser único dentro de este tipo de entidad.`);
    this.name = "UniqueFieldConflictError";
    this.details = details;
  }
}

export type RelationValidationIssueCause =
  | "REFERENCE_NOT_FOUND_OR_DELETED"
  | "WRONG_ENTITY"
  | "OUTSIDE_CONTRACT"
  | "NOT_ACCESS_CHECKED"
  | "UNDETERMINED";

export type RelationValidationIssue = {
  cause: RelationValidationIssueCause;
  actualEntityTypeId?: string | null;
  actualEntityTypeName?: string | null;
  fieldId: string;
  fieldName: string;
  relatedEntityTypeId: string | null;
  relatedEntityTypeName?: string | null;
  targetRecordId: string;
};

export type RelationValidationErrorDetails = {
  relationDiagnostics: {
    fields: Array<{
      fieldId: string;
      fieldName: string;
      issues: RelationValidationIssue[];
      relatedEntityTypeId: string | null;
      relatedEntityTypeName?: string | null;
      submittedRecordIds: string[];
    }>;
  };
};
export type EntityRecordSortDirection = "asc" | "desc";
export type EntityRecordSortKey = "createdAt" | "displayName" | "updatedAt" | `field:${string}`;
export type EntityRecordSort = {
  key: EntityRecordSortKey;
  direction: EntityRecordSortDirection;
};
export type IncomingRecordRelationGroup = {
  sourceEntityTypeId: string;
  sourceEntityTypeName: string;
  sourceFieldId: string;
  sourceFieldName: string;
  total: number;
  preview: Array<{
    recordId: string;
    displayName: string;
  }>;
};

export async function getRecordEntityTypes(contractId: string, userId: string) {
  const contract = await getAuthorizedContract(contractId, userId);

  if (!contract) {
    return null;
  }

  const entityTypes = await prisma.entityType.findMany({
    where: {
      contractId: contract.id,
      isActive: true,
    },
    include: {
      _count: {
        select: {
          records: true,
        },
      },
      records: {
        select: {
          id: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });

  return { contract, entityTypes };
}

export async function getAuthorizedRecordEntityType(
  contractId: string,
  entityTypeId: string,
  userId: string,
) {
  const contract = await getAuthorizedContract(contractId, userId);

  if (!contract) {
    return null;
  }

  const entityType = await prisma.entityType.findFirst({
    where: {
      id: entityTypeId,
      contractId: contract.id,
      isActive: true,
    },
    include: {
      fields: {
        where: { isActive: true },
        include: {
          options: {
            orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
          },
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!entityType) {
    return null;
  }

  return { contract, entityType };
}

export async function getEntityRecords({
  contractId,
  entityTypeId,
  page = 1,
  pageSize = 50,
  userId,
  query,
  sort,
}: {
  contractId: string;
  entityTypeId: string;
  page?: number;
  pageSize?: number;
  userId: string;
  query?: string;
  sort?: {
    key?: string;
    direction?: string;
  };
}) {
  const authorized = await getAuthorizedRecordEntityType(
    contractId,
    entityTypeId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const orderedFields = orderEntityFields(authorized.entityType.fields);
  const listFields = getRecordListFields(orderedFields);
  const listFieldIds = new Set(listFields.map((field) => field.id));
  const normalizedPage = Math.max(1, page);
  const normalizedPageSize = clampPageSize(pageSize);
  const neededValueFieldIds = Array.from(listFieldIds);
  const resolvedSort = resolveEntityRecordSort({
    fields: orderedFields,
    listFields,
    sortKey: sort?.key,
    direction: sort?.direction,
    defaultConfig: authorized.entityType.recordListConfig,
  });
  const recordWhere = buildEntityRecordSearchWhere({
    entityTypeId: authorized.entityType.id,
    fields: orderedFields,
    query,
  });
  const totalRecords = await prisma.entityRecord.count({ where: recordWhere });
  const include = entityRecordListInclude(neededValueFieldIds);
  const skip = (normalizedPage - 1) * normalizedPageSize;
  const records = resolvedSort.field
    ? await findRecordsSortedByField({
        entityTypeId: authorized.entityType.id,
        fields: orderedFields,
        field: resolvedSort.field,
        include,
        pageSize: normalizedPageSize,
        query,
        skip,
        sort: resolvedSort,
      })
    : await prisma.entityRecord.findMany({
        where: recordWhere,
        include,
        orderBy: entityRecordOrderBy(resolvedSort),
        skip,
        take: normalizedPageSize,
      });

  return {
    ...authorized,
    entityType: {
      ...authorized.entityType,
      fields: orderedFields,
    },
    pagination: {
      page: normalizedPage,
      pageSize: normalizedPageSize,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / normalizedPageSize)),
    },
    sort: resolvedSort.explicit ? {
      key: resolvedSort.key,
      direction: resolvedSort.direction,
    } : null,
    listOrder: {
      source: resolvedSort.explicit ? "USER" as const : resolvedSort.criteria ? "SHARED_DEFAULT" as const : "LEGACY" as const,
      criteria: resolvedSort.criteria?.map(item => ({ fieldId: item.field.id, label: item.field.name, direction: item.direction })),
      issue: resolvedSort.issue ?? (sort?.key && !resolvedSort.explicit ? "El orden temporal solicitado ya no está disponible; se aplicó el predeterminado." : undefined),
    },
    records,
  };
}

function entityRecordListInclude(neededValueFieldIds: string[]) {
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
      where:
        neededValueFieldIds.length > 0
          ? { sourceFieldId: { in: neededValueFieldIds } }
          : undefined,
    },
    values: {
      where:
        neededValueFieldIds.length > 0
          ? { entityFieldId: { in: neededValueFieldIds } }
          : undefined,
      select: {
        entityFieldId: true,
        textValue: true,
        integerValue: true,
        decimalValue: true,
        booleanValue: true,
        dateValue: true,
        jsonValue: true,
      },
    },
  } satisfies Prisma.EntityRecordInclude;
}

type ResolvedEntityRecordSort = EntityRecordSort & {
  explicit: boolean;
  field?: FieldWithOptions;
  criteria?: Array<{ field: FieldWithOptions; direction: EntityRecordSortDirection }>;
  issue?: string;
};

export function resolveEntityRecordSort({
  fields,
  listFields,
  sortKey,
  direction,
  defaultConfig,
}: {
  fields: FieldWithOptions[];
  listFields?: FieldWithOptions[];
  sortKey?: string;
  direction?: string;
  defaultConfig?: unknown;
}): ResolvedEntityRecordSort {
  const normalizedDirection: EntityRecordSortDirection =
    direction === "asc" || direction === "desc" ? direction : "desc";

  if (sortKey === "displayName" || sortKey === "updatedAt") {
    return {
      key: sortKey,
      direction: normalizedDirection,
      explicit: true,
    };
  }

  if (sortKey?.startsWith("field:")) {
    const fieldId = sortKey.slice("field:".length);
    const visibleSortableFields = getRecordListSortFields(fields, listFields);
    const field = visibleSortableFields.find(
      (item) => item.id === fieldId && sortableRecordFieldTypes.has(item.type) && !item.multiple,
    );

    if (field) {
      return {
        key: `field:${field.id}`,
        direction: normalizedDirection,
        explicit: true,
        field,
      };
    }
  }

  if (defaultConfig != null) {
    try {
      const candidates = getRecordListSortFields(fields, listFields);
      const config = validateEntityRecordListConfig(defaultConfig, candidates);
      if (config) {
        const criteria = config.sort.map(item => ({
          field: candidates.find(field => field.id === item.fieldId)!, direction: item.direction,
        }));
        return { key: `field:${criteria[0].field.id}`, direction: criteria[0].direction,
          explicit: false, field: criteria[0].field, criteria };
      }
    } catch {
      return { key: "createdAt", direction: "desc", explicit: false,
        issue: "El orden predeterminado no está disponible: revisa sus campos en la configuración de la entidad. Se muestra creación descendente." };
    }
  }
  return { key: "createdAt", direction: "desc", explicit: false };
}

export function resolvePrimaryDisplaySortKey({
  fields,
  primaryField,
}: {
  fields: FieldWithOptions[];
  primaryField?: FieldWithOptions | null;
}): EntityRecordSortKey {
  if (!primaryField) {
    return "displayName";
  }

  if (!parseFieldConfig(primaryField.config).display.primary) {
    return "displayName";
  }

  const primarySort = resolveEntityRecordSort({
    fields,
    listFields: [primaryField],
    sortKey: `field:${primaryField.id}`,
  });

  return primarySort.explicit ? primarySort.key : "displayName";
}

export async function getEntityRecordIdsForSort({
  entityTypeId,
  fields,
  listFields,
  query,
  requiredValueFieldId,
  sort,
  defaultConfig,
}: {
  entityTypeId: string;
  fields: FieldWithOptions[];
  listFields?: FieldWithOptions[];
  defaultConfig?: unknown;
  query?: string;
  requiredValueFieldId?: string;
  sort?: {
    key?: string;
    direction?: string;
  };
}) {
  const resolvedSort = resolveEntityRecordSort({
    fields,
    listFields,
    sortKey: sort?.key,
    direction: sort?.direction,
    defaultConfig,
  });

  if (resolvedSort.field) {
    return {
      ids: await getSortedRecordIdsByField({
        entityTypeId,
        fields,
        field: resolvedSort.field,
        query,
        requiredValueFieldId,
        skip: 0,
        direction: resolvedSort.direction,
        criteria: resolvedSort.criteria,
      }),
      sort: resolvedSort,
    };
  }

  const records = await prisma.entityRecord.findMany({
    where: buildEntityRecordSearchWhere({ entityTypeId, fields, query, requiredValueFieldId }),
    select: { id: true },
    orderBy: entityRecordOrderBy(resolvedSort),
  });

  return {
    ids: records.map((record) => record.id),
    sort: resolvedSort,
  };
}

function entityRecordOrderBy(sort: ResolvedEntityRecordSort): Prisma.EntityRecordOrderByWithRelationInput[] {
  if (sort.key === "createdAt") {
    return [{ createdAt: "desc" }, { id: "desc" }];
  }

  if (sort.key === "displayName") {
    return [{ displayName: sort.direction }, { id: "asc" }];
  }

  return [{ updatedAt: sort.direction }, { displayName: "asc" }, { id: "asc" }];
}

async function findRecordsSortedByField({
  entityTypeId,
  fields,
  field,
  include,
  pageSize,
  query,
  requiredValueFieldId,
  skip,
  sort,
}: {
  entityTypeId: string;
  fields: FieldWithOptions[];
  field: FieldWithOptions;
  include: ReturnType<typeof entityRecordListInclude>;
  pageSize: number;
  query?: string;
  requiredValueFieldId?: string;
  skip: number;
  sort: ResolvedEntityRecordSort;
}) {
  const ids = await getSortedRecordIdsByField({
    entityTypeId,
    fields,
    field,
    pageSize,
    query,
    requiredValueFieldId,
    skip,
    direction: sort.direction,
    criteria: sort.criteria,
  });

  if (ids.length === 0) {
    return [];
  }

  const records = await prisma.entityRecord.findMany({
    where: {
      id: { in: ids },
      entityTypeId,
    },
    include,
  });
  const order = new Map(ids.map((id, index) => [id, index]));

  return records.sort((first, second) => {
    return (order.get(first.id) ?? 0) - (order.get(second.id) ?? 0);
  });
}

async function getSortedRecordIdsByField({
  entityTypeId, fields, field, pageSize, query, requiredValueFieldId, skip, direction, criteria,
}: {
  entityTypeId: string; fields: FieldWithOptions[]; field: FieldWithOptions;
  pageSize?: number; query?: string; requiredValueFieldId?: string; skip: number;
  direction: EntityRecordSortDirection;
  criteria?: Array<{ field: FieldWithOptions; direction: EntityRecordSortDirection }>;
}) {
  const entries = criteria ?? [{ field, direction }];
  const aliases = entries.map((_, index) => Prisma.raw(criteria ? `"sort_value_${index}"` : "v"));
  const joins = entries.map((entry, index) => Prisma.sql`LEFT JOIN "EntityValue" ${aliases[index]}
    ON ${aliases[index]}."entityRecordId"=r."id" AND ${aliases[index]}."entityFieldId"=${entry.field.id}`);
  const order = entries.flatMap((entry, index) => {
    const value = sortableFieldValueExpression(entry.field, aliases[index]);
    return [Prisma.sql`(${value} IS NULL) ASC`, Prisma.sql`${value} ${entry.direction === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`}`];
  });
  // Keep the old single-field tie behavior; shared defaults use only the advertised criteria + ID.
  if (!criteria) order.push(Prisma.sql`r."displayName" ASC`);
  order.push(Prisma.sql`r."id" ASC`);
  const limit = pageSize === undefined ? Prisma.empty : Prisma.sql`LIMIT ${pageSize}`;
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT r."id" FROM "EntityRecord" r ${Prisma.join(joins, " ")}
    WHERE r."entityTypeId"=${entityTypeId}
    ${entityRecordSearchSql({ entityTypeId, fields, query })}
    ${entityRecordFieldHasValueSql(requiredValueFieldId)}
    ORDER BY ${Prisma.join(order, ", ")} OFFSET ${skip} ${limit}
  `);
  return rows.map(row => row.id);
}

function sortableFieldValueExpression(field: FieldWithOptions, alias: Prisma.Sql) {
  if (field.type === "INTEGER") return Prisma.sql`${alias}."integerValue"`;
  if (field.type === "DECIMAL" || field.type === "MONEY") return Prisma.sql`${alias}."decimalValue"`;
  if (field.type === "DATE" || field.type === "DATETIME") return Prisma.sql`${alias}."dateValue"`;
  if (field.type === "BOOLEAN") return Prisma.sql`${alias}."booleanValue"`;
  if (field.type === "SELECT" && field.options.length > 0) {
    const cases = field.options.map(option => Prisma.sql`WHEN ${alias}."textValue"=${option.value} THEN ${option.label}`);
    return Prisma.sql`CASE ${Prisma.join(cases, " ")} ELSE ${alias}."textValue" END`;
  }
  return Prisma.sql`${alias}."textValue"`;
}

function entityRecordSearchSql({
  entityTypeId,
  fields,
  query,
}: {
  entityTypeId: string;
  fields: FieldWithOptions[];
  query?: string;
}) {
  const normalizedQuery = query?.trim();

  if (!normalizedQuery) {
    return Prisma.empty;
  }

  const pattern = `%${normalizedQuery}%`;
  const conditions: Prisma.Sql[] = [Prisma.sql`r."displayName" ILIKE ${pattern}`];
  const textFieldIds = fields
    .filter(
      (field) =>
        field.entityTypeId === entityTypeId &&
        field.searchable &&
        searchableTextFieldTypes.has(field.type),
    )
    .map((field) => field.id);
  const selectValueSearches = fields
    .filter(
      (field) =>
        field.entityTypeId === entityTypeId &&
        field.searchable &&
        field.type === "SELECT",
    )
    .map((field) => ({
      fieldId: field.id,
      values: field.options
        .filter((option) => optionMatchesSearch(option, normalizedQuery))
        .map((option) => option.value),
    }))
    .filter((item) => item.values.length > 0);
  const relationFieldIds = searchableRelationFieldIds(fields, entityTypeId);

  if (textFieldIds.length > 0) {
    conditions.push(Prisma.sql`
      EXISTS (
        SELECT 1
        FROM "EntityValue" sv
        WHERE sv."entityRecordId" = r."id"
          AND sv."entityFieldId" IN (${Prisma.join(textFieldIds)})
          AND sv."textValue" ILIKE ${pattern}
      )
    `);
  }

  for (const search of selectValueSearches) {
    conditions.push(Prisma.sql`
      EXISTS (
        SELECT 1
        FROM "EntityValue" sv
        WHERE sv."entityRecordId" = r."id"
          AND sv."entityFieldId" = ${search.fieldId}
          AND sv."textValue" IN (${Prisma.join(search.values)})
      )
    `);
  }

  if (relationFieldIds.length > 0) {
    conditions.push(Prisma.sql`
      EXISTS (
        SELECT 1
        FROM "EntityRelation" sr
        JOIN "EntityRecord" target
          ON target."id" = sr."targetRecordId"
        WHERE sr."sourceRecordId" = r."id"
          AND sr."sourceFieldId" IN (${Prisma.join(relationFieldIds)})
          AND target."displayName" ILIKE ${pattern}
      )
    `);
  }

  return Prisma.sql`AND (${Prisma.join(conditions, " OR ")})`;
}

const searchableTextFieldTypes = new Set([
  "TEXT",
  "TEXTAREA",
  "EMAIL",
  "PHONE",
  "URL",
  "TIME",
]);

export function buildEntityRecordSearchWhere({
  entityTypeId,
  fields,
  query,
  requiredValueFieldId,
}: {
  entityTypeId: string;
  fields: FieldWithOptions[];
  query?: string;
  requiredValueFieldId?: string;
}): Prisma.EntityRecordWhereInput {
  const normalizedQuery = query?.trim();
  const baseWhere: Prisma.EntityRecordWhereInput = {
    entityTypeId,
    ...(requiredValueFieldId
      ? { AND: [entityRecordFieldHasValueWhere(requiredValueFieldId)] }
      : {}),
  };

  if (!normalizedQuery) {
    return baseWhere;
  }

  const textFieldIds = fields
    .filter(
      (field) =>
        field.entityTypeId === entityTypeId &&
        field.searchable &&
        searchableTextFieldTypes.has(field.type),
    )
    .map((field) => field.id);
  const selectValueSearches = fields
    .filter(
      (field) =>
        field.entityTypeId === entityTypeId &&
        field.searchable &&
        field.type === "SELECT",
    )
    .map((field) => ({
      fieldId: field.id,
      values: field.options
        .filter((option) => optionMatchesSearch(option, normalizedQuery))
        .map((option) => option.value),
    }))
    .filter((item) => item.values.length > 0);
  const relationFieldIds = searchableRelationFieldIds(fields, entityTypeId);
  const orConditions: Prisma.EntityRecordWhereInput[] = [
    {
      displayName: {
        contains: normalizedQuery,
        mode: "insensitive",
      },
    },
  ];

  if (textFieldIds.length > 0) {
    orConditions.push({
      values: {
        some: {
          entityFieldId: { in: textFieldIds },
          textValue: {
            contains: normalizedQuery,
            mode: "insensitive",
          },
        },
      },
    });
  }

  for (const search of selectValueSearches) {
    orConditions.push({
      values: {
        some: {
          entityFieldId: search.fieldId,
          textValue: { in: search.values },
        },
      },
    });
  }

  if (relationFieldIds.length > 0) {
    orConditions.push({
      outgoingRelations: {
        some: {
          sourceFieldId: { in: relationFieldIds },
          targetRecord: {
            displayName: {
              contains: normalizedQuery,
              mode: "insensitive",
            },
          },
        },
      },
    });
  }

  return {
    ...baseWhere,
    OR: orConditions,
  };
}

function entityRecordFieldHasValueWhere(fieldId: string): Prisma.EntityRecordWhereInput {
  return {
    values: {
      some: {
        entityFieldId: fieldId,
        OR: [
          {
            AND: [
              { textValue: { not: null } },
              { textValue: { not: "" } },
            ],
          },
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

function entityRecordFieldHasValueSql(fieldId?: string) {
  if (!fieldId) {
    return Prisma.empty;
  }

  return Prisma.sql`
    AND EXISTS (
      SELECT 1
      FROM "EntityValue" fv
      WHERE fv."entityRecordId" = r."id"
        AND fv."entityFieldId" = ${fieldId}
        AND (
          NULLIF(fv."textValue", '') IS NOT NULL
          OR fv."integerValue" IS NOT NULL
          OR fv."decimalValue" IS NOT NULL
          OR fv."booleanValue" IS NOT NULL
          OR fv."dateValue" IS NOT NULL
          OR fv."jsonValue" IS NOT NULL
        )
    )
  `;
}

function searchableRelationFieldIds(fields: FieldWithOptions[], entityTypeId: string) {
  return fields
    .filter((field) => {
      if (
        field.entityTypeId !== entityTypeId ||
        !field.searchable ||
        field.type !== "RELATION"
      ) {
        return false;
      }

      return Boolean(getRelationConfig(field.config).targetEntityTypeId);
    })
    .map((field) => field.id);
}

export async function getAuthorizedEntityRecord(
  contractId: string,
  entityTypeId: string,
  recordId: string,
  userId: string,
  client: Pick<Prisma.TransactionClient, "entityRecord"> = prisma,
) {
  const authorized = await getAuthorizedRecordEntityType(
    contractId,
    entityTypeId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const record = await client.entityRecord.findFirst({
    where: {
      id: recordId,
      entityTypeId: authorized.entityType.id,
    },
    include: {
      values: {
        include: {
          entityField: {
            include: {
              options: {
                orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
              },
            },
          },
        },
      },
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
      },
    },
  });

  if (!record) {
    return null;
  }

  return { ...authorized, record };
}

export async function createEntityRecord(
  contractId: string,
  entityTypeId: string,
  userId: string,
  formData: FormData,
) {
  const authorized = await getAuthorizedRecordEntityType(
    contractId,
    entityTypeId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    await assertGenericEntityWritesAllowed(tx, [authorized.entityType.id]);
    const current = await currentIntegerWriteEntity(tx, contractId, entityTypeId);
    const translated = translateIntegerForm(current.pairs, formData);
  const values = await validateEntityValues({
    fields: current.entity.fields,
    formData: translated.formData,
    mode: "create",
  });
  const relations = await validateRelationValues({
    contractId: authorized.contract.id,
    entityTypeId: authorized.entityType.id,
    fields: current.entity.fields,
    formData: translated.formData,
  });
  const displayName = await buildEntityRecordDisplayName({
    contractId: authorized.contract.id,
    fields: current.entity.fields,
    relations,
    values,
  });
  const valueChanges = buildValueChanges({
    fields: current.entity.fields,
    oldValues: [],
    newValues: values,
  });
  const relationChanges = await buildRelationChanges({
    contractId: authorized.contract.id,
    fields: current.entity.fields.filter((field) => field.type === "RELATION"),
    oldRelations: [],
    newRelations: relations,
  });

    await protectCaptureValues(tx,authorized.entityType.id,values);
    const record = await tx.entityRecord.create({
      data: {
        entityTypeId: authorized.entityType.id,
        displayName,
      },
    });

    if (values.length > 0) {
      await tx.entityValue.createMany({
        data: values.map((value) => ({
          entityRecordId: record.id,
          entityFieldId: value.fieldId,
          textValue: value.textValue ?? null,
          integerValue: value.integerValue ?? null,
          decimalValue: value.decimalValue ?? null,
          booleanValue: value.booleanValue ?? null,
          dateValue: value.dateValue ?? null,
          jsonValue: value.jsonValue ?? Prisma.JsonNull,
        })),
      });
    }

    await syncEntityRelations(tx, record.id, relations);
    await createAuditEvent(tx, {
      contractId: authorized.contract.id,
      entityTypeId: authorized.entityType.id,
      entityRecordId: record.id,
      actorUserId: userId,
      action: "RECORD_CREATED",
      summary: `Creó ${authorized.entityType.name} ${record.displayName}`,
      metadata: {
        ...(translated.trace.length ? {integerFieldReplacement: translated.trace} : {}),
        displayName: record.displayName,
        entityTypeName: authorized.entityType.name,
      },
      changes: [...valueChanges, ...relationChanges.added],
    });

    return record;
  });
}

export async function updateEntityRecord(
  contractId: string,
  entityTypeId: string,
  recordId: string,
  userId: string,
  formData: FormData,
) {
  const access = await getAuthorizedRecordEntityType(contractId, entityTypeId, userId);

  if (!access) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    await assertGenericEntityWritesAllowed(tx, [entityTypeId]);
    const current = await currentIntegerWriteEntity(tx, contractId, entityTypeId);
    await lockEntityRecordForUpdate(tx, recordId, entityTypeId);
    const authorized = await getAuthorizedEntityRecord(
      contractId,
      entityTypeId,
      recordId,
      userId,
      tx,
    );

    if (!authorized) return null;

    const translated = translateIntegerForm(current.pairs, formData, authorized.record);
    let values = await validateEntityValues({
      fields: current.entity.fields,
      formData: translated.formData,
      mode: "edit",
      recordId: authorized.record.id,
    });
    values = await protectCaptureValues(tx,entityTypeId,values,recordId,undefined,authorized.entityType.fields.filter(f=>translated.formData.has(fieldInputName(f.id))).map(f=>f.id));
    const relations = await validateRelationValues({
      contractId: authorized.contract.id,
      entityTypeId: authorized.entityType.id,
      fields: current.entity.fields,
      formData: translated.formData,
      sourceRecordId: authorized.record.id,
    });
    const displayName = await buildEntityRecordDisplayName({
      contractId: authorized.contract.id,
      fields: current.entity.fields,
      relations,
      values,
    });
    const valueChanges = buildValueChanges({
      fields: current.entity.fields,
      oldValues: authorized.record.values,
      newValues: values,
    });
    const relationChanges = await buildRelationChanges({
      contractId: authorized.contract.id,
      fields: current.entity.fields.filter((field) => field.type === "RELATION"),
      oldRelations: authorized.record.outgoingRelations,
      newRelations: relations,
    });
    const hasChanges =
      valueChanges.length > 0 ||
      relationChanges.added.length > 0 ||
      relationChanges.removed.length > 0;

    if (!hasChanges) {
      if (translated.trace.length) await createAuditEvent(tx,{contractId,entityTypeId,entityRecordId:recordId,actorUserId:userId,action:"RECORD_UPDATED",summary:"Compatibilidad aplicada sin modificar valores",metadata:{integerFieldReplacement:translated.trace}});
      return authorized.record;
    }

    await tx.entityValue.deleteMany({
      where: {
        entityRecordId: authorized.record.id,
        entityFieldId: { in: current.entity.fields.map((field) => field.id) },
      },
    });

    if (values.length > 0) {
      await tx.entityValue.createMany({
        data: values.map((value) => ({
          entityRecordId: authorized.record.id,
          entityFieldId: value.fieldId,
          textValue: value.textValue ?? null,
          integerValue: value.integerValue ?? null,
          decimalValue: value.decimalValue ?? null,
          booleanValue: value.booleanValue ?? null,
          dateValue: value.dateValue ?? null,
          jsonValue: value.jsonValue ?? Prisma.JsonNull,
        })),
      });
    }

    await syncEntityRelations(tx, authorized.record.id, relations);

    const updatedRecord = await tx.entityRecord.update({
      where: { id: authorized.record.id },
      data: {
        displayName,
      },
    });

    if (valueChanges.length > 0) {
      await createAuditEvent(tx, {
        contractId: authorized.contract.id,
        entityTypeId: authorized.entityType.id,
        entityRecordId: authorized.record.id,
        actorUserId: userId,
        action: "RECORD_UPDATED",
        summary: `Actualizó ${authorized.entityType.name} ${updatedRecord.displayName}`,
        metadata: {
          ...(translated.trace.length ? {integerFieldReplacement: translated.trace} : {}),
          displayName: updatedRecord.displayName,
          entityTypeName: authorized.entityType.name,
        },
        changes: valueChanges,
      });
    }

    if (relationChanges.added.length > 0) {
      await createAuditEvent(tx, {
        contractId: authorized.contract.id,
        entityTypeId: authorized.entityType.id,
        entityRecordId: authorized.record.id,
        actorUserId: userId,
        action: "RELATION_ADDED",
        summary: `Agregó relaciones en ${authorized.entityType.name} ${updatedRecord.displayName}`,
        metadata: {
          ...(translated.trace.length ? {integerFieldReplacement: translated.trace} : {}),
          displayName: updatedRecord.displayName,
          entityTypeName: authorized.entityType.name,
        },
        changes: relationChanges.added,
      });
    }

    if (relationChanges.removed.length > 0) {
      await createAuditEvent(tx, {
        contractId: authorized.contract.id,
        entityTypeId: authorized.entityType.id,
        entityRecordId: authorized.record.id,
        actorUserId: userId,
        action: "RELATION_REMOVED",
        summary: `Quitó relaciones en ${authorized.entityType.name} ${updatedRecord.displayName}`,
        metadata: {
          ...(translated.trace.length ? {integerFieldReplacement: translated.trace} : {}),
          displayName: updatedRecord.displayName,
          entityTypeName: authorized.entityType.name,
        },
        changes: relationChanges.removed,
      });
    }

    return updatedRecord;
  });
}

export async function deleteEntityRecordsPermanently(
  contractId: string,
  entityTypeId: string,
  recordIds: string[],
  userId: string,
  confirmationText: string,
) {
  const ids = uniqueRecordIds(recordIds);
  const expectedConfirmation = deleteRecordsConfirmationText(ids.length);

  if (ids.length === 0) {
    throw userError("Selecciona al menos un registro.");
  }

  if (confirmationText.trim() !== expectedConfirmation) {
    throw userError("La confirmación no coincide.");
  }

  const authorized = await getAuthorizedRecordEntityType(contractId, entityTypeId, userId);

  if (!authorized) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    await assertRecordDeletionAllowed(tx, authorized.entityType.id, ids);
    const records = await tx.entityRecord.findMany({
      where: {
        id: { in: ids },
        entityTypeId: authorized.entityType.id,
        entityType: {
          contractId: authorized.contract.id,
        },
      },
      select: { id: true },
    });

    assertAllRecordsAuthorized(ids, records.map((record) => record.id));

    await tx.auditChange.deleteMany({
      where: {
        auditEvent: {
          entityRecordId: { in: ids },
          contractId: authorized.contract.id,
        },
      },
    });
    await tx.auditEvent.deleteMany({
      where: {
        entityRecordId: { in: ids },
        contractId: authorized.contract.id,
      },
    });
    await tx.entityRelation.deleteMany({
      where: {
        OR: [
          { sourceRecordId: { in: ids } },
          { targetRecordId: { in: ids } },
        ],
      },
    });
    await tx.entityValue.deleteMany({
      where: { entityRecordId: { in: ids } },
    });
    const deleted = await tx.entityRecord.deleteMany({
      where: {
        id: { in: ids },
        entityTypeId: authorized.entityType.id,
      },
    });

    if (deleted.count !== ids.length) {
      throw userError("No se pudieron eliminar todos los registros seleccionados.");
    }

    return { count: deleted.count };
  });
}

export function deleteRecordsConfirmationText(count: number) {
  return `ELIMINAR ${count} REGISTROS`;
}

function uniqueRecordIds(recordIds: string[]) {
  return Array.from(
    new Set(recordIds.map((recordId) => recordId.trim()).filter(Boolean)),
  );
}

function assertAllRecordsAuthorized(requestedIds: string[], foundIds: string[]) {
  if (foundIds.length !== requestedIds.length) {
    throw userError("Uno o más registros seleccionados no pertenecen a este contexto.");
  }
}

export async function validateEntityValues({
  fields,
  formData,
  mode = "edit",
  recordId,
}: {
  fields: FieldWithOptions[];
  formData: FormData;
  mode?: "create" | "edit";
  recordId?: string;
}) {
  const values = validateRecordValues({ fields, formData, mode });

  for (const value of values) {
    const field = fields.find((item) => item.id === value.fieldId);
    if (!field) {
      continue;
    }
    if (field.isUnique && !isEmptySerializedValue(value)) {
      await validateUniqueValue(field.entityTypeId, field, value, recordId);
    }
  }

  return values;
}

export async function getRelationOptions(
  contractId: string,
  entityTypeId: string,
  userId: string,
) {
  const authorized = await getAuthorizedRecordEntityType(
    contractId,
    entityTypeId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const relationFields = authorized.entityType.fields.filter(
    (field) => field.type === "RELATION",
  );
  const optionsByFieldId: Record<
    string,
    Array<{
      id: string;
      displayName: string;
      entityTypeName: string;
    }>
  > = {};

  for (const field of relationFields) {
    const config = getRelationConfig(field.config);

    if (!config.targetEntityTypeId) {
      optionsByFieldId[field.id] = [];
      continue;
    }

    const options = await prisma.entityRecord.findMany({
      where: {
        entityType: {
          id: config.targetEntityTypeId,
          contractId: authorized.contract.id,
        },
      },
      include: {
        entityType: {
          select: {
            name: true,
          },
        },
      },
      orderBy: { displayName: "asc" },
    });

    optionsByFieldId[field.id] = options.map((record) => ({
      id: record.id,
      displayName: record.displayName,
      entityTypeName: record.entityType.name,
    }));
  }

  return optionsByFieldId;
}

export async function validateRelationValues({
  contractId,
  entityTypeId,
  fields,
  formData,
  sourceRecordId,
}: {
  contractId: string;
  entityTypeId: string;
  fields: FieldWithOptions[];
  formData: FormData;
  sourceRecordId?: string;
}) {
  const relationInputs = validateRelationInputs({ fields, formData });

  for (const field of fields) {
    if (field.type !== "RELATION") {
      continue;
    }

    if (field.entityTypeId !== entityTypeId) {
      throw userError("El campo de relación no pertenece al tipo de entidad.");
    }

    const config = getRelationConfig(field.config);

    if (!config.targetEntityTypeId) {
      throw userError(`${field.name} no tiene entidad objetivo configurada.`);
    }

    const targetRecordIds =
      relationInputs.find((relation) => relation.fieldId === field.id)?.targetRecordIds ??
      [];

    if (config.relationKind === "ONE" && targetRecordIds.length > 1) {
      throw userError(`${field.name} admite solo una relación.`);
    }

    if (sourceRecordId && targetRecordIds.includes(sourceRecordId)) {
      throw userError(`${field.name} no puede relacionar un registro consigo mismo.`);
    }

    if (targetRecordIds.length > 0) {
      const targetRecords = await prisma.entityRecord.findMany({
        select: {
          displayName: true,
          entityType: {
            select: {
              contractId: true,
              id: true,
              name: true,
            },
          },
          entityTypeId: true,
          id: true,
        },
        where: {
          id: { in: targetRecordIds },
          entityType: {
            contractId,
          },
        },
      });

      const issues = relationValidationIssues({
        contractId,
        field,
        relatedEntityTypeId: config.targetEntityTypeId,
        records: targetRecords,
        targetRecordIds,
      });

      if (issues.length > 0) {
        throw relationUserError(`${field.name} contiene registros relacionados no válidos.`, {
          relationDiagnostics: {
            fields: [{
              fieldId: field.id,
              fieldName: field.name,
              issues,
              relatedEntityTypeId: config.targetEntityTypeId,
              relatedEntityTypeName: null,
              submittedRecordIds: targetRecordIds,
            }],
          },
        });
      }
    }

  }

  return relationInputs;
}

function relationValidationIssues({
  contractId,
  field,
  records,
  relatedEntityTypeId,
  targetRecordIds,
}: {
  contractId: string;
  field: FieldWithOptions;
  records: Array<{
    displayName: string;
    entityType: {
      contractId: string;
      id: string;
      name: string;
    };
    entityTypeId: string;
    id: string;
  }>;
  relatedEntityTypeId: string;
  targetRecordIds: string[];
}): RelationValidationIssue[] {
  const recordsById = new Map(records.map((record) => [record.id, record]));

  return targetRecordIds.flatMap<RelationValidationIssue>((targetRecordId) => {
    const record = recordsById.get(targetRecordId);

    if (!record) {
      return [{
        cause: "UNDETERMINED" as const,
        fieldId: field.id,
        fieldName: field.name,
        relatedEntityTypeId,
        targetRecordId,
      }];
    }

    if (record.entityType.contractId !== contractId) {
      return [{
        cause: "OUTSIDE_CONTRACT" as const,
        fieldId: field.id,
        fieldName: field.name,
        relatedEntityTypeId,
        targetRecordId,
      }];
    }

    if (record.entityTypeId !== relatedEntityTypeId) {
      return [{
        cause: "WRONG_ENTITY" as const,
        fieldId: field.id,
        fieldName: field.name,
        relatedEntityTypeId,
        actualEntityTypeId: record.entityType.id,
        actualEntityTypeName: record.entityType.name,
        targetRecordId,
      }];
    }

    return [];
  });
}

export async function syncEntityRelations(
  tx: Prisma.TransactionClient,
  sourceRecordId: string,
  relations: RelationInput[],
) {
  await assertRelationMutationAllowed(tx, sourceRecordId, relations);
  for (const relation of relations) {
    const targetIds = new Set(relation.targetRecordIds);

    await tx.entityRelation.deleteMany({
      where: {
        sourceRecordId,
        sourceFieldId: relation.fieldId,
        targetRecordId: { notIn: relation.targetRecordIds },
      },
    });

    const existing = await tx.entityRelation.findMany({
      where: {
        sourceRecordId,
        sourceFieldId: relation.fieldId,
      },
      select: {
        targetRecordId: true,
      },
    });
    const existingIds = new Set(existing.map((item) => item.targetRecordId));
    const newTargetIds = Array.from(targetIds).filter(
      (targetRecordId) => !existingIds.has(targetRecordId),
    );

    if (newTargetIds.length > 0) {
      await tx.entityRelation.createMany({
        data: newTargetIds.map((targetRecordId) => ({
          sourceRecordId,
          sourceFieldId: relation.fieldId,
          targetRecordId,
        })),
        skipDuplicates: true,
      });
    }
  }
}

export async function getRecordRelations(
  contractId: string,
  entityTypeId: string,
  recordId: string,
  userId: string,
) {
  const authorized = await getAuthorizedEntityRecord(
    contractId,
    entityTypeId,
    recordId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const relations = await prisma.entityRelation.findMany({
    where: {
      sourceRecordId: authorized.record.id,
      sourceField: {
        entityTypeId: authorized.entityType.id,
        type: "RELATION",
      },
      targetRecord: {
        entityType: {
          contractId: authorized.contract.id,
        },
      },
    },
    include: {
      sourceField: true,
      targetRecord: {
        include: {
          entityType: true,
        },
      },
    },
    orderBy: [{ sourceField: { sortOrder: "asc" } }, { targetRecord: { displayName: "asc" } }],
  });

  return relations;
}

export async function getIncomingRecordRelations(
  contractId: string,
  entityTypeId: string,
  recordId: string,
  userId: string,
) {
  const authorized = await getAuthorizedEntityRecord(
    contractId,
    entityTypeId,
    recordId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const relations = await prisma.entityRelation.findMany({
    where: {
      targetRecordId: authorized.record.id,
      sourceRecord: {
        entityType: {
          contractId: authorized.contract.id,
        },
      },
    },
    include: {
      sourceField: true,
      sourceRecord: {
        include: {
          entityType: true,
        },
      },
    },
    orderBy: [{ sourceRecord: { displayName: "asc" } }, { sourceField: { name: "asc" } }],
  });

  return relations;
}

export async function getIncomingRecordRelationGroups(
  contractId: string,
  entityTypeId: string,
  recordId: string,
  userId: string,
): Promise<IncomingRecordRelationGroup[] | null> {
  const authorized = await getAuthorizedEntityRecord(
    contractId,
    entityTypeId,
    recordId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const groupRows = await prisma.$queryRaw<
    Array<{
      sourceEntityTypeId: string;
      sourceEntityTypeName: string;
      sourceFieldId: string;
      sourceFieldName: string;
      total: bigint | number;
    }>
  >(Prisma.sql`
    SELECT
      source_type."id" AS "sourceEntityTypeId",
      source_type."name" AS "sourceEntityTypeName",
      relation."sourceFieldId" AS "sourceFieldId",
      source_field."name" AS "sourceFieldName",
      COUNT(*) AS "total"
    FROM "EntityRelation" relation
    INNER JOIN "EntityRecord" target_record
      ON target_record."id" = relation."targetRecordId"
    INNER JOIN "EntityType" target_type
      ON target_type."id" = target_record."entityTypeId"
      AND target_type."contractId" = ${authorized.contract.id}
    INNER JOIN "EntityRecord" source_record
      ON source_record."id" = relation."sourceRecordId"
    INNER JOIN "EntityType" source_type
      ON source_type."id" = source_record."entityTypeId"
      AND source_type."contractId" = ${authorized.contract.id}
    INNER JOIN "EntityField" source_field
      ON source_field."id" = relation."sourceFieldId"
      AND source_field."entityTypeId" = source_type."id"
    WHERE relation."targetRecordId" = ${authorized.record.id}
      AND target_record."entityTypeId" = ${authorized.entityType.id}
    GROUP BY
      source_type."id",
      source_type."name",
      relation."sourceFieldId",
      source_field."name"
    ORDER BY source_type."name" ASC, source_field."name" ASC, source_type."id" ASC, relation."sourceFieldId" ASC
  `);

  if (groupRows.length === 0) {
    return [];
  }

  const previewRows = await prisma.$queryRaw<
    Array<{
      sourceEntityTypeId: string;
      sourceFieldId: string;
      recordId: string;
      displayName: string;
    }>
  >(Prisma.sql`
    SELECT
      ranked."sourceEntityTypeId",
      ranked."sourceFieldId",
      ranked."recordId",
      ranked."displayName"
    FROM (
      SELECT
        source_record."entityTypeId" AS "sourceEntityTypeId",
        relation."sourceFieldId" AS "sourceFieldId",
        source_record."id" AS "recordId",
        source_record."displayName" AS "displayName",
        ROW_NUMBER() OVER (
          PARTITION BY source_record."entityTypeId", relation."sourceFieldId"
          ORDER BY source_record."displayName" ASC, source_record."id" ASC
        ) AS "position"
      FROM "EntityRelation" relation
      INNER JOIN "EntityRecord" target_record
        ON target_record."id" = relation."targetRecordId"
      INNER JOIN "EntityType" target_type
        ON target_type."id" = target_record."entityTypeId"
        AND target_type."contractId" = ${authorized.contract.id}
      INNER JOIN "EntityRecord" source_record
        ON source_record."id" = relation."sourceRecordId"
      INNER JOIN "EntityType" source_type
        ON source_type."id" = source_record."entityTypeId"
        AND source_type."contractId" = ${authorized.contract.id}
      INNER JOIN "EntityField" source_field
        ON source_field."id" = relation."sourceFieldId"
        AND source_field."entityTypeId" = source_type."id"
      WHERE relation."targetRecordId" = ${authorized.record.id}
        AND target_record."entityTypeId" = ${authorized.entityType.id}
    ) ranked
    WHERE ranked."position" <= 3
    ORDER BY ranked."displayName" ASC, ranked."recordId" ASC
  `);
  const previewsByGroup = new Map<string, IncomingRecordRelationGroup["preview"]>();

  for (const preview of previewRows) {
    const key = incomingRelationGroupKey(preview.sourceEntityTypeId, preview.sourceFieldId);
    const items = previewsByGroup.get(key) ?? [];

    items.push({
      recordId: preview.recordId,
      displayName: preview.displayName,
    });
    previewsByGroup.set(key, items);
  }

  return groupRows.map((group) => ({
    sourceEntityTypeId: group.sourceEntityTypeId,
    sourceEntityTypeName: group.sourceEntityTypeName,
    sourceFieldId: group.sourceFieldId,
    sourceFieldName: group.sourceFieldName,
    total: Number(group.total),
    preview: previewsByGroup.get(incomingRelationGroupKey(
      group.sourceEntityTypeId,
      group.sourceFieldId,
    )) ?? [],
  }));
}

export async function getIncomingRecordRelationsPage({
  contractId,
  entityTypeId,
  recordId,
  sourceEntityTypeId,
  sourceFieldId,
  userId,
  page = 1,
  pageSize = 25,
  query,
}: {
  contractId: string;
  entityTypeId: string;
  recordId: string;
  sourceEntityTypeId: string;
  sourceFieldId: string;
  userId: string;
  page?: number;
  pageSize?: number;
  query?: string;
}) {
  const authorized = await getAuthorizedEntityRecord(
    contractId,
    entityTypeId,
    recordId,
    userId,
  );

  if (!authorized) {
    return null;
  }

  const sourceEntityType = await prisma.entityType.findFirst({
    where: {
      id: sourceEntityTypeId,
      contractId: authorized.contract.id,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      fields: {
        where: {
          id: sourceFieldId,
          type: "RELATION",
          isActive: true,
        },
        select: {
          id: true,
          name: true,
        },
        take: 1,
      },
    },
  });
  const sourceField = sourceEntityType?.fields[0];

  if (!sourceEntityType || !sourceField) {
    return null;
  }

  const normalizedPage = Math.max(1, page);
  const normalizedPageSize = clampPageSize(pageSize);
  const normalizedQuery = query?.trim();
  const sourceRecordWhere: Prisma.EntityRecordWhereInput = {
    entityTypeId: sourceEntityType.id,
    outgoingRelations: {
      some: {
        sourceFieldId: sourceField.id,
        targetRecordId: authorized.record.id,
        targetRecord: {
          entityTypeId: authorized.entityType.id,
          entityType: {
            contractId: authorized.contract.id,
          },
        },
      },
    },
  };

  if (normalizedQuery) {
    sourceRecordWhere.displayName = {
      contains: normalizedQuery,
      mode: "insensitive",
    };
  }

  const totalRecords = await prisma.entityRecord.count({
    where: sourceRecordWhere,
  });
  const records = await prisma.entityRecord.findMany({
    where: sourceRecordWhere,
    select: {
      id: true,
      displayName: true,
    },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    skip: (normalizedPage - 1) * normalizedPageSize,
    take: normalizedPageSize,
  });

  return {
    ...authorized,
    sourceEntityType,
    sourceField,
    pagination: {
      page: normalizedPage,
      pageSize: normalizedPageSize,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / normalizedPageSize)),
    },
    query: normalizedQuery ?? "",
    records,
  };
}

function incomingRelationGroupKey(sourceEntityTypeId: string, sourceFieldId: string) {
  return `${sourceEntityTypeId}:${sourceFieldId}`;
}

export function serializeEntityValue(
  field: FieldWithOptions,
  formData: FormData,
): ValueInput {
  return normalizeRawFieldValue(field, formData.getAll(`field_${field.id}`));
}

export function deserializeEntityValue(value: {
  textValue: string | null;
  integerValue: number | null;
  decimalValue: Prisma.Decimal | null;
  booleanValue: boolean | null;
  dateValue: Date | null;
  jsonValue: Prisma.JsonValue | null;
  entityField?: {
    type: string;
    config?: Prisma.JsonValue | null;
    options?: Array<{ label: string; value: string }>;
  };
}, presentationTimeZone: string = "UTC") {
  if (value.entityField?.type === "SELECT" && value.textValue) {
    return (
      value.entityField.options?.find((option) => option.value === value.textValue)?.label ??
      value.textValue
    );
  }

  if (value.entityField?.type === "MULTISELECT" && Array.isArray(value.jsonValue)) {
    return value.jsonValue
      .map((item) => {
        const optionValue = String(item);

        return (
          value.entityField?.options?.find((option) => option.value === optionValue)?.label ??
          optionValue
        );
      })
      .join(", ");
  }

  if (value.textValue) {
    return value.textValue;
  }

  if (value.integerValue !== null) {
    return String(value.integerValue);
  }

  if (value.decimalValue !== null) {
    if (value.entityField?.type === "MONEY") {
      return formatMoneyValue(
        value.decimalValue,
        getMoneyConfig(value.entityField.config).currency,
      );
    }

    return value.entityField?.type === "DECIMAL"
      ? formatConfiguredDecimal(value.decimalValue.toString(), { validation: parseFieldConfig(value.entityField.config).validation })
      : value.decimalValue.toString();
  }

  if (value.booleanValue !== null) {
    return value.booleanValue ? "Sí" : "No";
  }

  if (value.dateValue) {
    if (value.entityField?.type === "DATE") {
      return formatDateOnly(value.dateValue);
    }

    if (value.entityField?.type === "DATETIME") {
      return formatPresentationDateTime(value.dateValue,presentationTimeZone);
    }

    return value.dateValue.toLocaleDateString("es-CL");
  }

  if (Array.isArray(value.jsonValue)) {
    return value.jsonValue.map(String).join(", ");
  }

  if (value.jsonValue && typeof value.jsonValue === "object") {
    return JSON.stringify(value.jsonValue);
  }

  return "";
}

export function getExistingFormValue(
  fieldId: string,
  values: Array<{
    entityFieldId: string;
    textValue: string | null;
    integerValue: number | null;
    decimalValue: Prisma.Decimal | null;
    booleanValue: boolean | null;
    dateValue: Date | null;
    jsonValue: Prisma.JsonValue | null;
  }>,
) {
  return values.find((value) => value.entityFieldId === fieldId);
}

function clampPageSize(pageSize: number) {
  if (pageSize === 25 || pageSize === 50 || pageSize === 100) {
    return pageSize;
  }

  return 50;
}

function optionMatchesSearch(
  option: { label: string; value: string },
  query: string,
) {
  const normalizedQuery = query.toLowerCase();

  return (
    option.label.toLowerCase().includes(normalizedQuery) ||
    option.value.toLowerCase().includes(normalizedQuery)
  );
}

async function validateUniqueValue(
  entityTypeId: string,
  field: FieldWithOptions,
  value: ValueInput,
  recordId?: string,
) {
  const conflict = await findUniqueFieldConflict({
    entityTypeId,
    field: { ...field, isUnique: true },
    recordId,
    value,
  });

  if (conflict) {
    throw new UniqueFieldConflictError(conflict);
  }
}

export function isUniqueFieldValidationSupported(field: Pick<EntityField, "type">) {
  return field.type !== "RELATION" && field.type !== "FILE" && field.type !== "IMAGE";
}

export function normalizeUniqueFieldValue(
  field: Pick<FieldWithOptions, "id" | "name" | "options" | "type">,
  value: unknown,
) {
  const rawValues = Array.isArray(value)
    ? value.map((item) => String(item))
    : value === undefined || value === null
      ? []
      : [String(value)];

  return normalizeRawFieldValue(field, rawValues);
}

export async function findUniqueFieldConflict({
  client = prisma,
  entityTypeId,
  field,
  recordId,
  value,
}: {
  client?: typeof prisma | Prisma.TransactionClient;
  entityTypeId: string;
  field: UniqueFieldCandidate;
  recordId?: string | null;
  value: ValueInput;
}) {
  if (!field.isUnique || !isUniqueFieldValidationSupported(field) || isEmptySerializedValue(value)) {
    return null;
  }

  const existing = await client.entityValue.findFirst({
    where: {
      entityFieldId: field.id,
      entityRecord: {
        entityTypeId,
        ...(recordId ? { id: { not: recordId } } : {}),
      },
      ...uniqueValueWhere(value),
    },
    select: {
      entityRecordId: true,
      id: true,
    },
  });

  if (!existing) {
    return null;
  }

  return buildUniqueFieldConflictDetails({
    conflictingRecordId: existing.entityRecordId,
    entityTypeId,
    field,
    value,
  });
}

export function buildUniqueFieldConflictDetails({
  conflictingRecordId,
  entityTypeId,
  field,
  value,
}: {
  conflictingRecordId: string | null;
  entityTypeId: string;
  field: Pick<FieldWithOptions, "id" | "name" | "type">;
  value: ValueInput;
}): UniqueFieldConflictDetails {
  const rejectedValue = readUniqueRejectedValue(value);

  return {
    conflictingRecordId,
    entityTypeId,
    fieldId: field.id,
    fieldName: field.name,
    rejectedValue,
    fields: [{
      expectedType: "UNIQUE_FIELD_VALUE",
      fieldId: field.id,
      fieldLabel: field.name,
      fieldType: field.type,
      messages: [`${field.name} ya existe en otro registro.`],
      rejectedValue,
      source: "field",
    }],
  };
}

export function readUniqueRejectedValue(value: ValueInput) {
  if (value.textValue !== undefined) {
    return value.textValue;
  }

  if (value.integerValue !== undefined) {
    return value.integerValue;
  }

  if (value.decimalValue !== undefined) {
    return Number(value.decimalValue);
  }

  if (value.booleanValue !== undefined) {
    return value.booleanValue;
  }

  if (value.dateValue !== undefined) {
    return formatDateOnly(value.dateValue);
  }

  const jsonValue = value.jsonValue;

  if (
    jsonValue === null ||
    typeof jsonValue === "string" ||
    typeof jsonValue === "number" ||
    typeof jsonValue === "boolean" ||
    Array.isArray(jsonValue)
  ) {
    return jsonValue as string | number | boolean | null | Array<string | number | boolean | null>;
  }

  return null;
}

function uniqueValueWhere(value: ValueInput) {
  if (value.textValue !== undefined) {
    return { textValue: value.textValue };
  }

  if (value.integerValue !== undefined) {
    return { integerValue: value.integerValue };
  }

  if (value.decimalValue !== undefined) {
    return { decimalValue: value.decimalValue };
  }

  if (value.booleanValue !== undefined) {
    return { booleanValue: value.booleanValue };
  }

  if (value.dateValue !== undefined) {
    return { dateValue: value.dateValue };
  }

  return { jsonValue: { equals: value.jsonValue ?? Prisma.JsonNull } };
}

function userError(message: string) {
  const error = new Error(message);
  error.name = "UserFacingError";

  return error;
}

function relationUserError(message: string, details: RelationValidationErrorDetails) {
  const error = userError(message) as Error & { details?: RelationValidationErrorDetails };
  error.details = details;

  return error;
}

export {
  FieldValidationError,
  getPrimaryDisplayField,
  getRecordDisplayName,
  getRecordListFields,
  getRelationConfig,
};
