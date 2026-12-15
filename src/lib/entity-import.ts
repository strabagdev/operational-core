import {
  ExcelCompatibilityError,
  assertPortableExcelText,
  excelXmlWithSafeUnicode,
  encodeExcelText,
  unsupportedExcelCodec,
  buildExcelCompatibility,
  excelFieldSemantics,
  excelDefinitionFingerprint,
  EXCEL_FIELD_BEHAVIOR,
  RECORD_ID_HEADER,
  RECORD_VERSION_HEADER,
  ROUND_TRIP_SHEET,
  writeRoundTripManifest,
  readRoundTripManifest,
  recordFingerprint,
  recordIdentityNote,
  sameExcelCell,
  type RoundTripManifest,
} from "./excel-round-trip";
import { IntegerReplacementError, integerReplacementPairs, translateIntegerReplacement } from "./integer-field-replacement";
import { lockEntityRecordsForUpdate } from "./entity-record-write-lock";
import { formatPresentationDateTime, resolvePresentationTimeZone } from "./presentation-time-zone";
import { captureTimeFieldIds, protectCaptureValues } from "./capture-time";
import { assertRelationMutationCardinality } from "./relation-cardinality-write";
import { assertGenericEntityWritesAllowed, lockWritePolicyTargets } from "./workflow-write-policy";
import ExcelJS from "exceljs";
import { Prisma, type EntityField, type EntityFieldType } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { buildValueChanges } from "./audit";
import { dateOnlyInputValue, dateOnlyToUtcDate } from "./date-only";
import {
  getEntityRecordIdsForSort,
  getAuthorizedRecordEntityType,
  getRecordListFields,
} from "./entity-records";
import {
  FieldValidationError,
  fieldInputName,
  getPrimaryDisplayField,
  getRelationConfig,
  parseFieldConfig,
  getRecordDisplayNameWithRelations,
  isEmptySerializedValue,
  validateRelationInputs,
  validateRecordValues,
  type RecordDisplayRelation,
  type RelationInput,
  type SerializedFieldValue,
} from "./field-validation";
import { ENTITY_IMPORT_LIMITS } from "./entity-import-limits";
import { prisma } from "./prisma";

export { ENTITY_IMPORT_LIMITS } from "./entity-import-limits";
export { RECORD_ID_HEADER, RECORD_VERSION_HEADER } from "./excel-round-trip";
export const RELATION_IMPORT_EXPORT_SEPARATOR = " | ";

export const importableFieldTypes = new Set<EntityFieldType>(
  (Object.keys(EXCEL_FIELD_BEHAVIOR) as EntityFieldType[]).filter(type => EXCEL_FIELD_BEHAVIOR[type].access === "EDITABLE"),
);

const structureErrorMessage =
  "La estructura del archivo no coincide con los campos actuales de esta entidad. Descarga una nueva plantilla e inténtalo nuevamente.";
const invalidExcelFileMessage = "El archivo no es un Excel .xlsx válido o está dañado.";
type ImportField = EntityField & {
  options: Array<{
    id: string;
    label: string;
    value: string;
    sortOrder: number;
    isActive: boolean;
  }>;
};

export type EntityImportError = {
  row: number;
  field: string;
  message: string;
};

export type EntityImportValidationResult = {
  success: boolean;
  rowsRead: number;
  validRows: number;
  createRows: number;
  updateRows: number;
  unchangedRows: number;
  changeCount?: number;
  errorRows: number;
  errors: EntityImportError[];
};

type ParsedImportRow = {
  rowNumber: number;
  recordId: string | null;
  valuesByHeader: Map<string, unknown>;
  expectedUpdatedAt?: string;
  baseline?: RoundTripManifest["records"][number];
  editedFieldIds?: string[];
};

type ValidImportRow = {
  rowNumber: number;
  recordId?: string;
  values: SerializedFieldValue[];
  relations: RelationInput[];
  displayName: string;
  editedFieldIds?: string[];
  relationDisplayNames?: Record<string, string>;
};

type ImportPersistencePlan = {
  auditChanges: Prisma.AuditChangeCreateManyInput[];
  auditEvents: Prisma.AuditEventCreateManyInput[];
  records: Prisma.EntityRecordCreateManyInput[];
  relations: Prisma.EntityRelationCreateManyInput[];
  relationFieldIds: string[];
  values: Prisma.EntityValueCreateManyInput[];
  updatedRecords: Array<{ id: string; displayName: string }>;
  updatedRecordIds: string[];
  valueDeletes: Array<{ entityRecordId: string; entityFieldId: { in: string[] } }>;
  relationDeletes: Array<{ sourceRecordId: string; sourceFieldId: { in: string[] } }>;
};

type RelationTargetMatch = {
  id: string;
  displayName: string;
  entityTypeId: string;
};

export type RelationTargetLookup = (
  field: ImportField,
  displayNames: string[],
) => Promise<Map<string, RelationTargetMatch[]>>;

export class EntityImportUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EntityImportUserError";
  }
}

export class EntityImportValidationError extends Error {
  readonly errors: EntityImportError[];

  constructor(errors: EntityImportError[]) {
    super("Corrige los errores antes de importar.");
    this.name = "EntityImportValidationError";
    this.errors = errors;
  }
}

export function friendlyImportPersistenceError(error: unknown) {
  if (error instanceof IntegerReplacementError || error instanceof ExcelCompatibilityError) return error.message;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2034") return "Los datos cambiaron durante la importación. No se escribió ninguna fila; vuelve a validar el archivo.";
    if (error.code === "P2002") {
      return "Los datos cambiaron desde la validación. Vuelve a validar el archivo.";
    }

    if (error.code === "P2003") {
      return "No fue posible guardar los registros. No se importó ninguna fila.";
    }

    if (error.code === "P2028") {
      return "La importación tardó más de lo permitido. No se creó ningún registro.";
    }
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return "No fue posible conectar con la base de datos. No se importó ninguna fila.";
  }

  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    return "No fue posible guardar los registros. No se importó ninguna fila.";
  }

  if (error instanceof Error && /timeout|timed out|Transaction already closed/i.test(error.message)) {
    return "La importación tardó más de lo permitido. No se creó ningún registro.";
  }

  return "No fue posible guardar los registros. No se importó ninguna fila.";
}

export async function getEntityImportContext(
  contractId: string,
  entityTypeId: string,
  userId: string,
) {
  const authorized = await getAuthorizedRecordEntityType(contractId, entityTypeId, userId);

  if (!authorized) {
    return null;
  }

  const automatic = await captureTimeFieldIds(prisma, entityTypeId);
  let compatibility: ReturnType<typeof buildExcelCompatibility<ImportField>>;
  try { compatibility = buildExcelCompatibility(authorized.entityType.fields as ImportField[], automatic); }
  catch (error) {
    if (error instanceof ExcelCompatibilityError || error instanceof IntegerReplacementError) throw new EntityImportUserError(error.message);
    throw error;
  }
  return {
    ...authorized,
    importableFields: compatibility.editable,
    readOnlyFields: compatibility.readOnly,
    exportableFields: compatibility.exported,
    automaticFieldIds: automatic,
    compatibility,
  };
}

export function getImportableFields(fields: ImportField[]) {
  assertNoDuplicateFieldNames(fields.filter(field => field.isActive));
  return buildExcelCompatibility(fields).editable;
}

export function assertEntityImportable(fields: ImportField[]) {
  void fields;
}

export async function generateEntityTemplate({
  entityName,
  fields,
}: {
  entityName: string;
  fields: ImportField[];
}) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(toExcelSheetName(entityName));
  const headers = fields.map((field) => field.name);

  worksheet.addRow(headers.map(encodeExcelText));
  worksheet.views = [{ state: "frozen", ySplit: 1 }];
  worksheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: Math.max(headers.length, 1) },
  };

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };

  for (const [index, header] of headers.entries()) {
    worksheet.getColumn(index + 1).width = Math.min(Math.max(header.length + 4, 14), 36);
  }

  return workbook.xlsx.writeBuffer();
}

export async function generateEntityExport({
  contractId,
  entityTypeId,
  sort,
  query,
  userId,
}: {
  contractId: string;
  entityTypeId: string;
  sort?: {
    key?: string;
    direction?: string;
  };
  query?: string;
  userId: string;
}) {
  const context = await getEntityImportContext(contractId, entityTypeId, userId);

  if (!context) {
    return null;
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(toExcelSheetName(context.entityType.name));
  const fields = context.exportableFields;
  assertNoDuplicateFieldNames(fields);
  const headers = [RECORD_ID_HEADER, RECORD_VERSION_HEADER, ...fields.map((field) => field.name)];
  const manifest: RoundTripManifest = {
    version: 1, contractId, entityTypeId,
    fields: fields.map(field => ({ id: field.id, name: field.name, type: field.type, editable: context.importableFields.includes(field), semantics: excelFieldSemantics(field) })),
    records: [],
  };
  const orderedIds = await getEntityRecordIdsForSort({
    entityTypeId: context.entityType.id,
    fields: context.entityType.fields,
    listFields: getRecordListFields(context.entityType.fields),
    query,
    sort,
    defaultConfig: context.entityType.recordListConfig,
  });
  if (orderedIds.ids.length > ENTITY_IMPORT_LIMITS.maxRows) throw new EntityImportUserError(`La exportación supera ${ENTITY_IMPORT_LIMITS.maxRows} registros. Filtra los registros y expórtalos en lotes compatibles con importación.`);
  const records = await prisma.entityRecord.findMany({
    where: {
      id: { in: orderedIds.ids },
      entityTypeId: context.entityType.id,
    },
    include: {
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
    },
  });
  const recordOrder = new Map(orderedIds.ids.map((id, index) => [id, index]));

  records.sort((first, second) => {
    return (recordOrder.get(first.id) ?? 0) - (recordOrder.get(second.id) ?? 0);
  });

  worksheet.addRow(headers.map(encodeExcelText));
  worksheet.views = [{ state: "frozen", ySplit: 1 }];
  worksheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  };
  worksheet.getRow(1).font = { bold: true };

  for (const record of records) {
    const cells = fields.map((field) => {
      const value = record.values.find((item) => item.entityFieldId === field.id);
      const relationValue = (record.outgoingRelations ?? [])
        .filter((relation) => relation.sourceFieldId === field.id)
        .map((relation) => relation.targetRecord.displayName)
        .join(RELATION_IMPORT_EXPORT_SEPARATOR);
      if (field.type === "RELATION") {
        const names = (record.outgoingRelations ?? []).filter(relation => relation.sourceFieldId === field.id).map(relation => relation.targetRecord.displayName);
        return names.some(name => name.includes("|") || name.startsWith("[") || name !== name.trim()) ? JSON.stringify(names) : relationValue;
      }
      if (!value) return "";
      if (field.type === "DATETIME" && context.automaticFieldIds.includes(field.id)) {
        return formatPresentationDateTime(value.dateValue, resolvePresentationTimeZone(context.contract.presentationTimeZone));
      }
      return exportEntityValue(field, value);
    });
    cells.forEach((cell, index) => {
      if (typeof cell === "string") {
        try { assertPortableExcelText(cell, fields[index].name); }
        catch (error) { throw new EntityImportUserError((error as Error).message); }
      }
    });
    const updatedAt = record.updatedAt.toISOString();
    const row = worksheet.addRow([record.id, updatedAt, ...cells.map(cell => typeof cell === "string" ? encodeExcelText(cell) : cell)]);
    row.getCell(2).note = "Versión del registro. No modificar.";
    fields.forEach((field, index) => {
      if (context.readOnlyFields.includes(field)) {
        worksheet.getCell(1, index + 3).note = "Sólo lectura: los cambios en esta columna se ignoran al importar.";
        const instant = record.values.find(value => value.entityFieldId === field.id)?.dateValue;
        if (instant) row.getCell(index + 3).note = `Instante original UTC: ${instant.toISOString()}`;
      }
    });
    const baseline = { id: record.id, updatedAt, fingerprint: recordFingerprint(record), cells };
    row.getCell(1).note = recordIdentityNote(baseline);
    manifest.records.push(baseline);
  }
  writeRoundTripManifest(workbook, manifest);

  for (const [index, header] of headers.entries()) {
    worksheet.getColumn(index + 1).width = Math.min(Math.max(header.length + 4, 14), 42);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  if (buffer.byteLength > ENTITY_IMPORT_LIMITS.maxFileSizeBytes) throw new EntityImportUserError("La exportación supera 5 MB. Filtra los registros y expórtalos en lotes compatibles con importación.");
  return {
    buffer,
    count: records.length,
    entityName: context.entityType.name,
  };
}

export function exportFileName(entityName: string) {
  return templateFileName(entityName).replace("_plantilla.xlsx", "_datos.xlsx");
}

export function templateFileName(entityName: string) {
  const normalized = entityName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");

  return `${normalized || "entidad"}_plantilla.xlsx`;
}

export async function validateImportFile({
  contractId,
  entityTypeId,
  fields,
  file,
  existingUniqueValues,
  existingRecords,
  readOnlyFields = [],
}: {
  readOnlyFields?: ImportField[];
  contractId?: string;
  entityTypeId?: string;
  fields: ImportField[];
  file: File;
  existingUniqueValues?: ExistingUniqueValuesProvider;
  existingRecords?: ExistingRecord[];
}): Promise<EntityImportValidationResult> {
  const rows = await parseExcelRows({ fields, file, readOnlyFields, contractId, entityTypeId });
  const recordsForValidation =
    existingRecords ?? (entityTypeId ? await getExistingImportRecords(entityTypeId, rows) : undefined);
  const validation = await validateImportRows({
    fields,
    rows,
    existingUniqueValues,
    existingRecords: recordsForValidation,
    relationTargetLookup: contractId
      ? (field, displayNames) => getRelationTargetsByDisplayName(contractId, field, displayNames)
      : undefined,
  });

  return {
    success: validation.errors.length === 0,
    rowsRead: rows.length,
    validRows: validation.validRows.length,
    createRows: validation.createRows,
    updateRows: validation.updateRows,
    unchangedRows: validation.unchangedRows,
    changeCount: validation.changeCount,
    errorRows: new Set(validation.errors.map((error) => error.row)).size,
    errors: validation.errors,
  };
}

export async function importEntityRecords({
  contractId,
  entityTypeId,
  file,
  userId,
}: {
  contractId: string;
  entityTypeId: string;
  file: File;
  userId: string;
}) {
  const context = await getEntityImportContext(contractId, entityTypeId, userId);

  if (!context) {
    return null;
  }

  await assertGenericEntityWritesAllowed(prisma, [context.entityType.id]);
  const rows = await parseExcelRows({
    fields: context.importableFields,
    file,
    contractId,
    entityTypeId,
    readOnlyFields: context.readOnlyFields,
  });
  return prisma.$transaction(async (tx) => {
    await lockWritePolicyTargets(tx, [entityTypeId], true);
    await assertGenericEntityWritesAllowed(tx, [context.entityType.id]);
    const current = await tx.entityType.findFirst({
      where: { id: entityTypeId, contractId, isActive: true },
      include: { fields: {
        include: { options: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      } },
    });
    if (!current || excelDefinitionFingerprint(current.fields.filter(field => field.isActive)) !==
        excelDefinitionFingerprint(context.entityType.fields as ImportField[])) {
      throw new IntegerReplacementError("FIELD_DEFINITION_CHANGED", "La definición cambió durante la importación. Vuelve a validar; no se escribió ninguna fila.", 409);
    }
    const existingRows = rows.filter(row => row.recordId).sort((a, b) => a.recordId!.localeCompare(b.recordId!));
    await lockEntityRecordsForUpdate(tx, existingRows.map(row => row.recordId!), entityTypeId);
    const existingRecords = await getExistingImportRecords(context.entityType.id, rows, tx);
    const validation = await validateImportRows({
      fields: context.importableFields,
      rows,
      existingRecords,
      existingUniqueValues: (field) => getExistingUniqueValuesByRecord(context.entityType.id, field, tx),
      relationTargetLookup: (field, displayNames) =>
        getRelationTargetsByDisplayName(context.contract.id, field, displayNames, tx),
    });

    if (validation.errors.length > 0) {
      throw new EntityImportValidationError(validation.errors);
    }

    const primaryField = getPrimaryDisplayField(context.entityType.fields);
    if (primaryField && !context.importableFields.some((field) => field.id === primaryField.id)) {
      const existingById = new Map(existingRecords.map((record) => [record.id, record]));
      for (const row of validation.validRows) {
        const existing = row.recordId ? existingById.get(row.recordId) : undefined;
        if (existing) row.displayName = existing.displayName;
      }
    }

    const plan = buildImportPersistencePlan({
      contractId: context.contract.id,
      entityTypeId: context.entityType.id,
      entityTypeName: context.entityType.name,
      fields: context.importableFields,
      existingRecords,
      rows: validation.validRows,
      userId,
    });

    const pairs = integerReplacementPairs(current.fields as Parameters<typeof integerReplacementPairs>[0]);
    for (const row of rows.filter(row => row.recordId)) {
      const existing = existingRecords.find(record => record.id === row.recordId);
      const raw = Object.fromEntries(context.importableFields.map(field => [field.key, row.valuesByHeader.get(field.name)]));
      if (existing?.updatedAt) translateIntegerReplacement(pairs, raw, { ...existing, updatedAt: existing.updatedAt }, row.expectedUpdatedAt);
    }

    if (plan.records.length) await protectCaptureValues(tx,context.entityType.id,[]);
    const automatic = await captureTimeFieldIds(tx,context.entityType.id);
    if (context.importableFields.some(f=>automatic.includes(f.id))) throw new Error("La estructura del importador cambió; descarga una plantilla actualizada.");
    const groupedRelations = new Map<string, {fieldId:string;targetRecordIds:string[]}>();
    for (const relation of plan.relations) {
      const key = JSON.stringify([relation.sourceRecordId, relation.sourceFieldId]);
      const item = groupedRelations.get(key) ?? {fieldId:relation.sourceFieldId,targetRecordIds:[]};
      item.targetRecordIds.push(relation.targetRecordId); groupedRelations.set(key,item);
    }
    await assertRelationMutationCardinality(tx, [...groupedRelations.values()]);
    if (plan.updatedRecords.length > 0) {
      await updateRecordDisplayNames(tx, plan.updatedRecords);
    }

    const valueDeletes = groupImportDeletes(plan.valueDeletes.map(where => ({ recordId: where.entityRecordId, fieldIds: where.entityFieldId.in })));
    for (const deletion of valueDeletes) {
      await tx.entityValue.deleteMany({ where: { entityRecordId: deletion.recordIds.length === 1 ? deletion.recordIds[0] : { in: deletion.recordIds }, entityFieldId: { in: deletion.fieldIds } } });
    }
    const relationDeletes = groupImportDeletes(plan.relationDeletes.map(where => ({ recordId: where.sourceRecordId, fieldIds: where.sourceFieldId.in })));
    for (const deletion of relationDeletes) {
      await tx.entityRelation.deleteMany({ where: { sourceRecordId: deletion.recordIds.length === 1 ? deletion.recordIds[0] : { in: deletion.recordIds }, sourceFieldId: { in: deletion.fieldIds } } });
    }
    if (plan.updatedRecordIds.length) {
      const updatedAt = new Date(Math.max(Date.now(), ...existingRecords.map(record => (record.updatedAt?.getTime() ?? 0) + 1)));
      await tx.entityRecord.updateMany({ where: { id: { in: plan.updatedRecordIds }, entityTypeId }, data: { updatedAt } });
    }

    if (plan.records.length > 0) {
      await tx.entityRecord.createMany({ data: plan.records });
    }

    if (plan.values.length > 0) {
      await tx.entityValue.createMany({ data: plan.values });
    }

    if (plan.relations.length > 0) {
      await tx.entityRelation.createMany({
        data: plan.relations,
        skipDuplicates: true,
      });
    }

    if (plan.auditEvents.length > 0) {
      await tx.auditEvent.createMany({ data: plan.auditEvents });
    }

    if (plan.auditChanges.length > 0) {
      await tx.auditChange.createMany({ data: plan.auditChanges });
    }

    return {
      importedCount: validation.validRows.length,
      createdCount: plan.records.length,
      updatedCount: plan.updatedRecordIds.length,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 30000 });
}

function groupImportDeletes(deletions: Array<{ recordId: string; fieldIds: string[] }>) {
  if (deletions.length < 2) return deletions.map(deletion => ({ recordIds: [deletion.recordId], fieldIds: deletion.fieldIds }));
  const recordsByField = new Map<string, string[]>();
  for (const deletion of deletions) {
    for (const fieldId of deletion.fieldIds) {
      const records = recordsByField.get(fieldId) ?? [];
      records.push(deletion.recordId);
      recordsByField.set(fieldId, records);
    }
  }
  return [...recordsByField].map(([fieldId, recordIds]) => ({ fieldIds: [fieldId], recordIds }));
}

function changedImportRelations(existing: ExistingRecord | undefined, relations: RelationInput[]) {
  return relations.filter(relation => {
    if (!existing) return true;
    const oldIds = (existing.outgoingRelations ?? []).filter(old => old.sourceFieldId === relation.fieldId).map(old => old.targetRecordId).sort();
    return JSON.stringify(oldIds) !== JSON.stringify([...relation.targetRecordIds].sort());
  });
}

/** The same canonical delta classifies preview rows and decides all persistence writes. */
function compareImportRow(
  fields: ImportField[],
  row: Pick<ValidImportRow, "values" | "relations">,
  existing: ExistingRecord | undefined,
) {
  const valueChanges = buildValueChanges({
    fields: fields.filter(field => field.type !== "RELATION"),
    oldValues: existing?.values ?? [],
    newValues: row.values,
  });
  const changedRelations = changedImportRelations(existing, row.relations ?? []);
  const kind = !existing ? "CREATE" : valueChanges.length || changedRelations.length ? "UPDATE" : "UNCHANGED";
  return { kind, valueChanges, changedRelations };
}

export function buildImportPersistencePlan({
  contractId,
  entityTypeId,
  entityTypeName,
  existingRecords = [],
  fields,
  rows,
  userId,
}: {
  contractId: string;
  entityTypeId: string;
  entityTypeName: string;
  existingRecords?: ExistingRecord[];
  fields: ImportField[];
  rows: ValidImportRow[];
  userId: string;
}): ImportPersistencePlan {
  const records: Prisma.EntityRecordCreateManyInput[] = [];
  const values: Prisma.EntityValueCreateManyInput[] = [];
  const relations: Prisma.EntityRelationCreateManyInput[] = [];
  const auditEvents: Prisma.AuditEventCreateManyInput[] = [];
  const auditChanges: Prisma.AuditChangeCreateManyInput[] = [];
  const updatedRecords: Array<{ id: string; displayName: string }> = [];
  const updatedRecordIds: string[] = [];
  const valueDeletes: ImportPersistencePlan["valueDeletes"] = [];
  const relationDeletes: ImportPersistencePlan["relationDeletes"] = [];
  const existingById = new Map(existingRecords.map((record) => [record.id, record]));
  const relationFieldIds = fields.filter((field) => field.type === "RELATION").map((field) => field.id);

  for (const row of rows) {
    const recordId = row.recordId ?? randomUUID();
    const auditEventId = randomUUID();
    const existingRecord = row.recordId ? existingById.get(row.recordId) : undefined;

    const { kind, valueChanges: changes, changedRelations } = compareImportRow(fields, row, existingRecord);
    const changedValueIds = changes.map(change => change.entityFieldId!);
    if (kind === "UNCHANGED") continue;

    if (existingRecord) {
      updatedRecordIds.push(recordId);
      if (existingRecord.displayName !== row.displayName) updatedRecords.push({ id: recordId, displayName: row.displayName });
      if (changedValueIds.length) valueDeletes.push({ entityRecordId: recordId, entityFieldId: { in: changedValueIds } });
      if (changedRelations.length) relationDeletes.push({ sourceRecordId: recordId, sourceFieldId: { in: changedRelations.map(relation => relation.fieldId) } });
    } else {
      records.push({ id: recordId, entityTypeId, displayName: row.displayName });
    }
    for (const value of row.values.filter(item => !isEmptySerializedValue(item) && (!existingRecord || changedValueIds.includes(item.fieldId)))) {
      values.push({ entityRecordId: recordId, entityFieldId: value.fieldId,
        textValue: value.textValue ?? null, integerValue: value.integerValue ?? null,
        decimalValue: value.decimalValue ?? null, booleanValue: value.booleanValue ?? null,
        dateValue: value.dateValue ?? null, jsonValue: value.jsonValue ?? Prisma.JsonNull });
    }
    for (const relation of changedRelations) {
      for (const targetRecordId of relation.targetRecordIds) relations.push({ sourceRecordId: recordId, sourceFieldId: relation.fieldId, targetRecordId });
      changes.push({ entityFieldId: relation.fieldId, fieldName: fields.find(field => field.id === relation.fieldId)!.name,
        oldValue: (existingRecord?.outgoingRelations ?? []).filter(old => old.sourceFieldId === relation.fieldId).map(old => ({ id: old.targetRecordId, displayName: old.targetRecord?.displayName ?? null })),
        newValue: relation.targetRecordIds.map(id => ({ id, displayName: row.relationDisplayNames?.[id] ?? null })) });
    }

    auditEvents.push({
      id: auditEventId,
      contractId,
      entityTypeId,
      entityRecordId: recordId,
      actorUserId: userId,
      action: existingRecord ? "RECORD_UPDATED" : "RECORD_CREATED",
      summary: existingRecord
        ? `Actualizó ${entityTypeName} ${row.displayName} desde Excel`
        : `Importó ${entityTypeName} ${row.displayName}`,
      metadata: {
        displayName: row.displayName,
        entityTypeName,
        source: "excel_import",
      },
    });

    for (const change of changes) {
      auditChanges.push({
        auditEventId,
        entityFieldId: change.entityFieldId ?? null,
        fieldName: change.fieldName,
        oldValue: change.oldValue ?? Prisma.JsonNull,
        newValue: change.newValue ?? Prisma.JsonNull,
      });
    }
  }

  return {
    auditChanges,
    auditEvents,
    records,
    relationFieldIds,
    relations,
    updatedRecords,
    updatedRecordIds,
    valueDeletes,
    relationDeletes,
    values,
  };
}

export async function parseExcelRows({
  fields,
  file,
  contractId,
  entityTypeId,
  readOnlyFields = [],
}: {
  fields: ImportField[];
  file: File;
  readOnlyFields?: ImportField[];
  contractId?: string;
  entityTypeId?: string;
}): Promise<ParsedImportRow[]> {
  assertNoDuplicateFieldNames([...fields, ...readOnlyFields]);
  assertExcelFile(file);

  const workbook = new ExcelJS.Workbook();

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    await workbook.xlsx.load(await excelXmlWithSafeUnicode(buffer) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    throw new EntityImportUserError(invalidExcelFileMessage);
  }

  let manifest: RoundTripManifest | undefined;
  try { manifest = readRoundTripManifest(workbook); }
  catch (error) { throw new EntityImportUserError((error as Error).message); }
  if (manifest && ((contractId && manifest.contractId !== contractId) || (entityTypeId && manifest.entityTypeId !== entityTypeId))) {
    throw new EntityImportUserError("El Excel pertenece a otro contrato o entidad.");
  }
  const currentFields = [...fields, ...readOnlyFields];
  const aliased = manifest?.fields.map(original => {
    const current = currentFields.find(field => field.id === original.id);
    if (!current || current.type !== original.type || (original.semantics && original.semantics !== excelFieldSemantics(current))) throw new EntityImportUserError(`Columna incompatible: ${original.name}. El campo fue eliminado, desactivado o cambió de tipo.`);
    return { ...current, name: original.name };
  });
  if (manifest) {
    const missing = fields.filter(field => (parseFieldConfig(field.config).validation.required ?? field.required) && !manifest!.fields.some(original => original.id === field.id));
    if (missing.length) throw new EntityImportUserError(`Columnas faltantes: ${missing.map(field => field.name).join(", ")}. Se agregaron campos obligatorios; descarga otra exportación.`);
  }
  const parsedFields = aliased ? aliased.filter((field, index) => fields.some(current => current.id === field.id) && manifest!.fields[index].editable) : fields;
  const parsedReadOnly = aliased ? aliased.filter(field => !parsedFields.includes(field)) : readOnlyFields;
  const selection = selectImportWorksheet(workbook, parsedFields, parsedReadOnly);
  const worksheet = selection.worksheet;

  if (!worksheet) {
    throw new EntityImportUserError(selection.errorMessage);
  }

  const headerRow = worksheet.getRow(1);
  const headers = rowValues(headerRow).map(cellToHeader);
  const hasRecordId = validateHeaders(headers, parsedFields, worksheet.name, parsedReadOnly);
  const hasVersion = hasRecordId && headers[1] === RECORD_VERSION_HEADER;
  const prefix = hasRecordId ? (hasVersion ? 2 : 1) : 0;
  const fieldHeaders = headers.slice(prefix);
  if (manifest && (!hasRecordId || !hasVersion)) throw new EntityImportUserError("Conserva las columnas __record_id y __record_updated_at de la exportación.");

  const rows: ParsedImportRow[] = [];

  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    if (rowValues(row).slice(headers.length).some(value => value !== null && value !== undefined && value !== "")) {
      throw new EntityImportUserError(`Fila ${rowNumber}: hay valores en columnas sin encabezado. Agrega encabezados válidos o elimina esas columnas.`);
    }
    const values = importRowValues({ fields: parsedFields, hasRecordId, headers, row });
    const recordId = hasRecordId ? String(values[0] ?? "").trim() : "";
    const fieldValues = values.slice(prefix);

    if (values.every(isBlankCellValue)) {
      continue;
    }

    if (rows.length >= ENTITY_IMPORT_LIMITS.maxRows) {
      throw new EntityImportUserError(
        `Puedes importar hasta ${ENTITY_IMPORT_LIMITS.maxRows} filas por archivo.`,
      );
    }

    const expectedUpdatedAt = hasVersion ? String(values[1] ?? "").trim() : undefined;
    if (hasVersion && recordId && (!expectedUpdatedAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expectedUpdatedAt) || !Number.isFinite(Date.parse(expectedUpdatedAt)))) throw new EntityImportUserError(`Fila ${rowNumber}: versión de registro vacía o inválida.`);
    if (manifest && recordId && rows.some(row => row.recordId === recordId)) throw new EntityImportUserError(`Fila ${rowNumber}: el identificador está duplicado dentro del archivo.`);
    const baseline = manifest?.records.find(record => record.id === recordId);
    const note = row.getCell(1).note;
    const noteText = typeof note === "string" ? note : note?.texts?.map(part => part.text).join("");
    if (!manifest && noteText?.startsWith("OPCO record: ")) throw new EntityImportUserError("Faltan los metadatos firmados de esta exportación. No se reinterpretará como plantilla antigua; descarga otra exportación.");
    if (manifest && recordId && !baseline) throw new EntityImportUserError(`Fila ${rowNumber}: el identificador no pertenece a esta exportación.`);
    if (!recordId && (expectedUpdatedAt || noteText?.startsWith("OPCO record: "))) throw new EntityImportUserError(`Fila ${rowNumber}: falta __record_id; no se creará un duplicado del registro exportado.`);
    if (baseline && noteText !== recordIdentityNote(baseline)) throw new EntityImportUserError(`Fila ${rowNumber}: el identificador original o su nota de identidad fue modificado. Conserva la identidad exportada.`);
    if (baseline && expectedUpdatedAt !== baseline.updatedAt) throw new EntityImportUserError(`Fila ${rowNumber}: la versión original fue modificada.`);
    const valuesByHeader = new Map<string, unknown>();
    const editedFieldIds: string[] = [];
    fieldHeaders.forEach((header, index) => {
      const parsed = parsedFields.find(field => field.name === header);
      if (!parsed) return;
      const current = fields.find(field => field.id === parsed.id)!;
      valuesByHeader.set(current.name, fieldValues[index]);
      const baselineIndex = manifest?.fields.findIndex(field => field.id === current.id) ?? -1;
      if (baseline && !sameExcelCell(fieldValues[index], baseline.cells[baselineIndex])) editedFieldIds.push(current.id);
    });
    rows.push({ rowNumber, recordId: recordId || null, expectedUpdatedAt, baseline,
      ...(baseline ? { editedFieldIds } : {}), valuesByHeader });
  }

  return rows;
}

function selectImportWorksheet(workbook: ExcelJS.Workbook, fields: ImportField[], readOnlyFields: ImportField[]) {
  if (workbook.worksheets.length === 0) {
    return {
      worksheet: null,
      errorMessage: buildStructureErrorMessage([], fields, null, readOnlyFields),
    };
  }

  for (const worksheet of workbook.worksheets) {
    if (worksheet.name === ROUND_TRIP_SHEET) continue;
    const headers = rowValues(worksheet.getRow(1)).map(cellToHeader);
    const validation = getHeaderValidation(headers, fields, readOnlyFields);

    if (validation.valid) {
      return { worksheet, errorMessage: null };
    }
  }

  const firstWorksheet = workbook.worksheets[0];
  const headers = rowValues(firstWorksheet.getRow(1)).map(cellToHeader);

  return {
    worksheet: null,
    errorMessage: buildStructureErrorMessage(headers, fields, firstWorksheet.name, readOnlyFields),
  };
}

export type ExistingUniqueValuesProvider = (field: ImportField) => Promise<Map<string, string> | Set<string>>;

export type ExistingRecord = {
  id: string;
  updatedAt?: Date;
  outgoingRelations?: Array<{ sourceFieldId: string; targetRecordId: string; targetRecord?: { displayName: string } }>;
  displayName: string;
  values: Array<{
    entityFieldId: string;
    textValue: string | null;
    integerValue: number | null;
    decimalValue: Prisma.Decimal | null;
    booleanValue: boolean | null;
    dateValue: Date | null;
    jsonValue: Prisma.JsonValue | null;
  }>;
};

export async function validateImportRows({
  fields,
  rows,
  existingUniqueValues,
  existingRecords,
  relationTargetLookup,
}: {
  fields: ImportField[];
  rows: ParsedImportRow[];
  existingUniqueValues?: ExistingUniqueValuesProvider;
  existingRecords?: ExistingRecord[];
  relationTargetLookup?: RelationTargetLookup;
}) {
  const errors: EntityImportError[] = [];
  const candidateRows: ValidImportRow[] = [];
  const existingById = new Map((existingRecords ?? []).map((record) => [record.id, record]));
  const seenRecordIds = new Set<string>();
  const relationTargets = await resolveImportRelationTargets({
    errors,
    fields,
    relationTargetLookup,
    rows,
  });

  for (const row of rows) {
    const formData = new FormData();
    const recordId = row.recordId?.trim() || undefined;

    if (recordId) {
      if (seenRecordIds.has(recordId)) {
        errors.push({
          row: row.rowNumber,
          field: RECORD_ID_HEADER,
          message: "El identificador de registro está duplicado dentro del archivo.",
        });
        continue;
      }

      seenRecordIds.add(recordId);

      if (!existingById.has(recordId)) {
        errors.push({
          row: row.rowNumber,
          field: RECORD_ID_HEADER,
          message: "El registro indicado ya no existe.",
        });
        continue;
      }
    }

    const existing = recordId ? existingById.get(recordId) : undefined;
    if (existing && ((row.expectedUpdatedAt && row.expectedUpdatedAt !== existing.updatedAt?.toISOString()) ||
        (row.baseline && row.baseline.fingerprint !== recordFingerprint(existing)))) {
      errors.push({ row: row.rowNumber, field: RECORD_VERSION_HEADER, message: "El registro cambió desde la exportación. Descarga otra exportación; no se sobrescribieron datos." });
      continue;
    }
    const editedFields = row.editedFieldIds ? fields.filter(field => row.editedFieldIds!.includes(field.id)) : fields;
    try {
      for (const field of editedFields) {
        if (field.type === "RELATION") {
          continue;
        }

        for (const value of excelValueToFormValues(field, row.valuesByHeader.get(field.name))) {
          formData.append(fieldInputName(field.id), value);
        }
      }
    } catch (error) {
      if (error instanceof FieldValidationError) {
        for (const [fieldId, messages] of Object.entries(error.fieldErrors)) {
          const field = fields.find((item) => item.id === fieldId);
          for (const message of messages) {
            errors.push({
              row: row.rowNumber,
              field: field?.name ?? "Archivo",
              message,
            });
          }
        }
        continue;
      }

      throw error;
    }

    let values: SerializedFieldValue[];
    let relations: RelationInput[];

    try {
      appendResolvedRelationValues({
        errors,
        fieldTargets: relationTargets,
        fields: editedFields,
        formData,
        row,
      });
      values = validateRecordValues({ fields: editedFields, formData, mode: recordId ? "edit" : "create" });
      for (const value of values) {
        const field = editedFields.find(field => field.id === value.fieldId);
        if (field && typeof value.textValue === "string") {
          try { assertPortableExcelText(value.textValue, field.name); }
          catch (error) { throw new FieldValidationError({ [field.id]: [(error as Error).message] }); }
        }
        if (field && value.decimalValue && (field.type === "DECIMAL" || field.type === "MONEY")) {
          // EntityValue.decimalValue is PostgreSQL DECIMAL(20,6). Never let the DB round silently.
          if (value.decimalValue.decimalPlaces() > 6 || value.decimalValue.abs().gte("100000000000000")) {
            throw new FieldValidationError({ [field.id]: ["El valor debe tener como máximo 14 dígitos enteros y 6 decimales; no se redondeará automáticamente."] });
          }
        }
      }
      relations = validateRelationInputs({ fields: editedFields, formData });
      if (existing && row.editedFieldIds) {
        values = [
          ...existing.values.filter(value => fields.some(field => field.id === value.entityFieldId) && !row.editedFieldIds!.includes(value.entityFieldId))
            .map(value => ({ ...value, fieldId: value.entityFieldId, jsonValue: value.jsonValue ?? undefined })),
          ...values,
        ];
        relations = [
          ...fields.filter(field => field.type === "RELATION" && !row.editedFieldIds!.includes(field.id))
            .map(field => ({ fieldId: field.id, targetRecordIds: (existing.outgoingRelations ?? []).filter(relation => relation.sourceFieldId === field.id).map(relation => relation.targetRecordId) })),
          ...relations,
        ];
      }
    } catch (error) {
      if (error instanceof FieldValidationError) {
        for (const [fieldId, messages] of Object.entries(error.fieldErrors)) {
          const field = fields.find((item) => item.id === fieldId);
          for (const message of messages) {
            errors.push({
              row: row.rowNumber,
              field: field?.name ?? "Archivo",
              message,
            });
          }
        }
        continue;
      }

      throw error;
    }

    if (existing && !row.expectedUpdatedAt) {
      if (compareImportRow(fields, { values, relations }, existing).kind === "UPDATE") {
        errors.push({ row: row.rowNumber, field: RECORD_VERSION_HEADER, message: "Para actualizar este registro se requiere su versión. Descarga una exportación actual; la plantilla tradicional sigue disponible para altas." });
        continue;
      }
    }
    if (!errors.some((error) => error.row === row.rowNumber)) {
      const primary = getPrimaryDisplayField(fields);
      const primaryChanged = primary?.type === "RELATION"
        ? changedImportRelations(existing, relations).some(relation => relation.fieldId === primary.id)
        : buildValueChanges({ fields: primary ? [primary] : [], oldValues: existing?.values ?? [], newValues: values }).length > 0;
      candidateRows.push({
        rowNumber: row.rowNumber,
        recordId,
        editedFieldIds: row.editedFieldIds,
        relationDisplayNames: Object.fromEntries(Array.from(relationTargets.values()).flatMap(targets => Array.from(targets.values()).flat().map(target => [target.id, target.displayName]))),
        values,
        relations,
        displayName: existing && !primaryChanged ? existing.displayName : getImportRowDisplayName({
          fieldTargets: relationTargets,
          fields,
          relations,
          values,
        }),
      });
    }
  }

  await validateUniqueImportRows({
    errors,
    existingUniqueValues,
    fields,
    rows: candidateRows,
  });

  const validRows = candidateRows.filter(
    (row) => !errors.some((error) => error.row === row.rowNumber),
  );
  const summary = { createRows: 0, updateRows: 0, unchangedRows: 0, changeCount: 0 };
  for (const row of validRows) {
    const existing = row.recordId ? existingById.get(row.recordId) : undefined;
    const delta = compareImportRow(fields, row, existing);
    if (delta.kind === "CREATE") summary.createRows++;
    else if (delta.kind === "UNCHANGED") summary.unchangedRows++;
    else {
      summary.updateRows++;
      summary.changeCount += delta.valueChanges.length + delta.changedRelations.length;
    }
  }

  return { ...summary, errors, validRows };
}

async function validateUniqueImportRows({
  errors,
  existingUniqueValues,
  fields,
  rows,
}: {
  errors: EntityImportError[];
  existingUniqueValues?: ExistingUniqueValuesProvider;
  fields: ImportField[];
  rows: ValidImportRow[];
}) {
  for (const field of fields.filter((item) => item.isUnique)) {
    const updatedRecordIds = new Set(rows.filter(row => !row.editedFieldIds || row.editedFieldIds.includes(field.id)).map(row => row.recordId).filter(Boolean));
    const seen = new Map<string, ValidImportRow>();
    const existingBySignature = existingUniqueValues
      ? normalizeExistingUniqueValues(await existingUniqueValues(field))
      : new Map<string, string>();

    for (const row of rows) {
      if (row.editedFieldIds && !row.editedFieldIds.includes(field.id)) continue;
      const value = row.values.find((item) => item.fieldId === field.id);

      if (!value || isEmptySerializedValue(value)) {
        continue;
      }

      const signature = uniqueValueSignature(value);
      const previous = seen.get(signature);

      if (previous) {
        errors.push({
          row: row.rowNumber,
          field: field.name,
          message: "Este valor está duplicado dentro del archivo.",
        });
        continue;
      }

      seen.set(signature, row);

      const ownerRecordId = existingBySignature.get(signature);

      if (
        ownerRecordId &&
        ownerRecordId !== row.recordId &&
        !updatedRecordIds.has(ownerRecordId)
      ) {
        errors.push({
          row: row.rowNumber,
          field: field.name,
          message: "Este valor ya existe.",
        });
      }
    }
  }
}

function normalizeExistingUniqueValues(values: Map<string, string> | Set<string>) {
  if (values instanceof Map) {
    return values;
  }

  return new Map(Array.from(values).map((signature) => [signature, "__external__"]));
}

type ResolvedRelationTargetsByField = Map<string, Map<string, RelationTargetMatch[]>>;

function getImportRowDisplayName({
  fieldTargets,
  fields,
  relations,
  values,
}: {
  fieldTargets: ResolvedRelationTargetsByField;
  fields: ImportField[];
  relations: RelationInput[];
  values: SerializedFieldValue[];
}) {
  const primaryField = getPrimaryDisplayField(fields);
  const displayRelations: RecordDisplayRelation[] = [];

  if (primaryField?.type === "RELATION") {
    const targetRecordId = relations.find((relation) => relation.fieldId === primaryField.id)
      ?.targetRecordIds[0];
    const target = targetRecordId
      ? Array.from(fieldTargets.get(primaryField.id)?.values() ?? [])
        .flat()
        .find((match) => match.id === targetRecordId)
      : undefined;

    if (target) {
      displayRelations.push({
        displayName: target.displayName,
        fieldId: primaryField.id,
        targetRecordId: target.id,
      });
    }
  }

  return getRecordDisplayNameWithRelations({
    fields,
    relations: displayRelations,
    values,
  });
}

async function resolveImportRelationTargets({
  errors,
  fields,
  relationTargetLookup,
  rows,
}: {
  errors: EntityImportError[];
  fields: ImportField[];
  relationTargetLookup?: RelationTargetLookup;
  rows: ParsedImportRow[];
}): Promise<ResolvedRelationTargetsByField> {
  const relationFields = fields.filter((field) => field.type === "RELATION");
  const targetsByField = new Map<string, Map<string, RelationTargetMatch[]>>();

  for (const field of relationFields) {
    const displayNames = Array.from(
      new Set(
        rows.flatMap((row) =>
          row.editedFieldIds && !row.editedFieldIds.includes(field.id) ? [] : relationDisplayNamesFromCell(row.valuesByHeader.get(field.name)),
        ),
      ),
    );

    if (displayNames.length === 0) {
      targetsByField.set(field.id, new Map());
      continue;
    }

    if (!relationTargetLookup) {
      for (const row of rows) {
        if ((!row.editedFieldIds || row.editedFieldIds.includes(field.id)) && relationDisplayNamesFromCell(row.valuesByHeader.get(field.name)).length > 0) {
          errors.push({
            row: row.rowNumber,
            field: field.name,
            message: "No fue posible resolver registros relacionados para este campo.",
          });
        }
      }
      targetsByField.set(field.id, new Map());
      continue;
    }

    targetsByField.set(field.id, await relationTargetLookup(field, displayNames));
  }

  return targetsByField;
}

function appendResolvedRelationValues({
  errors,
  fieldTargets,
  fields,
  formData,
  row,
}: {
  errors: EntityImportError[];
  fieldTargets: ResolvedRelationTargetsByField;
  fields: ImportField[];
  formData: FormData;
  row: ParsedImportRow;
}) {
  for (const field of fields.filter((item) => item.type === "RELATION")) {
    const names = relationDisplayNamesFromCell(row.valuesByHeader.get(field.name));
    const name = fieldInputName(field.id);
    const targets = fieldTargets.get(field.id) ?? new Map();

    formData.delete(name);

    for (const displayName of names) {
      const matches = targets.get(displayName) ?? [];

      if (matches.length === 0) {
        errors.push({
          row: row.rowNumber,
          field: field.name,
          message: `No existe un registro relacionado con displayName “${displayName}”.`,
        });
        continue;
      }

      if (matches.length > 1) {
        errors.push({
          row: row.rowNumber,
          field: field.name,
          message: `El displayName “${displayName}” es ambiguo para ${field.name}.`,
        });
        continue;
      }

      formData.append(name, matches[0].id);
    }
  }
}

function parseLabelList(value: unknown, separator: RegExp): string[] {
  const text = String(value).trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.every(item => typeof item === "string")) return parsed;
    } catch { /* Legacy labels may start with a bracket. */ }
  }
  return text.split(separator).map(item => item.trim()).filter(Boolean);
}

function relationDisplayNamesFromCell(value: unknown) {
  if (isBlankCellValue(value)) {
    return [];
  }

  return Array.from(
    new Set(parseLabelList(value, /\s*\|\s*/)),
  );
}

async function getRelationTargetsByDisplayName(
  contractId: string,
  field: ImportField,
  displayNames: string[],
  client: Prisma.TransactionClient = prisma,
) {
  const config = getRelationConfig(field.config);

  if (!config.targetEntityTypeId || displayNames.length === 0) {
    return new Map<string, RelationTargetMatch[]>();
  }

  const targets = await client.entityRecord.findMany({
    where: {
      displayName: { in: displayNames },
      entityType: {
        id: config.targetEntityTypeId,
        contractId,
      },
    },
    select: {
      id: true,
      displayName: true,
      entityTypeId: true,
    },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
  });
  const byDisplayName = new Map<string, RelationTargetMatch[]>();

  for (const target of targets) {
    byDisplayName.set(target.displayName, [
      ...(byDisplayName.get(target.displayName) ?? []),
      target,
    ]);
  }

  return byDisplayName;
}

function assertNoDuplicateFieldNames(fields: ImportField[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const field of fields) {
    if (seen.has(field.name)) {
      duplicates.add(field.name);
    }

    seen.add(field.name);
  }

  if (duplicates.size > 0) {
    throw new EntityImportUserError(
      `Existen campos importables con nombres duplicados: ${Array.from(duplicates).join(", ")}.`,
    );
  }
}

function assertExcelFile(file: File) {
  if (file.size > ENTITY_IMPORT_LIMITS.maxFileSizeBytes) {
    throw new EntityImportUserError("El archivo no puede superar 5 MB.");
  }

  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new EntityImportUserError(
      "Selecciona una plantilla Excel descargada desde esta entidad.",
    );
  }
}

function validateHeaders(
  headers: string[],
  fields: ImportField[],
  worksheetName?: string,
  readOnlyFields: ImportField[] = [],
) {
  const validation = getHeaderValidation(headers, fields, readOnlyFields);

  if (!validation.valid) {
    throw new EntityImportUserError(buildStructureErrorMessage(headers, fields, worksheetName ?? null, readOnlyFields));
  }

  return validation.hasRecordId;
}

function getHeaderValidation(headers: string[], fields: ImportField[], readOnlyFields: ImportField[]) {
  const expectedHeaders = fields.map((field) => field.name);
  const hasRecordId = headers[0] === RECORD_ID_HEADER;
  const comparableHeaders = (hasRecordId ? headers.slice(headers[1] === RECORD_VERSION_HEADER ? 2 : 1) : headers).filter(
    (header) => !readOnlyFields.some((field) => field.name === header),
  );

  if (headers.length === 0 || headers.some((header) => !header)) {
    return { valid: false, hasRecordId };
  }

  const duplicateHeaders = headers.filter((header, index) => headers.indexOf(header) !== index);

  if (duplicateHeaders.length > 0) {
    return { valid: false, hasRecordId };
  }

  if (
    comparableHeaders.length !== expectedHeaders.length ||
    comparableHeaders.some((header, index) => header !== expectedHeaders[index])
  ) {
    return { valid: false, hasRecordId };
  }

  return { valid: true, hasRecordId };
}

function buildStructureErrorMessage(
  headers: string[],
  fields: ImportField[],
  worksheetName: string | null,
  readOnlyFields: ImportField[],
) {
  const expectedHeaders = fields.map((field) => field.name);
  const hasRecordId = headers[0] === RECORD_ID_HEADER;
  const comparableHeaders = (hasRecordId ? headers.slice(headers[1] === RECORD_VERSION_HEADER ? 2 : 1) : headers).filter(
    (header) => !readOnlyFields.some((field) => field.name === header),
  );
  const details: string[] = [];

  details.push(worksheetName ? `Hoja utilizada: "${worksheetName}".` : "No se encontró una hoja para importar.");

  if (headers.length === 0) {
    details.push("La fila 1 no tiene encabezados.");
  }

  if (headers.some((header) => !header)) {
    details.push("Hay encabezados vacíos.");
  }

  const duplicateHeaders = Array.from(new Set(headers.filter((header, index) => header && headers.indexOf(header) !== index)));

  if (duplicateHeaders.length > 0) {
    details.push(`Headers duplicados: ${duplicateHeaders.join(", ")}.`);
  }

  const missingHeaders = expectedHeaders.filter((header) => !comparableHeaders.includes(header));
  const extraHeaders = comparableHeaders.filter((header) => header && !expectedHeaders.includes(header));

  if (missingHeaders.length > 0) {
    details.push(`Columnas faltantes: ${missingHeaders.join(", ")}.`);
  }

  if (extraHeaders.length > 0) {
    details.push(`Columnas extra: ${extraHeaders.join(", ")}.`);
  }

  const sameHeaderSet =
    missingHeaders.length === 0 &&
    extraHeaders.length === 0 &&
    comparableHeaders.length === expectedHeaders.length;
  const wrongOrder = sameHeaderSet && comparableHeaders.some((header, index) => header !== expectedHeaders[index]);

  if (wrongOrder) {
    details.push(`Orden esperado: ${expectedHeaders.join(", ")}.`);
  }

  if (headers.includes(RECORD_ID_HEADER) && !hasRecordId) {
    details.push(`${RECORD_ID_HEADER} solo puede estar en la primera columna.`);
  }

  return `${structureErrorMessage} ${details.join(" ")}`;
}

function rowValues(row: ExcelJS.Row) {
  const values = Array.isArray(row.values) ? row.values.slice(1) : [];

  return Array.from(values);
}

function cellToHeader(value: unknown) {
  return String(cellToImportValue(value) ?? "").trim();
}

function importRowValues({
  fields,
  hasRecordId,
  headers,
  row,
}: {
  fields: ImportField[];
  hasRecordId: boolean;
  headers: string[];
  row: ExcelJS.Row;
}) {
  return headers.map((header, index) => {
    const field = fields.find(field => field.name === header);
    if (!field && !(hasRecordId && (index === 0 || index === 1 && header === RECORD_VERSION_HEADER))) return "";
    const preserveText = field?.type === "TEXT" || field?.type === "TEXTAREA";

    return cellToImportValueFromCell(row.getCell(index + 1), preserveText);
  });
}

function cellToImportValueFromCell(cell: ExcelJS.Cell, preserveText: boolean): unknown {
  if (!preserveText) {
    return cellToImportValue(cell.value, cell.address);
  }

  return textCellToImportValue(cell);
}

function textCellToImportValue(cell: ExcelJS.Cell) {
  const value = cell.value;

  if (value === null || value === undefined) {
    return "";
  }

  if (value instanceof Date) {
    return cellToImportValue(value);
  }

  if (typeof value === "object") {
    const record = value as { formula?: unknown; result?: unknown; text?: string; richText?: Array<{ text?: string }> };

    if (record.formula !== undefined) {
      return cellToImportValue(value, cell.address);
    }

    if (record.text !== undefined || Array.isArray(record.richText)) {
      return cellToImportValue(value, cell.address);
    }
  }

  if (typeof value === "number") {
    return formatNumericTextCell(value, cell.numFmt) ?? cell.text;
  }

  return cell.text || cellToImportValue(value, cell.address);
}

function formatNumericTextCell(value: number, numFmt?: string) {
  if (!numFmt || !Number.isFinite(value)) {
    return null;
  }

  const normalizedFormat = numFmt.replace(/"/g, "");
  const station = /^([0#]+)\+([0#]+)([,.]([0#]+))?$/.exec(normalizedFormat);

  if (station) {
    return formatStationNumber(value, {
      decimalPlaces: station[4]?.length ?? 0,
      decimalSeparator: station[3]?.[0] ?? ".",
      leftDigits: station[1].length,
      rightDigits: station[2].length,
    });
  }

  const paddedInteger = /^(\+?)(0+)$/.exec(normalizedFormat);

  if (paddedInteger && Number.isInteger(value)) {
    return `${paddedInteger[1]}${String(Math.abs(value)).padStart(paddedInteger[2].length, "0")}`;
  }

  return null;
}

function formatStationNumber(
  value: number,
  {
    decimalPlaces,
    decimalSeparator,
    leftDigits,
    rightDigits,
  }: {
    decimalPlaces: number;
    decimalSeparator: string;
    leftDigits: number;
    rightDigits: number;
  },
) {
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  const fixed = absolute.toFixed(decimalPlaces);
  const [integerPart = "0", decimalPart = ""] = fixed.split(".");
  const integer = Number.parseInt(integerPart, 10);
  const left = Math.floor(integer / 1000);
  const right = integer % 1000;
  const decimal = decimalPlaces > 0 ? `${decimalSeparator}${decimalPart}` : "";

  return `${sign}${String(left).padStart(leftDigits, "0")}+${String(right).padStart(rightDigits, "0")}${decimal}`;
}

function cellToImportValue(value: unknown, cellReference?: string): unknown {
  if (value === null || value === undefined) {
    return "";
  }

  if (value instanceof Date || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "object") {
    const record = value as { result?: unknown; text?: string; richText?: Array<{ text?: string }> };

    if (record.result !== undefined) {
      return cellToImportValue(record.result, cellReference);
    }

    if (record.text !== undefined) {
      return record.text;
    }

    if (Array.isArray(record.richText)) {
      return record.richText.map((item) => item.text ?? "").join("");
    }

    throw new EntityImportUserError(unsupportedCellValueMessage(cellReference));
  }

  return String(value);
}

function unsupportedCellValueMessage(cellReference?: string) {
  const reference = cellReference ? ` ${cellReference}` : "";

  return `La celda${reference} contiene una fórmula o valor no compatible. Convierte la celda a valor antes de importar.`;
}

function isBlankCellValue(value: unknown) {
  return value === undefined || value === null || String(value).trim() === "";
}

function excelValueToFormValues(field: ImportField, value: unknown) {
  if (isBlankCellValue(value)) {
    return [];
  }

  if (typeof value === "string") {
    try { assertPortableExcelText(value, field.name); }
    catch (error) { throw new FieldValidationError({ [field.id]: [(error as Error).message] }); }
  }
  const codec = EXCEL_FIELD_BEHAVIOR[field.type].codec;
  switch (codec) {
    case "BOOLEAN":
      return [parseBooleanCell(value, field) ? "on" : "false"];
    case "DATE":
      return [parseDateCell(value, field, false)];
    case "DATETIME":
      return [parseDateCell(value, field, true)];
    case "TIME": {
      if (value instanceof Date) return [value.toISOString().slice(11, 16)];
      if (typeof value === "number" && value >= 0 && value < 1) {
        const minutes = Math.round(value * 1440);
        if (minutes < 1440) return [`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`];
      }
      return [String(value).trim()];
    }
    case "SELECT":
      return [optionLabelToValue(field, String(value).trim())];
    case "MULTISELECT":
      return Array.from(
        new Set(
          parseLabelList(value, /;/).map((label) => optionLabelToValue(field, label)),
        ),
      );
    case "RELATION":
      return relationDisplayNamesFromCell(value);
    case "TEXT":
    case "INTEGER":
    case "DECIMAL":
      return [String(value).trim()];
    case "JSON_REFERENCE":
      throw new EntityImportUserError(`La columna ${field.name} es de solo lectura.`);
    default:
      return unsupportedExcelCodec(codec);
  }
}

function parseBooleanCell(value: unknown, field: ImportField) {
  const normalized = String(value).trim().toLowerCase();

  if (["verdadero", "true", "sí", "si", "1"].includes(normalized)) {
    return true;
  }

  if (["falso", "false", "no", "0"].includes(normalized)) {
    return false;
  }

  throw new FieldValidationError({ [field.id]: ["Debe ser Verdadero o Falso."] });
}

function parseDateCell(value: unknown, field: ImportField, includeTime: boolean) {
  if (value instanceof Date) {
    return includeTime ? value.toISOString() : dateOnlyInputValue(value);
  }

  const text = String(value).trim();
  const pattern = includeTime
    ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?(Z|[+-]\d{2}:\d{2})?$/
    : /^\d{4}-\d{2}-\d{2}$/;

  const isValid = includeTime
    ? pattern.test(text) && !Number.isNaN(new Date(text).getTime())
    : Boolean(dateOnlyToUtcDate(text));

  if (!isValid) {
    throw new FieldValidationError({
      [field.id]: [
        includeTime
          ? "Debe ser una fecha y hora ISO válida."
          : "Debe ser una fecha válida en formato YYYY-MM-DD.",
      ],
    });
  }

  return text;
}

function optionLabelToValue(field: ImportField, label: string) {
  const matches = field.options.filter((item) => item.isActive && item.label === label);
  if (matches.length > 1) throw new FieldValidationError({ [field.id]: [`La etiqueta “${label}” es ambigua para el campo ${field.name}.`] });
  const option = matches[0];
  if (!option) {
    throw new FieldValidationError({
      [field.id]: [`La opción “${label}” no existe para el campo ${field.name}.`],
    });
  }

  return option.value;
}

function exportEntityValue(field: ImportField, value: ExistingRecord["values"][number]) {
  const codec = EXCEL_FIELD_BEHAVIOR[field.type].codec;
  switch (codec) {
    case "TEXT":
    case "TIME":
      return value.textValue ?? "";
    case "INTEGER":
      return value.integerValue ?? "";
    case "DECIMAL":
      return value.decimalValue?.toString() ?? "";
    case "BOOLEAN":
      return value.booleanValue === null ? "" : value.booleanValue ? "Verdadero" : "Falso";
    case "DATE":
      return value.dateValue ? dateOnlyInputValue(value.dateValue) : "";
    case "DATETIME":
      return value.dateValue?.toISOString() ?? "";
    case "SELECT":
      return field.options.find(option => option.value === value.textValue)?.label ?? value.textValue ?? "";
    case "MULTISELECT": {
      if (!Array.isArray(value.jsonValue)) return "";
      const labels = value.jsonValue.map(item => field.options.find(option => option.value === String(item))?.label ?? String(item));
      return labels.some(label => label.includes(";") || label.startsWith("[") || label !== label.trim()) ? JSON.stringify(labels) : labels.join("; ");
    }
    case "JSON_REFERENCE":
      return JSON.stringify(value.jsonValue ?? value.textValue ?? null);
    case "RELATION":
      throw new Error("Las relaciones Excel deben exportarse desde EntityRelation.");
    default:
      return unsupportedExcelCodec(codec);
  }
}

async function getExistingImportRecords(
  entityTypeId: string,
  rows: ParsedImportRow[],
  client: Prisma.TransactionClient = prisma,
): Promise<ExistingRecord[]> {
  const recordIds = Array.from(
    new Set(rows.map((row) => row.recordId).filter((recordId): recordId is string => Boolean(recordId))),
  );

  if (recordIds.length === 0) {
    return [];
  }

  return client.entityRecord.findMany({
    where: {
      id: { in: recordIds },
      entityTypeId,
    },
    select: {
      id: true,
      updatedAt: true,
      outgoingRelations: { select: { sourceFieldId: true, targetRecordId: true, targetRecord: { select: { displayName: true } } } },
      displayName: true,
      values: {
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
    },
  });
}

async function updateRecordDisplayNames(
  tx: Prisma.TransactionClient,
  records: Array<{ id: string; displayName: string }>,
) {
  const cases = records.map(
    (record) => Prisma.sql`WHEN "id" = ${record.id} THEN ${record.displayName}`,
  );

  await tx.$executeRaw(
    Prisma.sql`
      UPDATE "EntityRecord"
      SET "displayName" = CASE ${Prisma.join(cases, " ")} ELSE "displayName" END
      WHERE "id" IN (${Prisma.join(records.map((record) => record.id))})
    `,
  );
}

export async function getExistingUniqueValues(entityTypeId: string, field: ImportField) {
  const values = await getExistingUniqueValuesByRecord(entityTypeId, field);

  return new Set(values.keys());
}

export async function getExistingUniqueValuesByRecord(entityTypeId: string, field: ImportField, client: Prisma.TransactionClient = prisma) {
  const values = await client.entityValue.findMany({
    where: {
      entityFieldId: field.id,
      entityRecord: {
        entityTypeId,
      },
    },
    select: {
      entityRecordId: true,
      textValue: true,
      integerValue: true,
      decimalValue: true,
      booleanValue: true,
      dateValue: true,
      jsonValue: true,
    },
  });

  return new Map(
    values
      .map((value) => [uniqueValueSignature(value), value.entityRecordId] as const)
      .filter(([signature]) => Boolean(signature)),
  );
}

function uniqueValueSignature(value: SerializedFieldValue | {
  textValue: string | null;
  integerValue: number | null;
  decimalValue: Prisma.Decimal | null;
  booleanValue: boolean | null;
  dateValue: Date | null;
  jsonValue: Prisma.JsonValue | null;
}) {
  if (value.textValue !== undefined && value.textValue !== null) return `text:${value.textValue}`;
  if (value.integerValue !== undefined && value.integerValue !== null) return `int:${value.integerValue}`;
  if (value.decimalValue !== undefined && value.decimalValue !== null) return `dec:${value.decimalValue.toString()}`;
  if (value.booleanValue !== undefined && value.booleanValue !== null) return `bool:${value.booleanValue}`;
  if (value.dateValue !== undefined && value.dateValue !== null) return `date:${value.dateValue.toISOString()}`;
  if (value.jsonValue !== undefined && value.jsonValue !== null && value.jsonValue !== Prisma.JsonNull) return `json:${JSON.stringify(value.jsonValue)}`;

  return "";
}

function toExcelSheetName(name: string) {
  const clean = name.replace(/[\\/*?:[\]]/g, " ").trim().replace(/^'+|'+$/g, "") || "Plantilla";

  return (clean.toLowerCase() === ROUND_TRIP_SHEET.toLowerCase() ? "Datos" : clean).slice(0, 31);
}
