import { isOperationalFact, operationPolicyKey, operationPoliciesEqual, type OperationIntegrity, type IndependentOperation, type OperationReceipt } from "./operation-integrity";
import { operationalDayContract, verifyOperationalDay } from "./operational-day-server";
import { OperationalCalendarError, type OperationalCalendar, type OperationalDayCommand } from "./operational-calendar";
import { assertCaptureCommand, captureTimeContract, captureTimeRead, protectCaptureValues, validCaptureInstant, type CaptureTimeConfig, type CaptureTimeCommand, type CaptureTimeRead } from "./capture-time";
import {allowsAttendanceRepetition, type AttendanceRepetitionPolicy} from "./attendance-repetition";
import { releaseRejectedWorkflowClaim, authorizeWorkflowWrite, workflowWriteMetadata, parseWorkflowWriteCommand, WorkflowWritePolicyError, assertGenericEntityWritesAllowed, type WorkflowWriteCommand } from "./workflow-write-policy";
import { withStateUpdateWriteIdentity } from "./state-update-write-identity";
import {withSubjectPresentation} from "./subject-presentation-core";
import { workflowSearchMetadata, usesWorkflowSearchComparison, workflowSearchPredicate, workflowSubjectsSql } from "./workflow-search-comparison";
import { SearchComparisonError } from "./search-comparison";
import { requestedCodeSearchField, codeSearchRecordWhere, literalCodeSearchText, WorkflowCodeSearchError } from "./workflow-code-search";
import { applySchedule, parseScheduleReference, resolveSchedule, scheduleConsumer, ScheduleError, type ScheduleConsumer, type ScheduleApplication, type ScheduleReference } from "./state-update-schedules";
import { serializeApiEntityField } from "./api-entity-serializer";
import { claimReport, identityContextKey, canonicalReportKey, type CompositeIdentity, type CompositeDefinition } from "./state-update-identity";
import { Prisma, type EntityFieldType } from "@prisma/client";

import {
  buildRelationChanges,
  buildValueChanges,
  createAuditEvent,
} from "@/lib/audit";
import { userCanAccessAppView } from "@/lib/app-view-access";
import {
  parseAppViewConfig,
  type AppViewConfig,
  type AttendanceWorkflowConfig,
  type StateUpdateWorkflowConfig,
} from "@/lib/app-views";
import { stableRecordRequestHash } from "@/lib/api-record-writes";
import { badRequest, conflict, forbidden, internalError, notFound } from "@/lib/api-response";
import { dateOnlyInputValue, dateOnlyToUtcDate } from "@/lib/date-only";
import { buildEntityRecordDisplayName } from "@/lib/entity-record-display";
import {
  FieldValidationError,
  parseFieldConfig,
  fieldInputName,
  getRelationConfig,
  isEmptySerializedValue,
  type SerializedFieldValue,
} from "@/lib/field-validation";
import {
  buildEntityRecordSearchWhere,
  syncEntityRelations,
  validateEntityValues,
  validateRelationValues,
} from "@/lib/entity-records";
import { prisma } from "@/lib/prisma";
import { isStateUpdateCompatibleWorkflow } from "@/lib/workflow-catalog";

export type StateUpdateField = {
  config: Prisma.JsonValue | null;
  createdAt: Date;
  description: string | null;
  entityTypeId: string;
  id: string;
  isActive: boolean;
  isUnique: boolean;
  key: string;
  multiple: boolean;
  name: string;
  options: Array<{ id: string; isActive: boolean; label: string; sortOrder: number; value: string }>;
  required: boolean;
  searchable: boolean;
  sortOrder: number;
  type: EntityFieldType;
  updatedAt: Date;
};

type StateOption = {
  fieldId: string;
  id: string;
  label: string;
  value: string;
};

type RequestedState = {
  field: StateUpdateField;
  normalizedValue: unknown;
  option?: StateOption;
  value: unknown;
};

type StateUpdateIdempotencyKey = {
  operation: string;
  requestHash: string;
};

export type StateUpdateContext = {
  independentIntent?: {version:1; operatorUserId:string; clientRequestId:string; policyKey:string; original:Record<string,unknown>; receivedAt:string};
  independentException?: {intentRequestId:string; existingRecordId:string; resolvedBy:string; resolvedAt:string};
  transaction?: Prisma.TransactionClient;
  schedulePolicy?: ScheduleConsumer;
  scheduleApplication?: ScheduleApplication;
  scheduleApplicationConflict?: boolean;
  composite?: { definition: CompositeDefinition; identity?: CompositeIdentity; recordIds: string[] };
  appView: { id: string; name: string; slug: string };
  config: StateUpdateWorkflowConfig;
  sourceEntityType: { fields: StateUpdateField[]; id: string; name: string; slug: string };
  targetEntityType: { fields: StateUpdateField[]; id: string; name: string; slug: string };
  stateOptionsByFieldId: Map<string, StateOption[]>;
  stateOptionsById: Map<string, StateOption>;
  stateOptionsByValueByFieldId: Map<string, Map<string, StateOption>>;
};

export type StateUpdateInput = {
  independentOperation?: IndependentOperation;
  captureTime?: CaptureTimeCommand;
  operationalDay?: OperationalDayCommand;
  repetitionPolicy?: AttendanceRepetitionPolicy;
  eventOccurredAt?: string;
  repetitionAcknowledged?: boolean;
  targetRecordId?: string;
  writeCommand?: WorkflowWriteCommand;
  schedule?: ScheduleReference;
  identity?: CompositeIdentity;
  clientRequestId?: string;
  date?: Date;
  dateValue?: string;
  expectedUpdatedAt?: string;
  extraValues: Record<string, unknown>;
  overwrite: boolean;
  states: Record<string, unknown>;
  subjectRecordId: string;
};

export type StateUpdateResult = (
  | { recordId: string; result: "CREATED" | "UNCHANGED" | "UPDATED"; subjectRecordId: string; updatedAt: string }
  | {
      differences: Array<{
        fieldId: string;
        kind: "extra" | "state";
        currentValue: unknown;
        requestedValue: unknown;
        existingOptionId?: string | null;
        existingLabel?: string | null;
        requestedOptionId?: string;
        requestedLabel?: string;
      }>;
      conflictReason?: "CURRENT_VALUE_DIFFERS" | "EXPECTED_UPDATED_AT_MISMATCH" | "INDEPENDENT_OPERATION";
      existing: { eventOccurredAt?:string; recordId: string; updatedAt: string; stateValues?: Array<{fieldId:string;value?:unknown;optionId:string|null;label:string|null}>; extraValues?: Record<string,unknown>; extraValuesFormat?: "field-value" };
      requested: { states: Record<string, unknown> };
      result: "CONFLICT";
      subjectRecordId: string;
    }
  | { code: string; message: string; result: "ERROR"; subjectRecordId: string }) & { operationReceipt?:OperationReceipt; captureTime?: CaptureTimeRead; scheduleApplication?: ScheduleApplication; writeCommand?: WorkflowWriteCommand };

export type StateUpdateWorkflowTiming = {
  mark(phase: string): void;
};

const subjectSearchLimit = 20;
const latestStateUpdatePageSize = 20;
const latestStateUpdateMaxPageSize = 100;

export function attendanceStateUpdateConfig(config: {
  operationIntegrity?:OperationIntegrity;
  captureTime?: CaptureTimeConfig;
  operationalCalendar?: OperationalCalendar;
  repetitionPolicy?: AttendanceRepetitionPolicy;
  codeSearch?: { fieldId: string };
  sourceEntityTypeId: string;
  targetEntityTypeId: string;
  personFieldId: string;
  dateFieldId: string;
  statusFieldId: string;
  defaultCheckInOptionId: string;
  contextFieldIds?: string[];
  observationFieldId?: string;
}): StateUpdateWorkflowConfig {
  const extraFieldIds = [
    ...(config.contextFieldIds ?? []),
    ...(config.observationFieldId ? [config.observationFieldId] : []),
  ];

  return {
    type: "WORKFLOW",
    workflowKey: "state-update",
    attendanceRepetitionPolicy: config.repetitionPolicy ?? "ONE_PER_DAY",
    ...(config.operationIntegrity?{operationIntegrity:config.operationIntegrity}:{}),
    ...(config.captureTime ? { captureTime: config.captureTime } : {}),
    ...(config.operationalCalendar ? { operationalCalendar: config.operationalCalendar } : {}),
    ...(config.codeSearch ? { codeSearch: config.codeSearch } : {}),
    sourceEntityTypeId: config.sourceEntityTypeId,
    targetEntityTypeId: config.targetEntityTypeId,
    subjectFieldId: config.personFieldId,
    stateFields: [{
      fieldId: config.statusFieldId,
      required: true,
      defaultOptionId: config.defaultCheckInOptionId,
    }],
    extraFieldIds: Array.from(new Set(extraFieldIds)),
    dateFieldId: config.dateFieldId,
    uniqueness: { mode: "subject-date" },
    historyMode: allowsAttendanceRepetition(config.repetitionPolicy) ? "append" : "update-current",
  };
}

function stateUpdateTransaction<T>(context: StateUpdateContext, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return context.transaction ? work(context.transaction) : prisma.$transaction(work);
}
function compositeLatestWhere(context: StateUpdateContext, search?: string, searchFieldId?: string): Prisma.EntityRecordWhereInput {
  return { entityTypeId: context.targetEntityType.id, id: { in: context.composite?.recordIds ?? [] }, ...(search ? { outgoingRelations: { some: { sourceFieldId: context.config.subjectFieldId, targetRecord: searchFieldId ? { entityTypeId: context.sourceEntityType.id, ...codeSearchRecordWhere(searchFieldId, search) } : { displayName: { contains: search, mode: "insensitive" } } } } } : {}) };
}
function compositeMetadata(context: StateUpdateContext) {
  return { identityDefinition: { definitionId: context.composite!.definition.id, version: 1 }, identityContext: context.composite!.identity ?? null, contextRequired: !context.composite!.identity,
    identityFields: context.composite!.definition.fieldIds.map(id => { const field = requireField(context, id); return { fieldId: id, label: field.name, type: "SELECT", required: true, options: field.options.map(o => ({ optionId: o.id, value: o.value, label: o.label, active: o.isActive })) }; }) };
}
async function prepareCompositeRead(context: StateUpdateContext, raw: unknown, date?: string, subjectRecordIds?: string[]) {
  const d = await prisma.stateUpdateIdentityDefinition.findUnique({ where: { targetEntityTypeId: context.targetEntityType.id } });
  if (!d || d.version !== 1 || context.config.historyMode !== "update-current" || context.config.uniqueness.identityVersion !== 1 || d.id !== context.config.uniqueness.definitionId || d.subjectFieldId !== context.config.subjectFieldId || d.dateFieldId !== context.config.dateFieldId || JSON.stringify(d.fieldIds) !== JSON.stringify([...(context.config.uniqueness.fieldIds ?? [])].sort())) return writeError("INVALID_COMPOSITE_DEFINITION", "La definición de identidad no es compatible.");
  const definition = { ...d, fieldIds: d.fieldIds as string[] };
  context.composite = { definition, recordIds: [] };
  if (raw == null) return { ok: true as const };
  try {
    const identity = raw as CompositeIdentity;
    if (!isRecord(identity) || !isRecord(identity.values)) throw new Error("invalid");
    canonicalReportKey(definition, "validation-subject", date ?? "", identity);
    for (const [id, option] of Object.entries(identity.values)) if (!requireField(context, id).options.some(o => o.id === option)) throw new Error("invalid option");
    context.composite.identity = identity;
    const slots = await prisma.stateUpdateIdentitySlot.findMany({ where: { ...(subjectRecordIds ? { subjectRecordId: { in: subjectRecordIds } } : {}), definitionId: d.id, date: new Date(date+"T00:00:00.000Z"), contextKey: identityContextKey(identity.values), recordId: { not: null } }, select: { recordId: true } });
    context.composite.recordIds = slots.flatMap(s => s.recordId ? [s.recordId] : []);
    // Exception facts have their own records; they never replace the regular identity slot.
    if(isOperationalFact(context.config)){
      const exceptions=await prisma.auditEvent.findMany({where:{contractId:definition.contractId,entityTypeId:context.targetEntityType.id,action:"RECORD_CREATED",AND:[
        {metadata:{path:["independentOperation","classification"],equals:"EXCEPTION"}},
        {metadata:{path:["independentOperation","appViewId"],equals:context.appView.id}},
        {metadata:{path:["independentOperation","date"],equals:date}},
        {metadata:{path:["independentOperation","identity"],equals:JSON.parse(JSON.stringify(identity))}},
      ]},select:{entityRecordId:true}});
      context.composite.recordIds.push(...exceptions.flatMap(row=>row.entityRecordId?[row.entityRecordId]:[]));
    }
    return { ok: true as const };
  } catch { return writeError("INVALID_COMPOSITE_IDENTITY", "La fecha o los campos de identidad están incompletos o son inválidos."); }
}
async function saveCompositeWorkflow({ appId, appViewId, contractId, userId, context, input, timing }: { appId: string; appViewId: string; contractId: string; userId: string; context: StateUpdateContext; input: StateUpdateInput; timing?: StateUpdateWorkflowTiming }) {
  if (!input.clientRequestId || !input.identity) return writeError("COMPOSITE_IDENTITY_REQUIRED", "Identidad e idempotencia obligatorias.");
  const valid = await prepareCompositeRead(context, input.identity, input.dateValue);
  if (!valid.ok) return valid;
  const operation = stateUpdateIdempotencyOperation({ appViewId, contractId });
  const requestHash = canonicalStateUpdateRequestHash({ appViewId, body: input, contractId, userId });
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${appId + ":" + operation + ":" + input.clientRequestId}, 0))::text`;
    await assertGenericEntityWritesAllowed(tx,[context.targetEntityType.id]);
    await tx.$queryRaw`SELECT id FROM "EntityType" WHERE id=${context.targetEntityType.id} FOR KEY SHARE`;
    const freshType = await tx.entityType.findUniqueOrThrow({where:{id:context.targetEntityType.id},select:{scheduleConfig:true}});
    const policy = scheduleConsumer(freshType.scheduleConfig);
    const slot = await claimReport(tx, context.composite!.definition, input.subjectRecordId, input.dateValue!, input.identity!);
    if (!slot.recordId && Object.entries(input.identity!.values).some(([id, option]) => !requireField(context,id).options.some(o => o.id === option && o.isActive))) return writeError("INACTIVE_COMPOSITE_OPTION", "No se puede crear con opciones de identidad desactivadas.");
    const where = { externalAppId_operation_clientRequestId: { externalAppId: appId, operation, clientRequestId: input.clientRequestId! } };
    const replay = await tx.apiIdempotencyKey.findUnique({ where });
    if (replay) {
      if (replay.requestHash !== requestHash) return { ok: false as const, response: conflict("clientRequestId ya fue usado con otro payload.", "IDEMPOTENCY_KEY_REUSED") };
      if (!replay.completedAt || !isStateUpdateReplayData(replay.responseBody)) return writeError("IDEMPOTENCY_INCOMPLETE", "Resultado anterior no verificable.");
      const review=unverifiedIndependentReplay(isOperationalFact(context.config),input.clientRequestId!,replay.responseBody);if(review)return {ok:false as const,response:review};
      return { ok: true as const, data: replay.responseBody as unknown as ReturnType<typeof stateUpdateResponseData> };
    }
    let scheduleApplication: ScheduleApplication | undefined;
    let scheduleApplicationConflict = false;
    if (policy) {
      const existingSchedule = slot.recordId ? await tx.entityRecord.findUniqueOrThrow({where:{id:slot.recordId},select:{scheduleApplication:true}}) : undefined;
      try { scheduleApplication = await applySchedule(tx,contractId,policy,input.schedule,input.dateValue!,input.identity!.values[policy.sourceFieldId],existingSchedule); }
      catch(error) {
        if (!(error instanceof ScheduleError) || error.code!=="SCHEDULE_APPLICATION_CHANGED" || !existingSchedule) throw error;
        scheduleApplication=(existingSchedule.scheduleApplication??{kind:"legacy"}) as ScheduleApplication;
        scheduleApplicationConflict=true;
      }
      await tx.$queryRaw`SELECT set_config('opco.schedule_binding',${policy.bindingId},true)`;
    } else if (input.schedule) throw new ScheduleError("SCHEDULE_NOT_SUPPORTED","Este destino no tiene horarios activados.");
    await tx.apiIdempotencyKey.create({ data: { clientRequestId: input.clientRequestId!, externalAppId: appId, operation, requestHash, contractId, entityTypeId: context.targetEntityType.id } });
    const scoped = { ...context, schedulePolicy: policy, scheduleApplication, scheduleApplicationConflict, transaction: tx, composite: { ...context.composite!, recordIds: slot.recordId ? [slot.recordId] : [] } };
    const result = await saveStateUpdateEntry({ appId, context: scoped, contractId, idempotencyKey: { operation, requestHash }, input, timing, userId });
    if ("recordId" in result.result) await tx.stateUpdateIdentitySlot.update({ where: { id: slot.id }, data: { recordId: result.result.recordId } });
    return { ok: true as const, data: stateUpdateResponseData(context, result.result) };
  }, { timeout: 15000 });
}

export async function getStateUpdateWorkflow({
  appViewId,
  contractId,
  date,
  page,
  pageSize,
  search,
  searchFieldId,
  searchComparisonVersion,
  subjectRecordId,
  identity,
  userId,
}: {
  appViewId: string;
  contractId: string;
  date?: string | null;
  page?: string | null;
  pageSize?: string | null;
  search?: string | null;
  searchFieldId?: string | null;
  searchComparisonVersion?: string | null;
  subjectRecordId?: string | null;
  identity?: unknown;
  userId: string;
}) {
  const context = await getStateUpdateWorkflowContext({ appViewId, contractId, userId });

  if (!context.ok) {
    return context;
  }

  let codeSearch;
  try { codeSearch = requestedCodeSearchField(context.context.sourceEntityType.fields, context.context.config.codeSearch, searchFieldId); }
  catch (error) { if (error instanceof WorkflowCodeSearchError) return { ok: false as const, response: badRequest(error.message, "INVALID_CODE_SEARCH_FIELD") }; throw error; }
  if (searchFieldId && (!search?.trim() || subjectRecordId)) return { ok: false as const, response: badRequest("La búsqueda por campo requiere texto y no admite subjectRecordId.", "INVALID_CODE_SEARCH_QUERY") };

  let searchComparison;
  try {
    if(searchComparisonVersion!==undefined&&searchComparisonVersion!==null&&searchComparisonVersion!=="1")throw new SearchComparisonError("La versión de comparación solicitada no es compatible.");
    searchComparison=workflowSearchMetadata(context.context.sourceEntityType.fields,context.context.sourceEntityType.id,"state-update",search,codeSearch.fieldId,subjectRecordId);
  } catch(error) { if(error instanceof SearchComparisonError)return {ok:false as const,response:badRequest(error.message,error.code)};throw error; }

  const parsedDate = parseOptionalDate(date, context.context.config);

  if (!parsedDate.ok) {
    return parsedDate;
  }
  const pagination = parseLatestPagination({ page, pageSize });

  if (!pagination.ok) {
    return pagination;
  }

  if (context.context.config.uniqueness.mode === "subject-date-fields") {
    const prepared = await prepareCompositeRead(context.context, identity, date ?? undefined);
    if (!prepared.ok) return prepared;
  }
  const schedulePolicy = context.context.schedulePolicy;
  const scheduleResolution = schedulePolicy ? await resolveSchedule(prisma,contractId,schedulePolicy,parsedDate.value ?? undefined,context.context.composite?.identity?.values[schedulePolicy.sourceFieldId]) : undefined;
  const contextRequired = context.context.config.uniqueness.mode === "subject-date-fields" && !context.context.composite?.identity;
  const subjects = contextRequired ? [] : await findSubjects({
    context: context.context,
    search,
    searchFieldId: codeSearch.fieldId,
    subjectRecordId,
  });
  const current = subjects.length === 0 || context.context.config.uniqueness.mode === "none"
    ? []
    : await findExistingStateUpdates({
        context: context.context,
        date: parsedDate.date,
        subjectRecordIds: subjects.map((subject) => subject.id),
        selection: "workflow-current",
      });
  const currentBySubjectId = new Map(current.map((item) => [item.subjectRecordId, item]));

  return {
    ok: true as const,
    data: await withSubjectPresentation({
      appView: context.context.appView,
      ...captureTimeContract(context.context.config), ...operationalDayContract(context.context.config),
      ...(await workflowWriteMetadata(context.context.targetEntityType.id, context.context.appView.id)),
      searchComparison,
      ...(codeSearch.metadata ? { codeSearchField: codeSearch.metadata } : {}),
      ...(codeSearch.fieldId ? { searchFieldId: codeSearch.fieldId } : {}),
      ...(context.context.config.uniqueness.mode !== "none" ? { currentBatchCapabilities: currentBatchCapabilities(context.context) } : {}),
      workflow: workflowMetadata(context.context),
      date: parsedDate.value,
      dateField: context.context.config.dateFieldId
        ? serializeField(requireField(context.context, context.context.config.dateFieldId))
        : null,
      stateFields: serializeStateFields(context.context),
      ...(schedulePolicy ? {schedulePolicy, scheduleResolution} : {}),
      ...(context.context.composite ? compositeMetadata(context.context) : {}),
      extraFields: serializeExtraFields(context.context.targetEntityType.fields.filter((field) =>
        context.context.config.extraFieldIds.includes(field.id),
      )),
      subjectEntityType: {
        id: context.context.sourceEntityType.id,
        name: context.context.sourceEntityType.name,
      },
      targetEntityType: {
        id: context.context.targetEntityType.id,
        name: context.context.targetEntityType.name,
      },
      subjects: subjects.map((subject) => ({
        subject,
        ...(context.context.composite ? { current: undefined, reports: [{ identity: context.context.composite.identity, current: serializeExisting(currentBySubjectId.get(subject.id), context.context) }] } : { reports: undefined, current: serializeExisting(currentBySubjectId.get(subject.id), context.context) }),
      })),
      latest: await getLatestStateUpdates({
        context: context.context,
        page: pagination.page,
        pageSize: pagination.pageSize,
        search,
        searchFieldId: codeSearch.fieldId,
      }),
      summary: await getStateUpdateSummary({
        context: context.context,
        date: parsedDate.date,
      }),
    }, context.context, contractId),
  };
}

export const STATE_UPDATE_CURRENT_BATCH_MAX = 100;
function currentBatchCapabilities(context: StateUpdateContext) {
  return { version: 1 as const, maxSubjects: STATE_UPDATE_CURRENT_BATCH_MAX,
    configurationFingerprint: stableRecordRequestHash({ config: context.config,
      source: context.sourceEntityType.id, target: context.targetEntityType.id,
      fields: [...context.sourceEntityType.fields, ...context.targetEntityType.fields].map(field => ({
        id: field.id, type: field.type, config: field.config, multiple: field.multiple, required: field.required,
        active: field.isActive, options: field.options,
      })),
    }) };
}

/** Read-only, bounded set lookup. No latest/history/summary query and no null for an unavailable subject. */
export async function getStateUpdateCurrentBatch(input: {
  appViewId: string; contractId: string; userId: string; date?: string | null; identity?: unknown;
  subjectRecordIds: string[]; version: string | null; configurationFingerprint: string | null;
}) {
  if (input.version !== "1" || input.subjectRecordIds.length === 0 || input.subjectRecordIds.length > STATE_UPDATE_CURRENT_BATCH_MAX ||
    input.subjectRecordIds.some(id => !id || id !== id.trim() || id.length > 200) || new Set(input.subjectRecordIds).size !== input.subjectRecordIds.length) {
    return { ok: false as const, response: badRequest("El lote current debe contener de 1 a 100 IDs distintos y versión 1.", "INVALID_CURRENT_BATCH") };
  }
  const loaded = await getStateUpdateWorkflowContext(input);
  if (!loaded.ok) return loaded;
  const context = loaded.context;
  if (context.config.uniqueness.mode === "none") return { ok: false as const, response: badRequest("Este workflow no define current por sujeto.", "CURRENT_BATCH_UNSUPPORTED") };
  const capabilities = currentBatchCapabilities(context);
  if (input.configurationFingerprint !== capabilities.configurationFingerprint) return { ok: false as const,
    response: conflict("La configuración cambió. Actualiza la experiencia antes de preparar.", "CURRENT_BATCH_CONFIGURATION_CHANGED") };
  const date = parseOptionalDate(input.date, context.config);
  if (!date.ok) return date;
  if (context.config.uniqueness.mode === "subject-date-fields") {
    const prepared = await prepareCompositeRead(context, input.identity, input.date ?? undefined, input.subjectRecordIds);
    if (!prepared.ok) return prepared;
    if (!context.composite?.identity) return { ok: false as const, response: badRequest("El contexto completo es obligatorio.", "CURRENT_BATCH_CONTEXT_REQUIRED") };
  }
  const subjects = await prisma.entityRecord.findMany({
    where: { entityTypeId: context.sourceEntityType.id, id: { in: input.subjectRecordIds } },
    select: { id: true, displayName: true },
  });
  const current = await findExistingStateUpdates({ context, date: date.date,
    subjectRecordIds: subjects.map(subject => subject.id), selection: "workflow-current" });
  const bySubject = new Map(current.map(item => [item.subjectRecordId, item]));
  const available = new Map(subjects.map(subject => [subject.id, subject]));
  const results: Array<{ subjectRecordId: string; status: "resolved" | "error"; code?: string }> = [];
  const items: Array<{ subject: { id: string; displayName: string }; current: ReturnType<typeof serializeExisting> }> = [];
  for (const id of input.subjectRecordIds) {
    const subject = available.get(id);
    if (!subject) { results.push({subjectRecordId:id,status:"error",code:"SUBJECT_UNAVAILABLE"}); continue; }
    try {
      const current = serializeExisting(bySubject.get(id), context);
      items.push({ subject, current });
      results.push({ subjectRecordId:id, status:"resolved" });
    } catch {
      results.push({ subjectRecordId:id, status:"error", code:"CURRENT_UNAVAILABLE" });
    }
  }
  const policy = context.schedulePolicy;
  const scheduleResolution = policy ? await resolveSchedule(prisma,input.contractId,policy,date.value ?? undefined,context.composite?.identity?.values[policy.sourceFieldId]) : undefined;
  return { ok: true as const, data: await withSubjectPresentation({
    appView: context.appView, ...captureTimeContract(context.config), ...operationalDayContract(context.config), contractId: input.contractId, currentBatchCapabilities: capabilities,
    ...(await workflowWriteMetadata(context.targetEntityType.id, context.appView.id)),
    currentBatch: { version: 1, requestedSubjectIds: input.subjectRecordIds, results },
    workflow: workflowMetadata(context), date: date.value,
    dateField: context.config.dateFieldId ? serializeField(requireField(context,context.config.dateFieldId)) : null,
    stateFields: serializeStateFields(context), extraFields: serializeExtraFields(context.targetEntityType.fields.filter(field => context.config.extraFieldIds.includes(field.id))),
    subjectEntityType: {id:context.sourceEntityType.id,name:context.sourceEntityType.name},
    targetEntityType: {id:context.targetEntityType.id,name:context.targetEntityType.name},
    ...(context.composite ? compositeMetadata(context) : {}), ...(policy ? {schedulePolicy:policy,scheduleResolution} : {}), subjects: items,
  }, context, input.contractId) };
}

export async function saveStateUpdateWorkflow({
  appId,
  appViewId,
  body,
  contractId,
  timing,
  userId,
}: {
  appId: string;
  appViewId: string;
  body: unknown;
  contractId: string;
  timing?: StateUpdateWorkflowTiming;
  userId: string;
}) {
  const context = await getStateUpdateWorkflowContext({ appViewId, contractId, userId });
  timing?.mark("workflow_config_load");

  if (!context.ok) {
    return context;
  }

  const parsed = (() => { try { return parseStateUpdateBody(body, context.context.config, context.context.schedulePolicy); } catch (error) { if (error instanceof WorkflowWritePolicyError) return writeError(error.code,error.message); throw error; } })();
  timing?.mark("body_validation");

  if (!parsed.ok) {
    return parsed;
  }

  if (context.context.config.uniqueness.mode === "subject-date-fields") {
    return saveCompositeWorkflow({ appId, appViewId, contractId, userId, context: context.context, input: parsed.body, timing }).catch(error => {
      // Map only known validation failures after the transaction has rolled back.
      // Unexpected failures retain their existing propagation and diagnostics.
      if (error instanceof ScheduleError || error instanceof FieldValidationError || error instanceof StateUpdateInputError || (error instanceof Error && error.name === "UserFacingError")) {
        return mapStateUpdateException(error, { context: context.context, input: parsed.body });
      }
      throw error;
    });
  }

  try {
    return await prisma.$transaction(async transaction => {
      const scoped = { ...context.context, transaction };
      const idempotency = await registerStateUpdateIdempotency({ appId, appViewId, body: parsed.body, contractId,
        targetEntityTypeId: scoped.targetEntityType.id, timing, userId, transaction });
      timing?.mark("idempotency_lookup");
      const result = await saveStateUpdateEntry({ appId, context: scoped, contractId, idempotencyKey: idempotency.key, input: parsed.body, timing, userId });
      timing?.mark("transaction_write");
      return { ok: true as const, data: stateUpdateResponseData(scoped, result.result) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  } catch (error) {
    // A uniqueness violation aborts PostgreSQL's transaction. Read the winner only after rollback.
    if (isIdempotencyConflict(error) && parsed.body.clientRequestId) {
      return resolveStateUpdateIdempotencyReplay({ appId, clientRequestId: parsed.body.clientRequestId,
        operation: stateUpdateIdempotencyOperation({ appViewId, contractId }),
        requestHash: canonicalStateUpdateRequestHash({ appViewId, body: parsed.body, contractId, userId }), timing, independentFact:isOperationalFact(context.context.config) });
    }
    return mapStateUpdateException(error, { context: context.context, input: parsed.body });
  }
}

export async function saveStateUpdateEntry(args: {
  appId: string;
  context: StateUpdateContext;
  contractId: string;
  idempotencyKey: StateUpdateIdempotencyKey | null;
  input: StateUpdateInput;
  timing?: StateUpdateWorkflowTiming;
  userId: string;
}): Promise<{ ok: true; result: StateUpdateResult }> {
  if(isOperationalFact(args.context.config)&&!args.input.clientRequestId)return {ok:true,result:{result:"ERROR",code:"OPERATION_IDENTITY_REQUIRED",message:"Actualiza el cliente para conservar la identidad de tu operación.",subjectRecordId:args.input.subjectRecordId}};
  return withStateUpdateWriteIdentity(args.context, args.input, args.contractId, async context => {
    if(isOperationalFact(context.config)&&args.input.clientRequestId){
      context.independentIntent={version:1,operatorUserId:args.userId,clientRequestId:args.input.clientRequestId,policyKey:args.input.independentOperation?.policyKey??operationPolicyKey(context.config),original:JSON.parse(JSON.stringify(args.input)),receivedAt:new Date().toISOString()};
    }
    const response = await saveStateUpdateEntryInContext({ ...args, context });
    if(context.independentIntent && response.result.result!=="ERROR")response.result.operationReceipt={version:1,clientRequestId:context.independentIntent.clientRequestId,semantics:"FACT",kind:args.input.expectedUpdatedAt?"UPDATE":"CREATE",outcome:response.result.result==="CONFLICT"?"CONFLICT":"ACCEPTED",policyKey:context.independentIntent.policyKey};
    if (context.config.captureTime && response.result.result !== "ERROR" && response.result.result !== "CONFLICT") {
      const values = await (context.transaction ?? prisma).entityValue.findMany({where:{entityRecordId:response.result.recordId,entityFieldId:context.config.captureTime.fieldId},select:{entityFieldId:true,dateValue:true}});Object.assign(response.result,captureTimeRead(context.config,values));
    }
    if (args.input.writeCommand && response.result.result !== "ERROR") response.result.writeCommand = args.input.writeCommand;
    return response;
  });
}

async function saveStateUpdateEntryInContext({
  appId,
  context,
  contractId,
  idempotencyKey,
  input,
  timing,
  userId,
}: {
  appId: string;
  context: StateUpdateContext;
  contractId: string;
  idempotencyKey: StateUpdateIdempotencyKey | null;
  input: StateUpdateInput;
  timing?: StateUpdateWorkflowTiming;
  userId: string;
}): Promise<{ ok: true; result: StateUpdateResult }> {
  try {
    await authorizeWorkflowWrite(context.transaction, context.config, context.appView.id, input);
    if(context.config.attendanceRepetitionPolicy !== undefined || context.config.operationalCalendar || input.operationalDay || isOperationalFact(context.config)){
      // Configuration edits take an UPDATE lock; keep this definition stable until the mutation commits.
      const tx=context.transaction??prisma;
      await tx.$queryRaw`SELECT id FROM "AppView" WHERE id=${context.appView.id} AND "contractId"=${contractId} FOR SHARE`;
      const view=await tx.appView.findFirst({where:{id:context.appView.id,contractId,active:true}});
      if(!view)throw new OperationalCalendarError("OPERATIONAL_DAY_REVIEW_REQUIRED","La experiencia no está disponible. La intención se conserva.");
      const fresh=parseAppViewConfig(view);
      const freshConfig=normalizeStateUpdateCompatibleConfig(fresh);
      if((isOperationalFact(context.config)||input.independentOperation)&&(!freshConfig||!isOperationalFact(freshConfig)||!operationPoliciesEqual(operationPolicyKey(freshConfig),operationPolicyKey(context.config))))throw new WorkflowWritePolicyError("OPERATION_INTEGRITY_CHANGED","La configuración cambió; tu intención se conserva.");
      verifyOperationalDay(fresh.type==="WORKFLOW"&&fresh.workflowKey==="attendance"?fresh:{},input);
    }
    verifyOperationalDay(context.config,input); assertCaptureCommand(context.config,input); }
  catch (error) { if (!(error instanceof WorkflowWritePolicyError) && !(error instanceof OperationalCalendarError)) throw error; await releaseRejectedWorkflowClaim(context.transaction ?? prisma,appId,contractId,input.clientRequestId,idempotencyKey); return { ok: true, result: { result: "ERROR", code: error.code, message: error.message, subjectRecordId: input.subjectRecordId } }; }
  const subject = (await (context.transaction ?? prisma).entityRecord.findMany({
    select: { displayName: true, id: true },
    take: 1,
    where: {
      entityTypeId: context.sourceEntityType.id,
      id: input.subjectRecordId,
    },
  }))[0];
  timing?.mark("subject_lookup");

  if (!subject) {
    const result: StateUpdateResult = {
      code: "INVALID_SUBJECT",
      message: "El sujeto no pertenece a la entidad fuente configurada.",
      result: "ERROR",
      subjectRecordId: input.subjectRecordId,
    };

    await persistStateUpdateResultIfNeeded({
      appId,
      context,
      idempotencyKey,
      input,
      result,
      timing,
    });

    return { ok: true, result };
  }

  const requested = await resolveRequestedStates({ context, input });

  if (!requested.ok) {
    await persistStateUpdateResultIfNeeded({
      appId,
      context,
      idempotencyKey,
      input,
      result: requested.result,
      timing,
    });

    return { ok: true, result: requested.result };
  }

  const existing = context.config.uniqueness.mode === "none"
    ? null
    : (await findExistingStateUpdates({
        context,
        date: input.date,
        subjectRecordIds: [subject.id],
        ...(input.targetRecordId ? {recordId:input.targetRecordId} : {}),
        countIdentityMatches: context.config.historyMode === "update-current" && context.config.uniqueness.mode === "subject-date",
      }))[0] ?? null;
  timing?.mark("existing_target_lookup");
  if(!existing&&input.independentOperation?.kind==="UPDATE"){
    const result:StateUpdateResult={result:"ERROR",code:"OPERATION_UPDATE_TARGET_UNAVAILABLE",message:"El registro original de tu edición ya no está disponible. Se conserva tu intención; no se creó otra entrega.",subjectRecordId:input.subjectRecordId};
    await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});return {ok:true,result};
  }

  if (input.targetRecordId && !existing) {
    const result: StateUpdateResult = {result:"ERROR",code:"ATTENDANCE_RECORD_UNAVAILABLE",message:"El registro seleccionado no pertenece a esta persona, fecha o destino; no se creó ni modificó otro.",subjectRecordId:input.subjectRecordId};
    await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});
    return {ok:true,result};
  }
  if (!input.targetRecordId && context.config.attendanceRepetitionPolicy === "MULTIPLE_WITH_WARNING" && !input.repetitionAcknowledged && existing) {
    const result: StateUpdateResult = {result:"ERROR",code:"ATTENDANCE_REPEAT_CONFIRMATION_REQUIRED",message:"Ya existen registros para esta persona y fecha. Consulta el conteo y confirma expresamente uno adicional.",subjectRecordId:input.subjectRecordId};
    await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});
    return {ok:true,result};
  }
  if ((existing?.matchingRecordCount ?? 0) > 1) {
    const result: StateUpdateResult = {
      result: "ERROR",
      code: "DUPLICATE_STATE_UPDATE_IDENTITY",
      message: "Hay varios registros para la misma identidad. Conserva tu edición y solicita una revisión; no se modificó ninguno.",
      subjectRecordId: input.subjectRecordId,
    };
    await persistStateUpdateResultIfNeeded({ appId, context, idempotencyKey, input, result, timing });
    return { ok: true, result };
  }

  if(existing&&isOperationalFact(context.config)&&input.independentOperation?.kind==="UPDATE"&&existing.record.updatedAt.toISOString()!==input.expectedUpdatedAt){
    const result=conflictResult({conflictReason:"EXPECTED_UPDATED_AT_MISMATCH",differences:[],existing,input,context});await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});return {ok:true,result};
  }
  if (!existing || (context.config.historyMode === "append" && !input.targetRecordId)) {
    const record = await createStateUpdateRecord({
      appId,
      context,
      contractId,
      idempotencyKey,
      input,
      requestedStates: requested.states,
      subject,
      timing,
      userId,
    });

    const result: StateUpdateResult = {
      ...(context.scheduleApplication ? {scheduleApplication:context.scheduleApplication} : {}),
      recordId: record.id,
      result: "CREATED",
      subjectRecordId: input.subjectRecordId,
      updatedAt: record.updatedAt.toISOString(),
    };

    return { ok: true, result };
  }

  const mutation = await buildStateUpdateMutation({
    context,
    contractId,
    existing,
    input,
    requestedStates: requested.states,
    subjectRecordId: input.subjectRecordId,
  });
  const intentDiff = diffRequestedIntent({
    context,
    existing,
    input,
    mutation,
    requestedStates: requested.states,
  });
  const differences = intentDiff.differences;
  if (existing && isOperationalFact(context.config) && !input.expectedUpdatedAt && !input.targetRecordId && context.config.historyMode!=="append") {
    const result=conflictResult({conflictReason:"INDEPENDENT_OPERATION",differences,existing,input,context});
    await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});
    return {ok:true,result};
  }


  if (input.targetRecordId && existing.record.updatedAt.toISOString() !== input.expectedUpdatedAt) {
    const result = conflictResult({conflictReason:"EXPECTED_UPDATED_AT_MISMATCH",differences,existing,input,context});
    await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});
    return {ok:true,result};
  }

  if (context.scheduleApplicationConflict) {
    const result=conflictResult({conflictReason:"CURRENT_VALUE_DIFFERS",differences,existing,input,context});
    await persistStateUpdateResultIfNeeded({appId,context,idempotencyKey,input,result,timing});
    return {ok:true,result};
  }

  if (differences.length === 0 && !intentDiff.hasAllowedFirstFill) {
    const result: StateUpdateResult = {
      ...(context.scheduleApplication ? {scheduleApplication:context.scheduleApplication} : {}),
      recordId: existing.record.id,
      result: "UNCHANGED",
      subjectRecordId: input.subjectRecordId,
      updatedAt: existing.record.updatedAt.toISOString(),
    };

    await persistStateUpdateResultIfNeeded({
      appId,
      context,
      idempotencyKey,
      input,
      result,
      timing,
    });

    return { ok: true, result };
  }

  if (differences.length > 0) {
    if (!input.overwrite) {
      const result = conflictResult({ conflictReason: "CURRENT_VALUE_DIFFERS", differences, existing, input, context });

      await persistStateUpdateResultIfNeeded({
        appId,
        context,
        idempotencyKey,
        input,
        result,
        timing,
      });

      return { ok: true, result };
    }

    if (!input.expectedUpdatedAt) {
      const result: StateUpdateResult = {
        code: "OVERWRITE_EXPECTATION_REQUIRED",
        message: "overwrite requiere expectedUpdatedAt.",
        result: "ERROR",
        subjectRecordId: input.subjectRecordId,
      };

      await persistStateUpdateResultIfNeeded({
        appId,
        context,
        idempotencyKey,
        input,
        result,
        timing,
      });

      return { ok: true, result };
    }

    if (existing.record.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      const result = conflictResult({ conflictReason: "EXPECTED_UPDATED_AT_MISMATCH", differences, existing, input, context });

      await persistStateUpdateResultIfNeeded({
        appId,
        context,
        idempotencyKey,
        input,
        result,
        timing,
      });

      return { ok: true, result };
    }
  }

  const record = await updateStateUpdateRecord({
    appId,
    context,
    contractId,
    existing,
    idempotencyKey,
    input,
    mutation,
    requestedStates: requested.states,
    timing,
    userId,
  });

  const result: StateUpdateResult = {
    ...(context.scheduleApplication ? {scheduleApplication:context.scheduleApplication} : {}),
    recordId: record.id,
    result: "UPDATED",
    subjectRecordId: input.subjectRecordId,
    updatedAt: record.updatedAt.toISOString(),
  };

  return { ok: true, result };
}

async function getStateUpdateWorkflowContext({
  appViewId,
  contractId,
  userId,
}: {
  appViewId: string;
  contractId: string;
  userId: string;
}) {
  const canAccess = await userCanAccessAppView({ appViewId, contractId, userId });

  if (!canAccess) {
    return {
      ok: false as const,
      response: forbidden("No tienes acceso a esta vista.", "APP_VIEW_FORBIDDEN"),
    };
  }

  const appView = await prisma.appView.findFirst({
    select: { config: true, id: true, name: true, slug: true, type: true },
    where: { active: true, contractId, id: appViewId, type: "WORKFLOW" },
  });

  if (!appView) {
    return {
      ok: false as const,
      response: notFound("Vista no encontrada.", "APP_VIEW_NOT_FOUND"),
    };
  }

  const parsedConfig = parseStateUpdateAppViewConfig(appView);

  if (!parsedConfig || parsedConfig.type !== "WORKFLOW" || !isStateUpdateCompatibleWorkflow(parsedConfig.workflowKey)) {
    return {
      ok: false as const,
      response: badRequest("La vista no está configurada para actualización de estado.", "INVALID_WORKFLOW"),
    };
  }

  const stateUpdateConfig = normalizeStateUpdateCompatibleConfig(parsedConfig);

  if (!stateUpdateConfig) {
    return {
      ok: false as const,
      response: badRequest("La vista no está configurada para actualización de estado.", "INVALID_WORKFLOW"),
    };
  }

  return getStateUpdateContextForConfig({
    appView: { id: appView.id, name: appView.name, slug: appView.slug },
    config: stateUpdateConfig,
    contractId,
  });
}

function parseStateUpdateAppViewConfig(appView: Parameters<typeof parseAppViewConfig>[0]) {
  try {
    return parseAppViewConfig(appView);
  } catch {
    return null;
  }
}

export function normalizeStateUpdateCompatibleConfig(config: AppViewConfig): StateUpdateWorkflowConfig | null {
  if (config.type !== "WORKFLOW") {
    return null;
  }

  if (config.workflowKey === "state-update") {
    return config;
  }

  if (config.workflowKey === "attendance") {
    return attendanceStateUpdateConfig(config as AttendanceWorkflowConfig);
  }

  return null;
}

export async function getStateUpdateContextForConfig({
  appView,
  config,
  contractId,
}: {
  appView: { id: string; name: string; slug: string };
  config: StateUpdateWorkflowConfig;
  contractId: string;
}) {
  const [sourceEntityType, targetEntityType] = await Promise.all([
    prisma.entityType.findFirst({
      select: entityTypeSelect(),
      where: { contractId, id: config.sourceEntityTypeId, isActive: true },
    }),
    prisma.entityType.findFirst({
      select: entityTypeSelect(),
      where: { contractId, id: config.targetEntityTypeId, isActive: true },
    }),
  ]);

  if (!sourceEntityType || !targetEntityType) {
    return {
      ok: false as const,
      response: badRequest("La configuración del workflow referencia entidades no disponibles.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  const validation = validateStateUpdateRuntimeConfig({
    config,
    sourceEntityTypeId: sourceEntityType.id,
    targetFields: targetEntityType.fields,
  });

  if (!validation.ok) {
    return validation;
  }

  return {
    ok: true as const,
    context: {
      appView,
      config,
      sourceEntityType,
      targetEntityType,
      ...(targetEntityType.scheduleConfig ? {schedulePolicy: scheduleConsumer(targetEntityType.scheduleConfig)} : {}),
      stateOptionsByFieldId: validation.stateOptionsByFieldId,
      stateOptionsById: validation.stateOptionsById,
      stateOptionsByValueByFieldId: validation.stateOptionsByValueByFieldId,
    } as StateUpdateContext,
  };
}

function entityTypeSelect() {
  return {
    fields: {
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        config: true,
        createdAt: true,
        description: true,
        entityTypeId: true,
        id: true,
        isActive: true,
        isUnique: true,
        key: true,
        multiple: true,
        name: true,
        options: {
          orderBy: [{ sortOrder: "asc" }, { label: "asc" }, { id: "asc" }],
          select: { id: true, isActive: true, label: true, sortOrder: true, value: true },
        },
        required: true,
        searchable: true,
        sortOrder: true,
        type: true,
        updatedAt: true,
      },
      where: { isActive: true },
    },
    id: true,
    name: true,
    slug: true,
    scheduleConfig: true,
  } satisfies Prisma.EntityTypeSelect;
}

function validateStateUpdateRuntimeConfig({
  config,
  sourceEntityTypeId,
  targetFields,
}: {
  config: StateUpdateWorkflowConfig;
  sourceEntityTypeId: string;
  targetFields: StateUpdateField[];
}) {
  const subjectField = targetFields.find((field) => field.id === config.subjectFieldId);

  if (
    !subjectField ||
    subjectField.type !== "RELATION" ||
    getRelationConfig(subjectField.config).targetEntityTypeId !== sourceEntityTypeId ||
    getRelationConfig(subjectField.config).relationKind !== "ONE"
  ) {
    return {
      ok: false as const,
      response: badRequest("La configuración del workflow tiene un campo sujeto inválido.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  if (config.dateFieldId) {
    const dateField = targetFields.find((field) => field.id === config.dateFieldId);
    if (!dateField || dateField.type !== "DATE") {
      return {
        ok: false as const,
        response: badRequest("La configuración del workflow tiene un campo fecha inválido.", "INVALID_WORKFLOW_CONFIG"),
      };
    }
  }

  if (config.uniqueness.mode === "subject-date-fields") {
    const ids = config.uniqueness.fieldIds ?? [];
    if (config.historyMode !== "update-current" || !config.dateFieldId || !ids.length || new Set(ids).size !== ids.length || config.stateFields.some(field=>field.fieldId===config.dateFieldId || field.fieldId===config.subjectFieldId) || ids.some(id => {
      const f = targetFields.find(f=>f.id===id);
      return !f || f.type !== "SELECT" || f.multiple || id===config.dateFieldId || id===config.subjectFieldId || config.stateFields.some(s=>s.fieldId===id) || config.extraFieldIds.includes(id);
    })) return { ok: false as const, response: badRequest("Identidad compuesta inválida o no soportada.", "INVALID_WORKFLOW_CONFIG") };
  }
  const stateOptionsByFieldId = new Map<string, StateOption[]>();
  const stateOptionsById = new Map<string, StateOption>();
  const stateOptionsByValueByFieldId = new Map<string, Map<string, StateOption>>();

  const stateFieldIds = new Set<string>();
  for (const stateField of config.stateFields) {
    if (stateFieldIds.has(stateField.fieldId)) {
      return {
        ok: false as const,
        response: badRequest("La configuración del workflow repite campos de estado.", "INVALID_WORKFLOW_CONFIG"),
      };
    }
    stateFieldIds.add(stateField.fieldId);

    const field = targetFields.find((item) => item.id === stateField.fieldId);

    if (!field || !stateUpdateStateFieldTypes.has(field.type) || field.multiple) {
      return {
        ok: false as const,
        response: badRequest("La configuración del workflow tiene un campo de estado inválido.", "INVALID_WORKFLOW_CONFIG"),
      };
    }

    if (stateField.defaultOptionId && field.type !== "SELECT") {
      return {
        ok: false as const,
        response: badRequest("La opción por defecto de estado solo aplica a campos SELECT.", "INVALID_WORKFLOW_CONFIG"),
      };
    }

    const options = field.type === "SELECT" ? field.options
      .filter((option) => option.isActive)
      .map((option) => ({
        fieldId: field.id,
        id: option.id,
        label: option.label,
        value: option.value,
      })) : [];

    if (stateField.defaultOptionId && !options.some((option) => option.id === stateField.defaultOptionId)) {
      return {
        ok: false as const,
        response: badRequest("La opción por defecto de estado no está activa o no pertenece al campo.", "INVALID_WORKFLOW_CONFIG"),
      };
    }

    stateOptionsByFieldId.set(field.id, options);
    stateOptionsByValueByFieldId.set(field.id, new Map(options.map((option) => [option.value, option])));
    for (const option of options) {
      stateOptionsById.set(option.id, option);
    }
  }

  for (const extraFieldId of config.extraFieldIds) {
    if (extraFieldId === config.subjectFieldId || extraFieldId === config.dateFieldId || stateFieldIds.has(extraFieldId)) {
      return {
        ok: false as const,
        response: badRequest("La configuración del workflow repite campos extra.", "INVALID_WORKFLOW_CONFIG"),
      };
    }

    const field = targetFields.find((item) => item.id === extraFieldId);
    if (!field || !stateUpdateExtraFieldTypes.has(field.type)) {
      return {
        ok: false as const,
        response: badRequest("La configuración del workflow tiene un campo extra inválido.", "INVALID_WORKFLOW_CONFIG"),
      };
    }
  }

  return { ok: true as const, stateOptionsByFieldId, stateOptionsById, stateOptionsByValueByFieldId };
}

function parseOptionalDate(
  date: string | null | undefined,
  config: StateUpdateWorkflowConfig,
):
  | { ok: true; date: Date | undefined; value: string | undefined }
  | { ok: false; response: Response } {
  if (!config.dateFieldId) {
    return { ok: true as const, date: undefined, value: undefined };
  }

  const value = (date ?? dateOnlyInputValue(new Date())).trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return {
      ok: false as const,
      response: badRequest("Fecha inválida. Usa YYYY-MM-DD.", "INVALID_DATE"),
    };
  }

  const parsed = dateOnlyToUtcDate(value);

  if (!parsed) {
    return {
      ok: false as const,
      response: badRequest("Fecha inválida. Usa YYYY-MM-DD.", "INVALID_DATE"),
    };
  }

  return { ok: true as const, date: parsed, value };
}

function parseLatestPagination({
  page,
  pageSize,
}: {
  page?: string | null;
  pageSize?: string | null;
}):
  | { ok: true; page: number; pageSize: number }
  | { ok: false; response: Response } {
  const parsedPage = page ? Number(page) : 1;
  const parsedPageSize = pageSize ? Number(pageSize) : latestStateUpdatePageSize;

  if (
    !Number.isInteger(parsedPage) ||
    parsedPage < 1 ||
    !Number.isInteger(parsedPageSize) ||
    parsedPageSize < 1 ||
    parsedPageSize > latestStateUpdateMaxPageSize
  ) {
    return {
      ok: false as const,
      response: badRequest(`page debe ser mayor a 0 y pageSize debe estar entre 1 y ${latestStateUpdateMaxPageSize}.`, "INVALID_PAGINATION"),
    };
  }

  return { ok: true as const, page: parsedPage, pageSize: parsedPageSize };
}

function parseStateUpdateBody(body: unknown, config: StateUpdateWorkflowConfig, schedulePolicy?: ScheduleConsumer) {
  if (!isRecord(body)) {
    return writeError("INVALID_STATE_UPDATE_BODY", "El body debe ser un objeto JSON.");
  }

  // Opt-in destinations accept references only; unconfigured workflows retain the bridge rejection.
  if ((!schedulePolicy && Object.prototype.hasOwnProperty.call(body, "schedule")) || Object.prototype.hasOwnProperty.call(body, "scheduleApplication")) {
    return writeError("SCHEDULE_NOT_SUPPORTED", "El destino no admite esta metadata de horario. Conserva la intención y revisa su configuración.");
  }

  let schedule: ScheduleReference | undefined;
  if (schedulePolicy && Object.prototype.hasOwnProperty.call(body,"schedule")) {
    try { schedule = parseScheduleReference(body.schedule); }
    catch (error) { if (error instanceof ScheduleError) return writeError(error.code,error.message); throw error; }
  }
  let independentOperation:IndependentOperation|undefined;
  if(body.independentOperation!==undefined){const value=body.independentOperation;
    if(!isRecord(value)||value.version!==1||!["CREATE","UPDATE"].includes(String(value.kind))||typeof value.policyKey!=="string"||!isOperationalFact(config)||!operationPoliciesEqual(value.policyKey,operationPolicyKey(config)))return writeError("OPERATION_INTEGRITY_CHANGED","La configuración de la operación cambió. Se conserva tu intención para revisión.");
    if(value.kind==="CREATE"&&(body.expectedUpdatedAt||body.targetRecordId||body.overwrite===true))return writeError("OPERATION_KIND_CHANGED","Una edición no puede convertirse en una nueva entrega.");
    independentOperation=value as IndependentOperation;
    if(value.kind==="UPDATE"&&!stringValue(body.expectedUpdatedAt))return writeError("OPERATION_BASE_REQUIRED","La edición conserva su versión original; vuelve a revisar el registro.");
  }
  if(isOperationalFact(config)&&body.overwrite===true&&!independentOperation)return writeError("OPERATION_UPDATE_REQUIRES_CAPABILITY","Actualiza Client para resolver esta intención sin sobrescribir otra operación.");
  const subjectRecordId = stringValue(body.subjectRecordId)?.trim();
  if (!subjectRecordId) {
    return writeError("INVALID_STATE_UPDATE_BODY", "subjectRecordId es obligatorio.");
  }

  const parsedDate = parseOptionalDate(stringValue(body.date), config);
  if (!parsedDate.ok) {
    return parsedDate;
  }

  if (config.uniqueness.mode === "subject-date-fields" && (!body.identity || !stringValue(body.date))) return writeError("COMPOSITE_IDENTITY_REQUIRED", "Selecciona fecha y todos los campos de identidad. Usa un Client compatible.");
  const repeatPolicy = config.attendanceRepetitionPolicy ?? "ONE_PER_DAY";
  const repeated = allowsAttendanceRepetition(config.attendanceRepetitionPolicy);
  if ((repeated && (body.repetitionPolicy !== repeatPolicy || !stringValue(body.clientRequestId)?.trim())) ||
      (body.repetitionPolicy !== undefined && body.repetitionPolicy !== repeatPolicy) ||
      (body.targetRecordId !== undefined && (!repeated || typeof body.targetRecordId !== "string" || !body.targetRecordId.trim() || body.targetRecordId !== body.targetRecordId.trim() || body.targetRecordId.length > 200))) {
    return writeError("ATTENDANCE_POLICY_CHANGED", "La política o el comando no son compatibles. Actualiza y revisa la intención sin reenviarla como un registro nuevo.");
  }
  if (body.eventOccurredAt !== undefined && (!repeated && !config.captureTime && !config.operationalCalendar && !isOperationalFact(config) || typeof body.eventOccurredAt!=="string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(body.eventOccurredAt) || !Number.isFinite(Date.parse(body.eventOccurredAt)) || new Date(body.eventOccurredAt).toISOString()!==body.eventOccurredAt)) return writeError("INVALID_EVENT_TIME", "La fecha y hora de captura no son válidas.");
  if (body.targetRecordId && (body.overwrite !== true || !stringValue(body.expectedUpdatedAt))) return writeError("OVERWRITE_EXPECTATION_REQUIRED", "La edición requiere el registro seleccionado y su versión base.");
  if (config.captureTime && body.captureTime && body.eventOccurredAt===undefined && !body.expectedUpdatedAt && !body.targetRecordId) return writeError("CAPTURE_TIME_REQUIRED","La alta nueva requiere el instante original de confirmación; no se inventó uno.");
  try { verifyOperationalDay(config,{...body,dateValue:parsedDate.value??undefined}); } catch(error) { if(error instanceof OperationalCalendarError)return writeError(error.code,error.message);throw error; }
  const rawStates = isRecord(body.states) ? body.states : {};
  const states: Record<string, unknown> = {};
  const allowedStateFieldIds = new Set(config.stateFields.map((field) => field.fieldId));

  for (const [fieldId, rawValue] of Object.entries(rawStates)) {
    if (!allowedStateFieldIds.has(fieldId)) {
      return writeError("UNKNOWN_STATE_FIELD", `El campo de estado ${fieldId} no está configurado.`);
    }
    states[fieldId] = typeof rawValue === "string" ? rawValue.trim() : rawValue;
  }

  for (const stateField of config.stateFields) {
    if (stateField.required && !Object.prototype.hasOwnProperty.call(states, stateField.fieldId)) {
      return writeError("MISSING_STATE_FIELD", `El campo de estado ${stateField.fieldId} es obligatorio.`);
    }
  }

  const rawExtraValues = isRecord(body.extraValues) ? body.extraValues : {};
  const allowedExtraFieldIds = new Set(config.extraFieldIds);
  for (const fieldId of Object.keys(rawExtraValues)) {
    if (!allowedExtraFieldIds.has(fieldId)) {
      return writeError("UNKNOWN_EXTRA_FIELD", `El campo extra ${fieldId} no está configurado.`);
    }
  }

  return {
    ok: true as const,
    body: {
      ...(independentOperation?{independentOperation}:{}),
      ...(schedule ? {schedule} : {}),
      ...(config.uniqueness.mode === "subject-date-fields" ? { identity: body.identity as CompositeIdentity } : {}),
      ...(body.operationalDay !== undefined ? {operationalDay:body.operationalDay as OperationalDayCommand}:{}),
      ...(body.captureTime !== undefined ? {captureTime:body.captureTime as CaptureTimeCommand} : {}),
      ...(body.eventOccurredAt !== undefined ? {eventOccurredAt:body.eventOccurredAt as string} : {}),
      ...(body.repetitionPolicy !== undefined ? {repetitionPolicy: body.repetitionPolicy as AttendanceRepetitionPolicy} : {}),
      ...(body.repetitionAcknowledged === true ? {repetitionAcknowledged:true} : {}),
      ...(body.targetRecordId ? {targetRecordId: body.targetRecordId as string} : {}),
      clientRequestId: stringValue(body.clientRequestId)?.trim() || undefined,
      date: parsedDate.date,
      dateValue: parsedDate.value ?? undefined,
      expectedUpdatedAt: stringValue(body.expectedUpdatedAt)?.trim() || undefined,
      ...(body.writeCommand !== undefined ? { writeCommand: parseWorkflowWriteCommand(body.writeCommand) } : {}),
      extraValues: rawExtraValues,
      overwrite: body.overwrite === true,
      states,
      subjectRecordId,
    } satisfies StateUpdateInput,
  };
}

async function resolveRequestedStates({
  context,
  input,
}: {
  context: StateUpdateContext;
  input: StateUpdateInput;
}) {
  const states: Record<string, RequestedState> = {};

  for (const [fieldId, rawValue] of Object.entries(input.states)) {
    const field = requireField(context, fieldId);

    if (field.type === "SELECT") {
      if (typeof rawValue !== "string" || !rawValue.trim()) {
        return {
          ok: false as const,
          result: {
            code: "INVALID_STATE_VALUE",
            message: "El estado solicitado debe ser una opción válida.",
            result: "ERROR" as const,
            subjectRecordId: input.subjectRecordId,
          },
        };
      }

      const option = context.stateOptionsById.get(rawValue);

      if (!option || option.fieldId !== fieldId) {
        return {
          ok: false as const,
          result: {
            code: "INVALID_STATE_OPTION",
            message: "El estado solicitado no pertenece al campo configurado o está inactivo.",
            result: "ERROR" as const,
            subjectRecordId: input.subjectRecordId,
          },
        };
      }

      states[fieldId] = {
        field,
        normalizedValue: option.id,
        option,
        value: option.value,
      };
      continue;
    }

    const formData = new FormData();
    appendRawValue(formData, field, rawValue);

    try {
      const values = await validateEntityValues({
        fields: [{
          ...field,
          required: field.required || (context.config.stateFields.find((item) => item.fieldId === fieldId)?.required ?? false),
        }],
        formData,
        mode: "edit",
      });
      const serializedValue = values.find((value) => value.fieldId === fieldId);

      states[fieldId] = {
        field,
        normalizedValue: normalizedSerializedValue(serializedValue, field),
        value: rawValue,
      };
    } catch (error) {
      if (error instanceof FieldValidationError || (error instanceof Error && error.name === "UserFacingError")) {
        return {
          ok: false as const,
          result: {
            code: "INVALID_STATE_VALUE",
            message: `${field.name} no tiene un valor válido.`,
            result: "ERROR" as const,
            subjectRecordId: input.subjectRecordId,
          },
        };
      }

      throw error;
    }
  }

  return { ok: true as const, states };
}

export type ExistingStateUpdate = {
  matchingRecordCount?: number;
  subjectRecordId: string;
  record: {
    auditEvents?:Array<{metadata:Prisma.JsonValue|null}>;
    scheduleApplication?: Prisma.JsonValue | null;
    displayName: string;
    id: string;
    outgoingRelations: Array<{ sourceFieldId: string; targetRecordId: string; targetRecord?: { displayName: string; id: string } }>;
    updatedAt: Date;
    values: Array<{
      booleanValue: boolean | null;
      dateValue: Date | null;
      decimalValue: Prisma.Decimal | null;
      entityFieldId: string;
      integerValue: number | null;
      jsonValue: Prisma.JsonValue;
      textValue: string | null;
    }>;
  };
};

export async function findExistingStateUpdates({
  context,
  date,
  subjectRecordIds,
  selection,
  countIdentityMatches,
  recordId,
}: {
  context: StateUpdateContext;
  date?: Date;
  subjectRecordIds: string[];
  selection?: "workflow-current";
  countIdentityMatches?: boolean;
  recordId?: string;
}): Promise<ExistingStateUpdate[]> {
  if (context.composite && !context.composite.recordIds.length) return [];
  if (subjectRecordIds.length === 0 || context.config.uniqueness.mode === "none") {
    return [];
  }

  const where: Prisma.EntityRecordWhereInput = {
    entityTypeId: context.targetEntityType.id,
    outgoingRelations: {
      some: {
        sourceFieldId: context.config.subjectFieldId,
        targetRecordId: { in: subjectRecordIds },
      },
    },
  };

  if(isOperationalFact(context.config)&&!recordId)where.NOT={auditEvents:{some:{action:"RECORD_CREATED",metadata:{path:["independentOperation","classification"],equals:"EXCEPTION"}}}};
  if (recordId) where.id = recordId;
  if (context.composite) where.id = { in: context.composite.recordIds,...(recordId?{equals:recordId}:{}) };
  if (context.config.uniqueness.mode === "subject-date" || context.config.uniqueness.mode === "subject-date-fields") {
    if (!context.config.dateFieldId || !date) {
      return [];
    }

    where.values = {
      some: {
        dateValue: date,
        entityFieldId: context.config.dateFieldId,
      },
    };
  }

  const records = await (context.transaction ?? prisma).entityRecord.findMany({
    include: {
      ...(isOperationalFact(context.config)?{auditEvents:{where:{action:"RECORD_CREATED" as const},orderBy:{createdAt:"asc" as const},take:1,select:{metadata:true as const}}}:{}),
      outgoingRelations: {
        select: { sourceFieldId: true, targetRecordId: true, targetRecord: { select: { displayName: true, id: true } } },
        where: { sourceFieldId: { in: [context.config.subjectFieldId, ...context.config.extraFieldIds] } },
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
        where: {
          entityFieldId: {
            in: workflowValueFieldIds(context.config),
          },
        },
      },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    where,
  });
  // Visible subject current follows latest's field-backed order. Mutation/conflict
  // lookups and subject-date scopes retain their existing selection semantics.
  const dateFieldId = selection === "workflow-current" && context.config.uniqueness.mode === "subject"
    ? context.config.dateFieldId
    : undefined;
  const selectedRecords = dateFieldId
    ? records
        .map((record) => ({ record, date: record.values.find((value) => value.entityFieldId === dateFieldId)?.dateValue }))
        .filter((item) => item.date != null)
        .sort((left, right) => {
          const dateOrder = right.date!.getTime() - left.date!.getTime();
          return dateOrder || (left.record.id < right.record.id ? -1 : left.record.id > right.record.id ? 1 : 0);
        })
        .map((item) => item.record)
    : records;
  const firstBySubject = new Map<string, ExistingStateUpdate>();

  for (const record of selectedRecords) {
    const subjectRecordId = record.outgoingRelations.find(relation => relation.sourceFieldId === context.config.subjectFieldId)?.targetRecordId;

    if (!subjectRecordId) continue;
    const prior = firstBySubject.get(subjectRecordId);
    if (prior) {
      if (countIdentityMatches) prior.matchingRecordCount = (prior.matchingRecordCount ?? 1) + 1;
      continue;
    }

    firstBySubject.set(subjectRecordId, { subjectRecordId, record, ...(countIdentityMatches ? { matchingRecordCount: 1 } : {}) });
  }

  return Array.from(firstBySubject.values());
}

type StateUpdateMutation = Awaited<ReturnType<typeof buildStateUpdateMutation>>;

function diffRequestedIntent({
  context,
  existing,
  input,
  mutation,
  requestedStates,
}: {
  context: StateUpdateContext;
  existing: ExistingStateUpdate;
  input: StateUpdateInput;
  mutation: StateUpdateMutation;
  requestedStates: Record<string, RequestedState>;
}) {
  const differences: Array<{
    fieldId: string;
    kind: "extra" | "state";
    currentValue: unknown;
    requestedValue: unknown;
    existingOptionId?: string | null;
    existingLabel?: string | null;
    requestedOptionId?: string;
    requestedLabel?: string;
  }> = [];
  let hasAllowedFirstFill = false;

  for (const [fieldId, requestedState] of Object.entries(requestedStates)) {
    const existingState = resolveExistingStateFieldValue({ context, existing, fieldId });

    if (existingState.kind === "empty") {
      hasAllowedFirstFill = true;
      continue;
    }

    if (!stableValueEqual(existingState.normalizedValue, requestedState.normalizedValue)) {
      const difference = {
        fieldId,
        kind: "state" as const,
        currentValue: existingState.normalizedValue,
        requestedValue: requestedState.normalizedValue,
      };

      differences.push(requestedState.option
        ? {
            ...difference,
            existingOptionId: existingState.option?.id ?? null,
            existingLabel: existingState.option?.label ?? null,
            requestedOptionId: requestedState.option.id,
            requestedLabel: requestedState.option.label,
          }
        : difference);
    }
  }

  for (const fieldId of Object.keys(input.extraValues)) {
    const field = requireField(context, fieldId);
    const currentValue = normalizedExistingExtraValue({ existing, field });
    const requestedValue = normalizedMutationExtraValue({ field, mutation });

    if (!stableValueEqual(currentValue, requestedValue)) {
      differences.push({
        fieldId,
        kind: "extra",
        currentValue,
        requestedValue,
      });
    }
  }

  return { differences, hasAllowedFirstFill };
}

function resolveExistingStateFieldValue({
  context,
  existing,
  fieldId,
}: {
  context: StateUpdateContext;
  existing: ExistingStateUpdate;
  fieldId: string;
}) {
  const value = existing.record.values.find((item) => item.entityFieldId === fieldId);
  const field = requireField(context, fieldId);
  if (field.type === "SELECT" && (!value?.textValue || value.textValue.trim() === "")) {
    return { kind: "empty" as const, normalizedValue: null, option: null };
  }

  const normalizedValue = normalizedSerializedValue(value, field);

  if (normalizedValue === null || normalizedValue === "") {
    return { kind: "empty" as const, normalizedValue: null, option: null };
  }

  if (field.type !== "SELECT") {
    return { kind: "resolved" as const, normalizedValue, option: null };
  }

  const rawValue = value?.textValue ?? "";
  const option = context.stateOptionsByValueByFieldId.get(fieldId)?.get(rawValue) ?? null;

  return { kind: option ? "resolved" as const : "unresolved" as const, normalizedValue: option?.id ?? rawValue, option };
}

function conflictResult({
  context,
  conflictReason,
  differences,
  existing,
  input,
}: {
  context: StateUpdateContext;
  conflictReason?: "CURRENT_VALUE_DIFFERS" | "EXPECTED_UPDATED_AT_MISMATCH" | "INDEPENDENT_OPERATION";
  differences: Array<{
    fieldId: string;
    kind: "extra" | "state";
    currentValue: unknown;
    requestedValue: unknown;
    existingOptionId?: string | null;
    existingLabel?: string | null;
    requestedOptionId?: string;
    requestedLabel?: string;
  }>;
  existing: ExistingStateUpdate;
  input: StateUpdateInput;
}): StateUpdateResult {
  const metadata=existing.record.auditEvents?.[0]?.metadata;
  const captured=metadata&&typeof metadata==="object"&&!Array.isArray(metadata)&&typeof metadata.eventOccurredAt==="string"?metadata.eventOccurredAt:undefined;
  return {
    conflictReason,
    differences: differences.map(difference => difference.kind === "extra" && requireField(context, difference.fieldId).type === "SELECT"
      ? { ...difference, currentValue: existing.record.values.find(value => value.entityFieldId === difference.fieldId)?.textValue ?? null, requestedValue: input.extraValues[difference.fieldId] }
      : difference),
    existing: {
      ...(captured?{eventOccurredAt:captured}:{}),
      ...captureTimeRead(context.config, existing.record.values),
    ...scheduleRecordMetadata(context, existing.record),
      recordId: existing.record.id,
      updatedAt: existing.record.updatedAt.toISOString(),
      ...(context.composite || hasConfiguredExtras(context) || isOperationalFact(context.config) ? {
        stateValues: Object.entries(serializeRecordStates(existing.record.values,context)).map(([fieldId,value])=>{
          const option = requireField(context,fieldId).type === "SELECT" && isRecord(value) ? value as Record<string,unknown> : null;
          return {fieldId, optionId: option && typeof option.optionId === "string" ? option.optionId : null, label: option && typeof option.label === "string" ? option.label : null, ...(option ? {} : {value})};
        }),
        extraValues: serializeRecordExtraValues(existing.record.values,context, existing.record.outgoingRelations),
        extraValuesFormat: "field-value" as const,
      } : {}),
    },
    requested: { states: input.states },
    result: "CONFLICT",
    subjectRecordId: input.subjectRecordId,
  };
}

function normalizedExistingExtraValue({
  existing,
  field,
}: {
  existing: ExistingStateUpdate;
  field: StateUpdateField;
}) {
  if (field.type === "RELATION") {
    return existing.record.outgoingRelations
      .filter((relation) => relation.sourceFieldId === field.id)
      .map((relation) => relation.targetRecordId)
      .sort();
  }

  return normalizedSerializedValue(
    existing.record.values.find((value) => value.entityFieldId === field.id),
    field,
  );
}

function normalizedMutationExtraValue({
  field,
  mutation,
}: {
  field: StateUpdateField;
  mutation: StateUpdateMutation;
}) {
  if (field.type === "RELATION") {
    return (mutation.relations.find((relation) => relation.fieldId === field.id)?.targetRecordIds ?? [])
      .slice()
      .sort();
  }

  return normalizedSerializedValue(
    mutation.values.find((value) => value.fieldId === field.id),
    field,
  );
}

function normalizedSerializedValue(value: {
  booleanValue?: boolean | null;
  dateValue?: Date | null;
  decimalValue?: Prisma.Decimal | null;
  integerValue?: number | null;
  jsonValue?: Prisma.JsonValue | Prisma.InputJsonValue | typeof Prisma.JsonNull | null;
  textValue?: string | null;
} | undefined, field?: StateUpdateField) {
  if (!value) return null;
  if (value.textValue !== undefined && value.textValue !== null) {
    if (field?.type === "SELECT") {
      return field.options.find((option) => option.value === value.textValue)?.id ?? value.textValue;
    }
    return value.textValue;
  }
  if (value.integerValue !== undefined && value.integerValue !== null) return value.integerValue;
  if (value.decimalValue !== undefined && value.decimalValue !== null) return value.decimalValue.toString();
  if (value.booleanValue !== undefined && value.booleanValue !== null) return value.booleanValue;
  if (value.dateValue !== undefined && value.dateValue !== null) return value.dateValue.toISOString();
  if (value.jsonValue !== undefined && value.jsonValue !== null && value.jsonValue !== Prisma.JsonNull) return value.jsonValue;
  return null;
}

function stableValueEqual(left: unknown, right: unknown) {
  return stableRecordRequestHash(left) === stableRecordRequestHash(right);
}

async function createStateUpdateRecord({
  appId,
  context,
  contractId,
  idempotencyKey,
  input,
  requestedStates,
  subject,
  timing,
  userId,
}: {
  appId: string;
  context: StateUpdateContext;
  contractId: string;
  idempotencyKey: StateUpdateIdempotencyKey | null;
  input: StateUpdateInput;
  requestedStates: Record<string, RequestedState>;
  subject: { displayName: string; id: string };
  timing?: StateUpdateWorkflowTiming;
  userId: string;
}) {
  timing?.mark("create_mutation_build_start");
  const mutation = await buildStateUpdateMutation({ context, contractId, input, requestedStates, subjectRecordId: subject.id });
  timing?.mark("create_mutation_build");

  timing?.mark("create_transaction_begin");
  return stateUpdateTransaction(context, async (tx) => {
    const genericDisplayName = await buildEntityRecordDisplayName({
      client: tx,
      contractId,
      fields: context.targetEntityType.fields,
      relations: mutation.relations,
      values: mutation.values,
    });
    const displayName = genericDisplayName === "Registro sin nombre"
      ? fallbackDisplayName(subject.displayName, input.date)
      : genericDisplayName;
    timing?.mark("create_display_name");
    const relationChanges = await buildRelationChanges({
      contractId,
      fields: context.targetEntityType.fields.filter((field) => field.type === "RELATION"),
      oldRelations: [],
      newRelations: mutation.relations,
    });
    timing?.mark("create_relation_changes");
    const record = await tx.entityRecord.create({
      data: { displayName, entityTypeId: context.targetEntityType.id, ...(context.scheduleApplication ? {scheduleApplication: context.scheduleApplication as Prisma.InputJsonValue} : {}) },
    });
    timing?.mark("create_entity_record");

    const protectedValues = await protectCaptureValues(tx, context.targetEntityType.id, mutation.values, undefined, context.config.captureTime && input.eventOccurredAt ? {config:context.config.captureTime,instant:input.eventOccurredAt} : undefined);
    await writeEntityValues(tx, record.id, protectedValues);
    timing?.mark("create_entity_values");
    await syncEntityRelations(tx, record.id, mutation.relations);
    timing?.mark("create_entity_relations");
    await createAuditEvent(tx, {
      actorUserId: userId,
      action: "RECORD_CREATED",
      changes: [
        ...buildValueChanges({
          fields: context.targetEntityType.fields,
          oldValues: [],
          newValues: mutation.values,
        }),
        ...relationChanges.added,
      ],
      contractId,
      entityRecordId: record.id,
      entityTypeId: context.targetEntityType.id,
      metadata: {
        ...(input.eventOccurredAt ? {eventOccurredAt:input.eventOccurredAt} : {}),
        ...(input.operationalDay ? {operationalDay:input.operationalDay} : {}),
        ...(context.config.captureTime ? {captureTime:{version:1,...context.config.captureTime,source:"DEVICE_CONFIRMATION"}}:{}),
        ...(input.writeCommand ? {workflowWriteFingerprint:input.writeCommand.configurationFingerprint} : {}),
        ...(context.independentIntent||context.independentException?{independentOperation:{version:1,classification:context.independentException?"EXCEPTION":"REGULAR",appViewId:context.appView.id,intentRequestId:input.clientRequestId,date:input.dateValue??null,identity:input.identity??null,...(context.independentException??{})}}:{}),
        apiExternalAppId: appId,
        displayName: record.displayName,
        workflowKey: "state-update",
        ...(context.scheduleApplication ? {scheduleApplication: context.scheduleApplication as Prisma.InputJsonValue} : {}),
      },
      summary: `Creó ${context.targetEntityType.name} ${record.displayName}`,
    });
    timing?.mark("create_audit_event");

    const result: StateUpdateResult = {
      ...(context.scheduleApplication ? {scheduleApplication:context.scheduleApplication} : {}),
      recordId: record.id,
      result: "CREATED",
      subjectRecordId: input.subjectRecordId,
      updatedAt: record.updatedAt.toISOString(),
    };

    await persistStateUpdateResultInTransaction(tx, {
      appId,
      context,
      entityRecordId: record.id,
      idempotencyKey,
      input,
      result,
    });
    timing?.mark("create_idempotency_finalize");

    return record;
  }).finally(() => {
    timing?.mark("create_transaction_end");
  });
}

async function updateStateUpdateRecord({
  appId,
  context,
  contractId,
  existing,
  idempotencyKey,
  input,
  mutation,
  requestedStates,
  timing,
  userId,
}: {
  appId: string;
  context: StateUpdateContext;
  contractId: string;
  existing: ExistingStateUpdate;
  idempotencyKey: StateUpdateIdempotencyKey | null;
  input: StateUpdateInput;
  mutation: StateUpdateMutation;
  requestedStates: Record<string, RequestedState>;
  timing?: StateUpdateWorkflowTiming;
  userId: string;
}) {
  void requestedStates;
  const mutableFieldIds = requestedMutableFieldIds(input);
  const mutableRelationFieldIds = context.targetEntityType.fields
    .filter((field) => mutableFieldIds.includes(field.id) && field.type === "RELATION")
    .map((field) => field.id);

  timing?.mark("update_transaction_begin");
  return stateUpdateTransaction(context, async (tx) => {
    const relationChanges = await buildRelationChanges({
      contractId,
      fields: context.targetEntityType.fields.filter((field) => mutableRelationFieldIds.includes(field.id)),
      oldRelations: existing.record.outgoingRelations,
      newRelations: mutation.relations.filter((relation) => mutableRelationFieldIds.includes(relation.fieldId)),
    });
    timing?.mark("update_relation_changes");

    await protectCaptureValues(tx, context.targetEntityType.id, mutation.values, existing.record.id);
    await tx.entityValue.deleteMany({
      where: {
        entityFieldId: { in: mutableFieldIds },
        entityRecordId: existing.record.id,
      },
    });
    timing?.mark("update_delete_values");
    await writeEntityValues(tx, existing.record.id, mutation.values.filter((value) => mutableFieldIds.includes(value.fieldId)));
    timing?.mark("update_write_values");
    await syncEntityRelations(
      tx,
      existing.record.id,
      mutation.relations.filter((relation) => mutableRelationFieldIds.includes(relation.fieldId)),
    );
    timing?.mark("update_sync_relations");
    const record = await tx.entityRecord.update({
      data: { displayName: existing.record.displayName },
      where: { id: existing.record.id },
    });
    timing?.mark("update_entity_record");

    await createAuditEvent(tx, {
      actorUserId: userId,
      action: "RECORD_UPDATED",
      changes: buildValueChanges({
        fields: context.targetEntityType.fields.filter((field) => mutableFieldIds.includes(field.id)),
        oldValues: existing.record.values,
        newValues: mutation.values,
      }),
      contractId,
      entityRecordId: record.id,
      entityTypeId: context.targetEntityType.id,
      metadata: {
        ...(input.writeCommand ? {workflowWriteFingerprint:input.writeCommand.configurationFingerprint} : {}),
        apiExternalAppId: appId,
        displayName: record.displayName,
        workflowKey: "state-update",
      },
      summary: `Actualizó ${context.targetEntityType.name} ${record.displayName}`,
    });
    timing?.mark("update_audit_event");

    if (relationChanges.added.length > 0) {
      await createAuditEvent(tx, {
        actorUserId: userId,
        action: "RELATION_ADDED",
        changes: relationChanges.added,
        contractId,
        entityRecordId: record.id,
        entityTypeId: context.targetEntityType.id,
        metadata: { apiExternalAppId: appId, displayName: record.displayName, workflowKey: "state-update" },
        summary: `Agregó relaciones en ${context.targetEntityType.name} ${record.displayName}`,
      });
      timing?.mark("update_relation_added_audit");
    }

    if (relationChanges.removed.length > 0) {
      await createAuditEvent(tx, {
        actorUserId: userId,
        action: "RELATION_REMOVED",
        changes: relationChanges.removed,
        contractId,
        entityRecordId: record.id,
        entityTypeId: context.targetEntityType.id,
        metadata: { apiExternalAppId: appId, displayName: record.displayName, workflowKey: "state-update" },
        summary: `Quitó relaciones en ${context.targetEntityType.name} ${record.displayName}`,
      });
      timing?.mark("update_relation_removed_audit");
    }

    const result: StateUpdateResult = {
      ...(context.scheduleApplication ? {scheduleApplication:context.scheduleApplication} : {}),
      recordId: record.id,
      result: "UPDATED",
      subjectRecordId: input.subjectRecordId,
      updatedAt: record.updatedAt.toISOString(),
    };

    await persistStateUpdateResultInTransaction(tx, {
      appId,
      context,
      entityRecordId: record.id,
      idempotencyKey,
      input,
      result,
    });
    timing?.mark("update_idempotency_finalize");

    return record;
  }).finally(() => {
    timing?.mark("update_transaction_end");
  });
}

function requestedMutableFieldIds(input: StateUpdateInput) {
  return [
    ...Object.keys(input.states),
    ...Object.keys(input.extraValues),
  ];
}

async function buildStateUpdateMutation({
  context,
  contractId,
  existing,
  input,
  requestedStates,
  subjectRecordId,
}: {
  context: StateUpdateContext;
  contractId: string;
  existing?: ExistingStateUpdate;
  input: StateUpdateInput;
  requestedStates: Record<string, RequestedState>;
  subjectRecordId: string;
}) {
  const formData = new FormData();

  if (existing) {
    appendExistingValues(context.targetEntityType.fields, existing, formData);
  }
  if (context.config.captureTime && !existing) {
    if (!validCaptureInstant(input.eventOccurredAt)) throw new WorkflowWritePolicyError("CAPTURE_TIME_REQUIRED", "Esta alta requiere el instante original de confirmación; no se inventó uno.");
    formData.set(fieldInputName(context.config.captureTime.fieldId), input.eventOccurredAt);
  }

  formData.set(fieldInputName(context.config.subjectFieldId), subjectRecordId);

  if (context.config.dateFieldId && input.dateValue) {
    formData.set(fieldInputName(context.config.dateFieldId), input.dateValue);
  }

  for (const [fieldId, state] of Object.entries(requestedStates)) {
    if (state.field.type === "SELECT") {
      formData.set(fieldInputName(fieldId), String(state.value));
      continue;
    }

    appendRawValue(formData, state.field, input.states[fieldId]);
  }

  if (input.identity) for (const [fieldId, optionId] of Object.entries(input.identity.values)) {
    const field = requireField(context, fieldId);
    const option = field.options.find(option => option.id === optionId);
    if (!option) throw new Error("INVALID_COMPOSITE_OPTION");
    formData.set(fieldInputName(fieldId), option.value);
  }
  for (const [fieldId, value] of Object.entries(input.extraValues)) {
    appendRawValue(formData, requireField(context, fieldId), value);
  }

  try {
    const valueFields = stateUpdateValueValidationFields(context, !existing);
    const values = await validateEntityValues({
      fields: valueFields,
      formData,
      mode: existing ? "edit" : "create",
      recordId: existing?.record.id,
    });
    const extraRelationFields = context.targetEntityType.fields.filter((field) =>
      context.config.extraFieldIds.includes(field.id) && field.type === "RELATION",
    );
    const extraRelations = extraRelationFields.length === 0
      ? []
      : await validateRelationValues({
          contractId,
          entityTypeId: context.targetEntityType.id,
          fields: extraRelationFields,
          formData,
          sourceRecordId: existing?.record.id,
        });
    const relations = [
      { fieldId: context.config.subjectFieldId, targetRecordIds: [subjectRecordId] },
      ...extraRelations,
    ];

    return { values, relations };
  } catch (error) {
    if (error instanceof FieldValidationError || (error instanceof Error && error.name === "UserFacingError")) {
      throw error;
    }

    throw error;
  }
}

function appendRawValue(formData: FormData, field: StateUpdateField, value: unknown) {
  const name = fieldInputName(field.id);
  formData.delete(name);

  if (value === null || value === undefined) {
    return;
  }

  if (field.type === "MULTISELECT") {
    if (!Array.isArray(value) || !value.every(item => typeof item === "string")) {
      throw new StateUpdateInputError("INVALID_EXTRA_VALUE", `${field.name} debe contener un arreglo de valores de opciones.`);
    }
    for (const item of value) formData.append(name, item);
    return;
  }

  if (field.type === "INTEGER") {
    if (typeof value !== "number" || !Number.isInteger(value)) throw new StateUpdateInputError("INVALID_EXTRA_VALUE", `${field.name} debe ser entero.`);
    formData.set(name, String(value));
    return;
  }

  if (field.type === "DECIMAL" || field.type === "MONEY") {
    if (typeof value !== "number" && typeof value !== "string") throw new StateUpdateInputError("INVALID_EXTRA_VALUE", `${field.name} debe ser decimal.`);
    formData.set(name, String(value));
    return;
  }

  if (field.type === "BOOLEAN") {
    if (typeof value !== "boolean") throw new StateUpdateInputError("INVALID_EXTRA_VALUE", `${field.name} debe ser boolean.`);
    formData.set(name, value ? "true" : "false");
    return;
  }

  if (field.type === "RELATION") {
    const values = Array.isArray(value) ? value : [value];
    if (!values.every((item) => typeof item === "string")) throw new StateUpdateInputError("INVALID_EXTRA_VALUE", `${field.name} debe contener ids.`);
    for (const item of values) formData.append(name, item);
    return;
  }

  if (typeof value !== "string") {
    throw new StateUpdateInputError("INVALID_EXTRA_VALUE", `${field.name} debe ser string.`);
  }

  formData.set(name, value);
}

function appendExistingValues(fields: StateUpdateField[], existing: ExistingStateUpdate, formData: FormData) {
  for (const field of fields) {
    const name = fieldInputName(field.id);

    if (field.type === "RELATION") {
      for (const relation of existing.record.outgoingRelations.filter((item) => item.sourceFieldId === field.id)) {
        formData.append(name, relation.targetRecordId);
      }
      continue;
    }

    const value = existing.record.values.find((item) => item.entityFieldId === field.id);
    if (!value) continue;

    if (value.textValue != null) formData.set(name, value.textValue);
    if (value.integerValue != null) formData.set(name, String(value.integerValue));
    if (value.decimalValue != null) formData.set(name, value.decimalValue.toString());
    if (value.booleanValue != null) formData.set(name, value.booleanValue ? "true" : "false");
    if (value.dateValue != null) formData.set(name, field.type === "DATE" ? dateOnlyInputValue(value.dateValue) : value.dateValue.toISOString());
    if (Array.isArray(value.jsonValue)) {
      for (const item of value.jsonValue) formData.append(name, String(item));
    }
  }
}

async function findSubjects({
  context,
  search,
  searchFieldId,
  subjectRecordId,
}: {
  context: StateUpdateContext;
  search?: string | null;
  searchFieldId?: string;
  subjectRecordId?: string | null;
}) {
  const normalizedSubjectRecordId = subjectRecordId?.trim();
  const normalizedSearch = search?.trim();

  if (normalizedSubjectRecordId) {
    return prisma.entityRecord.findMany({
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: { displayName: true, id: true },
      take: 1,
      where: { entityTypeId: context.sourceEntityType.id, id: normalizedSubjectRecordId },
    });
  }

  if (!normalizedSearch) {
    return [];
  }

  const metadata=workflowSearchMetadata(context.sourceEntityType.fields,context.sourceEntityType.id,"state-update",normalizedSearch,searchFieldId);
  if(usesWorkflowSearchComparison(metadata,searchFieldId))return prisma.$queryRaw<Array<{id:string;displayName:string}>>(workflowSubjectsSql(metadata,normalizedSearch,searchFieldId));

  return prisma.entityRecord.findMany({
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    select: { displayName: true, id: true },
    take: subjectSearchLimit,
    where: searchFieldId ? { entityTypeId: context.sourceEntityType.id, ...codeSearchRecordWhere(searchFieldId, normalizedSearch) } : buildEntityRecordSearchWhere({
      entityTypeId: context.sourceEntityType.id,
      fields: context.sourceEntityType.fields,
      query: normalizedSearch,
    }),
  });
}

async function getLatestStateUpdates({
  context,
  page,
  pageSize,
  search,
  searchFieldId,
}: {
  context: StateUpdateContext;
  page: number;
  pageSize: number;
  search?: string | null;
  searchFieldId?: string;
}) {
  if (!context.config.dateFieldId) {
    return {
      items: [],
      pagination: {
        hasMore: false,
        page,
        pageSize,
        total: 0,
      },
    };
  }

  const normalizedSearch = search?.trim();
  const skip = (page - 1) * pageSize;
  const [total, ids] = await Promise.all([
    countLatestStateUpdates({
      context,
      search: normalizedSearch,
      searchFieldId,
    }),
    latestStateUpdateIds({
      context,
      pageSize,
      search: normalizedSearch,
      searchFieldId,
      skip,
    }),
  ]);

  if (ids.length === 0) {
    return {
      items: [],
      pagination: {
        hasMore: false,
        page,
        pageSize,
        total,
      },
    };
  }

  const records = await (context.transaction ?? prisma).entityRecord.findMany({
    include: {
      outgoingRelations: {
        select: { sourceFieldId: true, targetRecord: { select: { displayName: true, id: true } }, targetRecordId: true },
        where: { sourceFieldId: { in: [context.config.subjectFieldId, ...context.config.extraFieldIds] } },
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
        where: { entityFieldId: { in: workflowValueFieldIds(context.config) } },
      },
    },
    where: {
      entityTypeId: context.targetEntityType.id,
      id: { in: ids },
    },
  });
  const order = new Map(ids.map((id, index) => [id, index]));

  return {
    items: records
      .sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0))
      .map((record) => ({
        ...captureTimeRead(context.config, record.values),
        ...scheduleRecordMetadata(context, record),
        recordId: record.id,
        extraValues: serializeRecordExtraValues(record.values, context, record.outgoingRelations),
        extraValuesFormat: "field-value" as const,
        subject: record.outgoingRelations.find(relation => relation.sourceFieldId === context.config.subjectFieldId)?.targetRecord ?? null,
        date: serializeRecordDate(record.values, context),
        states: serializeRecordStates(record.values, context),
        updatedAt: record.updatedAt.toISOString(),
      })),
    pagination: {
      hasMore: skip + ids.length < total,
      page,
      pageSize,
      total,
    },
  };
}

async function getStateUpdateSummary({
  context,
  date,
}: {
  context: StateUpdateContext;
  date?: Date;
}) {
  const where: Prisma.EntityRecordWhereInput = { entityTypeId: context.targetEntityType.id };
  if (context.composite) where.id = { in: context.composite.recordIds };

  if (context.config.dateFieldId && date) {
    where.values = { some: { dateValue: date, entityFieldId: context.config.dateFieldId } };
  }

  return {
    totalRegistered: await prisma.entityRecord.count({ where }),
  };
}

async function countLatestStateUpdates({
  context,
  search,
  searchFieldId,
}: {
  context: StateUpdateContext;
  search?: string;
  searchFieldId?: string;
}) {
  if (context.composite) {
    const sql=compositeComparisonSql(context,search,searchFieldId);
    if(sql){const rows=await prisma.$queryRaw<Array<{total:bigint}>>(Prisma.sql`SELECT COUNT(*)::bigint AS total ${sql}`);return Number(rows[0]?.total??0);}
    return prisma.entityRecord.count({ where: compositeLatestWhere(context, search, searchFieldId) });
  }
  if (!context.config.dateFieldId) {
    return 0;
  }

  const rows = await prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
    SELECT COUNT(*)::bigint AS total
    FROM "EntityRecord" record
    INNER JOIN "EntityRelation" subject_relation
      ON subject_relation."sourceRecordId" = record."id"
      AND subject_relation."sourceFieldId" = ${context.config.subjectFieldId}
    INNER JOIN "EntityRecord" subject_record
      ON subject_record."id" = subject_relation."targetRecordId"
    INNER JOIN "EntityValue" order_value
      ON order_value."entityRecordId" = record."id"
      AND order_value."entityFieldId" = ${context.config.dateFieldId}
    WHERE record."entityTypeId" = ${context.targetEntityType.id}
      AND order_value."dateValue" IS NOT NULL
      ${latestStateUpdateSearchSql(search, searchFieldId, context)}
  `);

  return Number(rows[0]?.total ?? 0);
}

async function latestStateUpdateIds({
  context,
  pageSize,
  search,
  searchFieldId,
  skip,
}: {
  context: StateUpdateContext;
  pageSize: number;
  search?: string;
  searchFieldId?: string;
  skip: number;
}) {
  if (!context.config.dateFieldId) {
    return [];
  }

  if (context.composite) {
    const sql=compositeComparisonSql(context,search,searchFieldId);
    if(sql)return (await prisma.$queryRaw<Array<{id:string}>>(Prisma.sql`SELECT record."id" ${sql} ORDER BY record."id" ASC OFFSET ${skip} LIMIT ${pageSize}`)).map(row=>row.id);
    return (await prisma.entityRecord.findMany({ where: compositeLatestWhere(context, search, searchFieldId), orderBy: { id: "asc" }, skip, take: pageSize, select: { id: true } })).map(row => row.id);
  }
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT record."id"
    FROM "EntityRecord" record
    INNER JOIN "EntityRelation" subject_relation
      ON subject_relation."sourceRecordId" = record."id"
      AND subject_relation."sourceFieldId" = ${context.config.subjectFieldId}
    INNER JOIN "EntityRecord" subject_record
      ON subject_record."id" = subject_relation."targetRecordId"
    INNER JOIN "EntityValue" order_value
      ON order_value."entityRecordId" = record."id"
      AND order_value."entityFieldId" = ${context.config.dateFieldId}
    WHERE record."entityTypeId" = ${context.targetEntityType.id}
      AND order_value."dateValue" IS NOT NULL
      ${latestStateUpdateSearchSql(search, searchFieldId, context)}
    ORDER BY order_value."dateValue" DESC, record."id" ASC
    OFFSET ${skip}
    LIMIT ${pageSize}
  `);

  return rows.map((row) => row.id);
}

function latestStateUpdateSearchSql(search?: string, searchFieldId?: string, context?: StateUpdateContext) {
  if(search&&context){const metadata=workflowSearchMetadata(context.sourceEntityType.fields,context.sourceEntityType.id,"state-update",search,searchFieldId);if(usesWorkflowSearchComparison(metadata,searchFieldId))return Prisma.sql`AND subject_record."entityTypeId"=${context.sourceEntityType.id} AND ${workflowSearchPredicate(metadata,search,searchFieldId)}`;}
  if (search && searchFieldId) return Prisma.sql`AND EXISTS (SELECT 1 FROM "EntityValue" search_value WHERE search_value."entityRecordId" = subject_record."id" AND search_value."entityFieldId" = ${searchFieldId} AND search_value."textValue" ILIKE ${`%${literalCodeSearchText(search)}%`})`;
  return search
    ? Prisma.sql`AND subject_record."displayName" ILIKE ${`%${search}%`}`
    : Prisma.empty;
}

function serializeExisting(existing: ExistingStateUpdate | undefined, context: StateUpdateContext) {
  if (!existing) {
    return null;
  }

  return {
    ...captureTimeRead(context.config, existing.record.values),
    ...scheduleRecordMetadata(context, existing.record),
    recordId: existing.record.id,
    ...(context.composite || hasConfiguredExtras(context) ? { extraValues: serializeRecordExtraValues(existing.record.values, context, existing.record.outgoingRelations), extraValuesFormat: "field-value" as const } : {}),
    states: serializeRecordStates(existing.record.values, context),
    updatedAt: existing.record.updatedAt.toISOString(),
  };
}

export function serializeRecordStates(values: Array<{
  booleanValue?: boolean | null;
  dateValue?: Date | null;
  decimalValue?: Prisma.Decimal | null;
  entityFieldId: string;
  integerValue?: number | null;
  jsonValue?: Prisma.JsonValue;
  textValue?: string | null;
}>, context: StateUpdateContext) {
  return Object.fromEntries(context.config.stateFields.map((stateField) => {
    const field = requireField(context, stateField.fieldId);
    const value = values.find((item) => item.entityFieldId === stateField.fieldId);

    if (field.type !== "SELECT") {
      return [stateField.fieldId, normalizedSerializedValue(value, field)];
    }

    const textValue = value?.textValue ?? null;
    const option = textValue
      ? context.stateOptionsByValueByFieldId.get(stateField.fieldId)?.get(textValue) ?? null
      : null;

    return [stateField.fieldId, option ? { optionId: option.id, label: option.label } : null];
  }));
}

function serializeRecordExtraValues(values: Array<{
  booleanValue?: boolean | null;
  dateValue?: Date | null;
  decimalValue?: Prisma.Decimal | null;
  entityFieldId: string;
  integerValue?: number | null;
  jsonValue?: Prisma.JsonValue;
  textValue?: string | null;
}>, context: StateUpdateContext, relations: ExistingStateUpdate["record"]["outgoingRelations"] = []) {
  return Object.fromEntries(context.config.extraFieldIds.map((fieldId) => {
    const field = requireField(context, fieldId);
    const value = values.find((item) => item.entityFieldId === fieldId);

    if (field.type === "RELATION") {
      const selected = relations.filter(relation => relation.sourceFieldId === fieldId).map(relation => ({
        id: relation.targetRecordId, ...(relation.targetRecord ? { displayName: relation.targetRecord.displayName } : {}),
      }));
      return [fieldId, field.multiple || getRelationConfig(field.config).relationKind === "MANY" ? selected : selected[0] ?? null];
    }
    return [fieldId, field.type === "SELECT" ? value?.textValue ?? null : normalizedSerializedValue(value, field)];
  }));
}

function serializeRecordDate(values: Array<{
  dateValue?: Date | null;
  entityFieldId: string;
}>, context: StateUpdateContext) {
  if (!context.config.dateFieldId) {
    return null;
  }

  const dateField = requireField(context, context.config.dateFieldId);
  const value = values.find((item) => item.entityFieldId === context.config.dateFieldId);
  const normalized = normalizedSerializedValue(value, dateField);

  return typeof normalized === "string" ? normalized : null;
}

export function serializeStateFields(context: StateUpdateContext) {
  return context.config.stateFields.map((stateField) => {
    const field = requireField(context, stateField.fieldId);

    return {
      defaultOptionId: stateField.defaultOptionId ?? null,
      field: serializeApiEntityField(field),
      required: Boolean(field.required || parseFieldConfig(field.config).validation.required || stateField.required),
      options: context.stateOptionsByFieldId.get(field.id)?.map((option) => ({
        optionId: option.id,
        label: option.label,
        value: option.value,
      })) ?? [],
    };
  });
}

function hasConfiguredExtras(context: StateUpdateContext) {
  return context.config.extraFieldIds.length > 0;
}

function serializeExtraFields(fields: StateUpdateField[]) {
  return fields.map(serializeApiEntityField);
}

function serializeField(field: StateUpdateField) {
  return {
    id: field.id,
    key: field.key,
    name: field.name,
    required: field.required,
    type: field.type,
  };
}

function workflowMetadata(context: StateUpdateContext) {
  return {
    workflowKey: "state-update",
    ...(context.config.operationIntegrity?{operationIntegrity:context.config.operationIntegrity}:{}),
    ...(context.config.attendanceRepetitionPolicy ? {repetitionPolicy:context.config.attendanceRepetitionPolicy} : {}),
    historyMode: context.config.historyMode,
    uniqueness: context.config.uniqueness,
    subjectFieldId: context.config.subjectFieldId,
    dateFieldId: context.config.dateFieldId ?? null,
  };
}

function workflowValueFieldIds(config: StateUpdateWorkflowConfig) {
  return [
    ...config.stateFields.map((field) => field.fieldId),
    ...config.extraFieldIds,
    ...(config.uniqueness.mode === "subject-date-fields" ? config.uniqueness.fieldIds ?? [] : []),
    ...(config.dateFieldId ? [config.dateFieldId] : []),
    ...(config.captureTime ? [config.captureTime.fieldId] : []),
  ];
}

function stateUpdateValueValidationFields(context: StateUpdateContext, creating = false) {
  const stateRequiredByFieldId = new Map(
    context.config.stateFields.map((field) => [field.fieldId, field.required]),
  );
  const valueFieldIds = new Set(workflowValueFieldIds(context.config));

  return context.targetEntityType.fields
    .filter((field) => valueFieldIds.has(field.id) || creating && (field.required || parseFieldConfig(field.config).validation.required) && parseFieldConfig(field.config).defaultValue !== undefined)
    .map((field) => stateRequiredByFieldId.has(field.id)
      ? { ...field, required: Boolean(field.required || parseFieldConfig(field.config).validation.required || stateRequiredByFieldId.get(field.id)),
          config: {...parseFieldConfig(field.config), validation:{...parseFieldConfig(field.config).validation, required:Boolean(field.required || parseFieldConfig(field.config).validation.required || stateRequiredByFieldId.get(field.id))}} }
      : field.id === context.config.captureTime?.fieldId ? { ...field, required: false, config: null } : field);
}

function fallbackDisplayName(subjectDisplayName: string, date?: Date) {
  return date ? `${subjectDisplayName} · ${dateOnlyInputValue(date).split("-").reverse().join("-")}` : subjectDisplayName;
}

function requireField(context: StateUpdateContext, fieldId: string) {
  const field = context.targetEntityType.fields.find((item) => item.id === fieldId);
  if (!field) {
    throw new StateUpdateInputError("UNKNOWN_FIELD", `El campo ${fieldId} no existe.`);
  }
  return field;
}

async function writeEntityValues(
  tx: Prisma.TransactionClient,
  recordId: string,
  values: SerializedFieldValue[],
) {
  const nonEmptyValues = values.filter((value) => !isEmptySerializedValue(value));

  if (nonEmptyValues.length === 0) {
    return;
  }

  await tx.entityValue.createMany({
    data: nonEmptyValues.map((value) => ({
      booleanValue: value.booleanValue ?? null,
      dateValue: value.dateValue ?? null,
      decimalValue: value.decimalValue ?? null,
      entityFieldId: value.fieldId,
      entityRecordId: recordId,
      integerValue: value.integerValue ?? null,
      jsonValue: value.jsonValue ?? Prisma.JsonNull,
      textValue: value.textValue ?? null,
    })),
  });
}

async function registerStateUpdateIdempotency({
  appId,
  appViewId,
  body,
  contractId,
  targetEntityTypeId,
  timing,
  userId,
  transaction,
}: {
  appId: string;
  appViewId: string;
  body: StateUpdateInput;
  contractId: string;
  targetEntityTypeId: string;
  timing?: StateUpdateWorkflowTiming;
  userId: string;
  transaction: Prisma.TransactionClient;
}) {
  if (!body.clientRequestId) {
    return { key: null, ok: true as const, replay: false as const };
  }

  const operation = stateUpdateIdempotencyOperation({ appViewId, contractId });
  const requestHash = canonicalStateUpdateRequestHash({
    appViewId,
    body,
    contractId,
    userId,
  });

  const key = {
    operation,
    requestHash,
  };

  timing?.mark("idempotency_reserve_start");
  await transaction.apiIdempotencyKey.create({ data: { clientRequestId: body.clientRequestId, contractId, entityTypeId: targetEntityTypeId, externalAppId: appId, operation, requestHash } });
  timing?.mark("idempotency_reserve");
  return { key, ok: true as const, replay: false as const };
}

function stateUpdateIdempotencyOperation({
  appViewId,
  contractId,
}: {
  appViewId: string;
  contractId: string;
}) {
  return `workflow:state-update:${contractId}:${appViewId}`;
}

function canonicalStateUpdateRequestHash({
  appViewId,
  body,
  contractId,
  userId,
}: {
  appViewId: string;
  body: StateUpdateInput;
  contractId: string;
  userId: string;
}) {
  return stableRecordRequestHash({
    appViewId,
    contractId,
    ...(body.independentOperation?{independentOperation:body.independentOperation}:{}),
    ...(body.identity ? { identity: { ...body.identity, values: JSON.parse(identityContextKey(body.identity.values)) } } : {}),
    ...(body.writeCommand ? {writeCommand: body.writeCommand} : {}),
    ...(body.schedule ? {schedule: body.schedule} : {}),
    ...(body.operationalDay !== undefined ? {operationalDay:body.operationalDay}:{}),
    ...(body.captureTime !== undefined ? {captureTime:body.captureTime} : {}),
    ...(body.eventOccurredAt !== undefined ? {eventOccurredAt:body.eventOccurredAt} : {}),
    ...(body.repetitionPolicy !== undefined && body.repetitionPolicy !== "ONE_PER_DAY" ? {repetitionPolicy:body.repetitionPolicy} : {}),
    ...(body.repetitionAcknowledged ? {repetitionAcknowledged:true} : {}),
    ...(body.targetRecordId ? {targetRecordId:body.targetRecordId} : {}),
    date: body.dateValue ?? null,
    expectedUpdatedAt: body.expectedUpdatedAt ?? null,
    extraValues: Object.fromEntries(Object.entries(body.extraValues).sort(([left], [right]) => left.localeCompare(right))),
    overwrite: body.overwrite,
    states: Object.fromEntries(Object.entries(body.states).sort(([left], [right]) => left.localeCompare(right))),
    subjectRecordId: body.subjectRecordId,
    userId,
  });
}

async function resolveStateUpdateIdempotencyReplay({
  appId,
  clientRequestId,
  operation,
  requestHash,
  timing,
  independentFact=false,
}: {
  appId: string;
  clientRequestId: string;
  operation: string;
  requestHash: string;
  timing?: StateUpdateWorkflowTiming;
  independentFact?:boolean;
}) {
  timing?.mark("idempotency_replay_read_start");
  const firstRead = await readStateUpdateIdempotency({
    appId,
    clientRequestId,
    operation,
  });
  timing?.mark("idempotency_replay_read");

  if (!firstRead) {
    return {
      ok: false as const,
      response: internalError("No se pudo resolver la idempotencia.", "IDEMPOTENCY_RESOLUTION_FAILED"),
    };
  }

  if (firstRead.requestHash !== requestHash) {
    return {
      ok: false as const,
      response: conflict("clientRequestId ya fue usado con otro payload.", "IDEMPOTENCY_KEY_REUSED"),
    };
  }

  const existing = firstRead.responseBody
    ? firstRead
    : await waitForStateUpdateIdempotencyResult({
        appId,
        clientRequestId,
        operation,
        timing,
      });

  if (!existing) {
    return {
      ok: false as const,
      response: internalError("No se pudo resolver la idempotencia.", "IDEMPOTENCY_RESOLUTION_FAILED"),
    };
  }

  if (!isStateUpdateReplayData(existing.responseBody)) {
    return {
      ok: false as const,
      response: conflict(
        "La llave idempotente existe pero no tiene resultado replayable.",
        "IDEMPOTENCY_RESULT_UNAVAILABLE",
      ),
    };
  }

  const review=unverifiedIndependentReplay(independentFact,clientRequestId,existing.responseBody);if(review)return {ok:false as const,response:review};

  return {
    ok: true as const,
    data: existing.responseBody as { appView: StateUpdateContext["appView"]; result: StateUpdateResult },
  };
}

async function readStateUpdateIdempotency({
  appId,
  clientRequestId,
  operation,
}: {
  appId: string;
  clientRequestId: string;
  operation: string;
}) {
  return prisma.apiIdempotencyKey.findUnique({
    select: { requestHash: true, responseBody: true },
    where: {
      externalAppId_operation_clientRequestId: {
        clientRequestId,
        externalAppId: appId,
        operation,
      },
    },
  });
}

async function waitForStateUpdateIdempotencyResult({
  appId,
  clientRequestId,
  operation,
  timing,
}: {
  appId: string;
  clientRequestId: string;
  operation: string;
  timing?: StateUpdateWorkflowTiming;
}) {
  timing?.mark("idempotency_wait_start");
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const existing = await readStateUpdateIdempotency({ appId, clientRequestId, operation });

    if (!existing || existing.responseBody || attempt === 11) {
      timing?.mark(`idempotency_wait_attempt_${attempt + 1}`);
      timing?.mark("idempotency_wait");
      return existing;
    }

    await sleep(50);
  }

  timing?.mark("idempotency_wait");
  return null;
}

async function persistStateUpdateResultIfNeeded({
  appId,
  context,
  idempotencyKey,
  input,
  result,
  timing,
}: {
  appId: string;
  context: StateUpdateContext;
  idempotencyKey: StateUpdateIdempotencyKey | null;
  input: StateUpdateInput;
  result: StateUpdateResult;
  timing?: StateUpdateWorkflowTiming;
}) {
  if (context.config.captureTime && result.result !== "ERROR" && result.result !== "CONFLICT") {
    const values = await (context.transaction ?? prisma).entityValue.findMany({where:{entityRecordId:result.recordId,entityFieldId:context.config.captureTime.fieldId},select:{entityFieldId:true,dateValue:true}});
    Object.assign(result,captureTimeRead(context.config,values));
  }
  if (input.writeCommand && result.result !== "ERROR") result.writeCommand = input.writeCommand;
  if (!input.clientRequestId || !idempotencyKey) return;

  timing?.mark("idempotency_finalize_start");
  await (context.transaction ?? prisma).apiIdempotencyKey.update({
    data: stateUpdateIdempotencyResultData({
      context,
      entityRecordId: stateUpdateResultRecordId(result),
      result,
    }),
    where: {
      externalAppId_operation_clientRequestId: {
        clientRequestId: input.clientRequestId,
        externalAppId: appId,
        operation: idempotencyKey.operation,
      },
    },
  });
  timing?.mark("idempotency_finalize");
}

async function persistStateUpdateResultInTransaction(
  tx: Prisma.TransactionClient,
  {
    appId,
    context,
    entityRecordId,
    idempotencyKey,
    input,
    result,
  }: {
    appId: string;
    context: StateUpdateContext;
    entityRecordId: string | null;
    idempotencyKey: StateUpdateIdempotencyKey | null;
    input: StateUpdateInput;
    result: StateUpdateResult;
  },
) {
  if (context.config.captureTime && result.result !== "ERROR" && result.result !== "CONFLICT") {
    const values = await tx.entityValue.findMany({where:{entityRecordId:result.recordId,entityFieldId:context.config.captureTime.fieldId},select:{entityFieldId:true,dateValue:true}});
    Object.assign(result,captureTimeRead(context.config,values));
  }
  if (input.writeCommand && result.result !== "ERROR") result.writeCommand = input.writeCommand;
  if (!input.clientRequestId || !idempotencyKey) return;

  await tx.apiIdempotencyKey.update({
    data: stateUpdateIdempotencyResultData({ context, entityRecordId, result }),
    where: {
      externalAppId_operation_clientRequestId: {
        clientRequestId: input.clientRequestId,
        externalAppId: appId,
        operation: idempotencyKey.operation,
      },
    },
  });
}

function stateUpdateIdempotencyResultData({
  context,
  entityRecordId,
  result,
}: {
  context: StateUpdateContext;
  entityRecordId: string | null;
  result: StateUpdateResult;
}) {
  return {
    completedAt: new Date(),
    entityRecordId,
    responseBody: stateUpdateResponseData(context, result) as Prisma.InputJsonValue,
  };
}

function stateUpdateResponseData(context: StateUpdateContext, result: StateUpdateResult) {
  if(context.independentIntent && result.result!=="ERROR") result.operationReceipt={version:1,clientRequestId:context.independentIntent.clientRequestId,semantics:"FACT",kind:context.independentIntent.original.expectedUpdatedAt?"UPDATE":"CREATE",outcome:result.result==="CONFLICT"?"CONFLICT":"ACCEPTED",policyKey:context.independentIntent.policyKey};
  return {
    ...(context.independentIntent?{independentIntent:context.independentIntent}:{}),
    appView: context.appView,
    ...(context.composite?.identity ? { identity: context.composite.identity } : {}),
    result,
  };
}

function stateUpdateResultRecordId(result: StateUpdateResult) {
  if (result.result === "CREATED" || result.result === "UPDATED" || result.result === "UNCHANGED") {
    return result.recordId;
  }

  if (result.result === "CONFLICT") {
    return result.existing.recordId;
  }

  return null;
}

/** Historical state convergence never becomes proof of an independent fact. Keep the old receipt immutable. */
function unverifiedIndependentReplay(fact:boolean,key:string,value:Prisma.JsonValue|null){
 if(!fact||!isJsonObject(value)||!isJsonObject(value.result)||value.result.result!=="UNCHANGED")return null;
 const proof=value.result.operationReceipt;
 if(isJsonObject(proof)&&proof.version===1&&proof.semantics==="FACT"&&proof.clientRequestId===key)return null;
 return conflict("El recibo histórico no demuestra la ejecución de tu intención independiente. Se conserva para revisión; no se creó otra operación.","OPERATION_PROVENANCE_REVIEW_REQUIRED");
}

function isStateUpdateReplayData(value: Prisma.JsonValue | null) {
  if (!isJsonObject(value)) return false;
  if (!isJsonObject(value.appView)) return false;
  if (!isNonEmptyString(value.appView.id) || !isNonEmptyString(value.appView.name) || !isNonEmptyString(value.appView.slug)) {
    return false;
  }
  if (!isJsonObject(value.result)) return false;

  const result = value.result;

  if (!isNonEmptyString(result.subjectRecordId) || !isNonEmptyString(result.result)) {
    return false;
  }

  if (result.result === "CREATED" || result.result === "UPDATED" || result.result === "UNCHANGED") {
    return isNonEmptyString(result.recordId) && isIsoDateTimeString(result.updatedAt);
  }

  if (result.result === "CONFLICT") {
    return (
      Array.isArray(result.differences) &&
      isJsonObject(result.existing) &&
      isNonEmptyString(result.existing.recordId) &&
      isIsoDateTimeString(result.existing.updatedAt) &&
      isJsonObject(result.requested) &&
      isJsonObject(result.requested.states)
    );
  }

  if (result.result === "ERROR") {
    return isNonEmptyString(result.code) && isNonEmptyString(result.message);
  }

  return false;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isJsonObject(value: unknown): value is Record<string, Prisma.JsonValue> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isIsoDateTimeString(value: unknown): value is string {
  if (!isNonEmptyString(value)) return false;
  const timestamp = Date.parse(value);

  return !Number.isNaN(timestamp) && new Date(timestamp).toISOString() === value;
}

function isIdempotencyConflict(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    Array.isArray(error.meta?.target) &&
    error.meta.target.includes("externalAppId") &&
    error.meta.target.includes("clientRequestId")
  );
}

function writeError(code: string, message: string, details?: unknown) {
  return { ok: false as const, response: badRequest(message, code, details) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

class StateUpdateInputError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "StateUpdateInputError";
    this.code = code;
  }
}

const stateUpdateStateFieldTypes = new Set<EntityFieldType>([
  "TEXT",
  "INTEGER",
  "DECIMAL",
  "MONEY",
  "BOOLEAN",
  "DATE",
  "SELECT",
]);

const stateUpdateExtraFieldTypes = new Set<EntityFieldType>([
  "TEXT",
  "TEXTAREA",
  "INTEGER",
  "DECIMAL",
  "MONEY",
  "BOOLEAN",
  "DATE",
  "TIME",
  "DATETIME",
  "SELECT",
  "MULTISELECT",
  "RELATION",
]);

export function mapStateUpdateException(
  error: unknown,
  diagnostics?: {
    context: StateUpdateContext;
    input: StateUpdateInput;
  },
) {
  if (error instanceof ScheduleError) return writeError(error.code,error.message);

  if (error instanceof StateUpdateInputError) {
    return writeError(error.code, error.message);
  }

  if (error instanceof WorkflowWritePolicyError) return writeError(error.code,error.message);

  if (error instanceof FieldValidationError) {
    return writeError(
      "INVALID_FIELD_VALUE",
      "Uno o más campos tienen valores inválidos.",
      diagnostics ? buildStateUpdateFieldErrorDetails(error, diagnostics) : undefined,
    );
  }

  if (error instanceof Error && error.name === "UserFacingError") {
    return writeError("INVALID_RELATION", error.message);
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return writeError("UNIQUE_CONSTRAINT", "Existe otro registro con un valor único igual.");
  }

  return { ok: false as const, response: internalError("No fue posible guardar el workflow.", "STATE_UPDATE_FAILED") };
}

function buildStateUpdateFieldErrorDetails(
  error: FieldValidationError,
  {
    context,
    input,
  }: {
    context: StateUpdateContext;
    input: StateUpdateInput;
  },
) {
  const fieldsById = new Map(context.targetEntityType.fields.map((field) => [field.id, field]));

  return {
    entityTypeId: context.targetEntityType.id,
    fields: Object.entries(error.fieldErrors).map(([fieldId, messages]) => {
      const field = fieldsById.get(fieldId);

      return {
        expectedType: expectedStateUpdateValueType(field),
        expectedValues: expectedStateUpdateFieldValues(field),
        fieldId,
        fieldLabel: field?.name ?? null,
        fieldType: field?.type ?? null,
        messages,
        rejectedValue: rejectedStateUpdateFieldValue(fieldId, input),
        source: stateUpdateFieldValueSource(fieldId, context),
      };
    }),
  };
}

function expectedStateUpdateValueType(field: StateUpdateField | undefined) {
  if (!field) {
    return "UNKNOWN";
  }

  if (field.type === "SELECT") {
    return "FIELD_OPTION_VALUE";
  }

  if (field.type === "MULTISELECT") {
    return "FIELD_OPTION_VALUES";
  }

  return field.type;
}

function expectedStateUpdateFieldValues(field: StateUpdateField | undefined) {
  if (!field || (field.type !== "SELECT" && field.type !== "MULTISELECT")) {
    return undefined;
  }

  return field.options
    .filter((option) => option.isActive !== false)
    .map((option) => option.value);
}

function rejectedStateUpdateFieldValue(fieldId: string, input: StateUpdateInput) {
  if (Object.prototype.hasOwnProperty.call(input.extraValues, fieldId)) {
    return sanitizeStateUpdateDiagnosticValue(input.extraValues[fieldId]);
  }

  if (Object.prototype.hasOwnProperty.call(input.states, fieldId)) {
    return sanitizeStateUpdateDiagnosticValue(input.states[fieldId]);
  }

  return undefined;
}

function stateUpdateFieldValueSource(fieldId: string, context: StateUpdateContext) {
  if (fieldId === context.config.subjectFieldId) {
    return "subject";
  }

  if (fieldId === context.config.dateFieldId) {
    return "date";
  }

  if (context.config.stateFields.some((field) => field.fieldId === fieldId)) {
    return "state";
  }

  if (context.config.extraFieldIds.includes(fieldId)) {
    return "extra";
  }

  return "unknown";
}

function sanitizeStateUpdateDiagnosticValue(value: unknown): unknown {
  if (value === null || value === undefined || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeStateUpdateDiagnosticValue(item));
  }

  return "[object]";
}

function scheduleRecordMetadata(context: StateUpdateContext, record: {scheduleApplication?: Prisma.JsonValue | null}) {
  return context.schedulePolicy ? {scheduleApplication:(record.scheduleApplication ?? {kind:"legacy"}) as ScheduleApplication} : {};
}

function compositeComparisonSql(context: StateUpdateContext, search?: string, searchFieldId?: string) {
  if(!search)return null;
  const metadata=workflowSearchMetadata(context.sourceEntityType.fields,context.sourceEntityType.id,"state-update",search,searchFieldId);
  if(!usesWorkflowSearchComparison(metadata,searchFieldId))return null;
  const ids=context.composite?.recordIds??[];
  return Prisma.sql`FROM "EntityRecord" record WHERE record."entityTypeId"=${context.targetEntityType.id} AND ${ids.length?Prisma.sql`record."id" IN (${Prisma.join(ids)})`:Prisma.sql`FALSE`} AND EXISTS(SELECT 1 FROM "EntityRelation" subject_relation JOIN "EntityRecord" subject_record ON subject_record."id"=subject_relation."targetRecordId" WHERE subject_relation."sourceRecordId"=record."id" AND subject_relation."sourceFieldId"=${context.config.subjectFieldId} AND subject_record."entityTypeId"=${context.sourceEntityType.id} AND ${workflowSearchPredicate(metadata,search,searchFieldId)})`;
}

/** Same intention key, separate command namespace: a decision is not another delivery request. */
export function independentResolutionOperation(contractId:string,appViewId:string){return `workflow:state-update-resolution:${contractId}:${appViewId}`;}
export async function listIndependentOperations(args:{appId:string;appViewId:string;contractId:string;userId:string;cursor?:string}){
  const loaded=await getStateUpdateWorkflowContext(args);if(!loaded.ok)return loaded;
  const rows=await prisma.apiIdempotencyKey.findMany({where:{externalAppId:args.appId,contractId:args.contractId,entityTypeId:loaded.context.targetEntityType.id,
    operation:stateUpdateIdempotencyOperation(args),completedAt:{not:null},responseBody:{path:["independentIntent","operatorUserId"],equals:args.userId}},
    orderBy:{id:"asc"},take:101,...(args.cursor?{cursor:{id:args.cursor},skip:1}:{})});
  const selected=rows.slice(0,100),decisions=await prisma.apiIdempotencyKey.findMany({where:{externalAppId:args.appId,contractId:args.contractId,
    entityTypeId:loaded.context.targetEntityType.id,operation:independentResolutionOperation(args.contractId,args.appViewId),clientRequestId:{in:selected.map(row=>row.clientRequestId)},completedAt:{not:null}}});
  const rejections=await prisma.apiIdempotencyKey.findMany({where:{externalAppId:args.appId,contractId:args.contractId,entityTypeId:loaded.context.targetEntityType.id,operation:{startsWith:`workflow:state-update-resolution-rejection:${args.contractId}:${args.appViewId}:`},clientRequestId:{in:selected.map(row=>row.clientRequestId)},completedAt:{not:null}}});
  const byKey=new Map(decisions.map(row=>[row.clientRequestId,row.responseBody]));
  return {ok:true as const,data:{version:1,items:selected.flatMap(row=>{
    const body=row.responseBody as unknown as {independentIntent?:StateUpdateContext["independentIntent"];result?:StateUpdateResult};
    if(body.independentIntent?.version!==1||body.independentIntent.operatorUserId!==args.userId||body.independentIntent.clientRequestId!==row.clientRequestId)return [];
    return [{clientRequestId:row.clientRequestId,intent:body.independentIntent,result:body.result,resolution:byKey.get(row.clientRequestId)??null,rejectedResolutions:rejections.filter(attempt=>attempt.clientRequestId===row.clientRequestId).map(attempt=>attempt.responseBody)}];
  }),nextCursor:rows.length>100?selected.at(-1)!.id:null}};
}

export async function resolveIndependentOperation(args:{appId:string;appViewId:string;contractId:string;userId:string;body:unknown}){
  const loaded=await getStateUpdateWorkflowContext(args);if(!loaded.ok)return loaded;
  const raw=args.body;
  if(!isRecord(raw)||raw.version!==1||typeof raw.clientRequestId!=="string"||!raw.clientRequestId.trim()||!["CONFIRM_ADDITIONAL","DISCARD"].includes(String(raw.action))||typeof raw.expectedRecordId!=="string"||typeof raw.expectedUpdatedAt!=="string"||typeof raw.policyKey!=="string")return writeError("INVALID_OPERATION_RESOLUTION","Revisa la resolución de tu operación.");
  const key=raw.clientRequestId,action=raw.action as "CONFIRM_ADDITIONAL"|"DISCARD",operation=independentResolutionOperation(args.contractId,args.appViewId);
  const requestHash=stableRecordRequestHash({userId:args.userId,contractId:args.contractId,appViewId:args.appViewId,clientRequestId:key,action,expectedRecordId:raw.expectedRecordId,expectedUpdatedAt:raw.expectedUpdatedAt,policyKey:raw.policyKey});
  try { return await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${args.appId+":"+operation+":"+key},0))::text`;
    const where={externalAppId_operation_clientRequestId:{externalAppId:args.appId,operation,clientRequestId:key}};
    const prior=await tx.apiIdempotencyKey.findUnique({where});
    if(prior){
      const proof=prior.responseBody as Record<string,Prisma.JsonValue>|null;
      if(proof&&proof.resolverUserId!==args.userId)return {ok:false as const,response:forbidden("No puedes resolver esta intención.","OPERATION_INTENTION_NOT_OWNED")};
      if(!prior.completedAt||!proof||proof.intentRequestId!==key||prior.contractId!==args.contractId||prior.entityTypeId!==loaded.context.targetEntityType.id)return {ok:false as const,response:conflict("No se pudo acreditar la resolución anterior. La intención se conserva.","OPERATION_RESOLUTION_UNVERIFIED")};
      if(prior.requestHash!==requestHash){
        const original=await tx.apiIdempotencyKey.findUnique({where:{externalAppId_operation_clientRequestId:{externalAppId:args.appId,operation:stateUpdateIdempotencyOperation(args),clientRequestId:key}}});
        const received=original?.responseBody as unknown as {independentIntent?:{operatorUserId:string};result?:StateUpdateResult}|null;
        const independentConflict=received?.independentIntent?.operatorUserId===args.userId&&received.result?.result==="CONFLICT"?received.result:undefined;
        await tx.apiIdempotencyKey.createMany({skipDuplicates:true,data:[{externalAppId:args.appId,operation:`workflow:state-update-resolution-rejection:${args.contractId}:${args.appViewId}:${requestHash}`,clientRequestId:key,requestHash,contractId:args.contractId,entityTypeId:loaded.context.targetEntityType.id,completedAt:new Date(),responseBody:{version:1,intentRequestId:key,operatorUserId:args.userId,receivedAt:new Date().toISOString(),action,expectedRecordId:raw.expectedRecordId,expectedUpdatedAt:raw.expectedUpdatedAt,policyKey:raw.policyKey,outcome:"REJECTED",acceptedAction:proof.action,code:"OPERATION_RESOLUTION_ALREADY_RECORDED"} as Prisma.InputJsonValue}]});
        return {ok:false as const,response:conflict("Esta intención ya fue resuelta en otra sesión. Tu decisión distinta se conserva y no se aplicó.","OPERATION_RESOLUTION_ALREADY_RECORDED",{resolution:proof,...(independentConflict?{independentConflict}: {})})};
      }
      return {ok:true as const,data:proof};}
    const original=await tx.apiIdempotencyKey.findUnique({where:{externalAppId_operation_clientRequestId:{externalAppId:args.appId,operation:stateUpdateIdempotencyOperation(args),clientRequestId:key}}});
    const stored=original?.responseBody as unknown as {independentIntent?:NonNullable<StateUpdateContext["independentIntent"]>;result?:StateUpdateResult}|null;
    const intent=stored?.independentIntent,conflicted=stored?.result;
    if(!original||original.contractId!==args.contractId||original.entityTypeId!==loaded.context.targetEntityType.id||!original.completedAt||intent?.version!==1||intent.operatorUserId!==args.userId||intent.clientRequestId!==key)return {ok:false as const,response:forbidden("No puedes resolver esta intención.","OPERATION_INTENTION_NOT_OWNED")};
    if(conflicted?.result!=="CONFLICT"||conflicted.conflictReason!=="INDEPENDENT_OPERATION"||intent.original.expectedUpdatedAt||intent.original.targetRecordId||intent.original.overwrite)return {ok:false as const,response:conflict("Esta intención no acredita un conflicto de una operación independiente.","OPERATION_CONFLICT_REQUIRED")};
    if(raw.expectedRecordId!==conflicted.existing.recordId||raw.policyKey!==intent.policyKey)return {ok:false as const,response:conflict("La resolución no corresponde al conflicto seleccionado.","OPERATION_CONFLICT_IDENTITY_CHANGED")};
    await tx.$queryRaw`SELECT id FROM "AppView" WHERE id=${args.appViewId} AND "contractId"=${args.contractId} FOR SHARE`;
    const fresh=await tx.appView.findFirst({where:{id:args.appViewId,contractId:args.contractId,active:true}});
    const config=fresh?normalizeStateUpdateCompatibleConfig(parseAppViewConfig(fresh)):null;
    if(!config)return writeError("OPERATION_VIEW_UNAVAILABLE","La experiencia no está disponible. Tu intención se conserva.");
    const decidedAt=new Date().toISOString();
    let result:StateUpdateResult|{result:"DISCARDED";subjectRecordId:string}={result:"DISCARDED",subjectRecordId:String(intent.original.subjectRecordId)};
    if(action==="CONFIRM_ADDITIONAL"){
      if(!isOperationalFact(config)||config.operationIntegrity?.allowAdditionalResolution!==true||!operationPoliciesEqual(operationPolicyKey(config),intent.policyKey))return {ok:false as const,response:conflict("La configuración no permite confirmar esta excepción. Se conserva tu intención.","OPERATION_EXCEPTION_NOT_ALLOWED")};
      const parsed=parseStateUpdateBody({...intent.original,date:intent.original.dateValue},config,loaded.context.schedulePolicy);if(!parsed.ok)return parsed;
      const input=parsed.body,context={...loaded.context,config,transaction:tx};
      if(input.identity){const prepared=await prepareCompositeRead(context,input.identity,input.dateValue);if(!prepared.ok)return prepared;const slot=await claimReport(tx,context.composite!.definition,input.subjectRecordId,input.dateValue!,input.identity);if(slot.recordId!==raw.expectedRecordId)return {ok:false as const,response:conflict("Cambió el registro original. Revisa el conflicto.","OPERATION_BASE_CHANGED")};}
      const outcome=await withStateUpdateWriteIdentity(context,input,args.contractId,async scoped=>{
        const existing=await tx.entityRecord.findFirst({where:{id:raw.expectedRecordId as string,entityTypeId:context.targetEntityType.id},select:{id:true,updatedAt:true,outgoingRelations:{select:{sourceFieldId:true,targetRecordId:true}}}});
        if(!existing||existing.updatedAt.toISOString()!==raw.expectedUpdatedAt||!existing.outgoingRelations.some(r=>r.sourceFieldId===config.subjectFieldId&&r.targetRecordId===input.subjectRecordId)){
          const current=existing?await findExistingStateUpdates({context:scoped,date:input.date,subjectRecordIds:[input.subjectRecordId],recordId:existing.id}):[];
          const review=current[0]?conflictResult({context:scoped,conflictReason:"INDEPENDENT_OPERATION",differences:[],existing:current[0],input}):null;
          if(review)review.operationReceipt={version:1,clientRequestId:key,semantics:"FACT",kind:"CREATE",outcome:"CONFLICT",policyKey:intent.policyKey};
          return {ok:false as const,response:conflict("El registro original cambió. Revisa sus datos antes de decidir de nuevo; tu captura se conserva.","OPERATION_BASE_CHANGED",review?{independentConflict:review}:undefined)};
        }
        await authorizeWorkflowWrite(tx,config,args.appViewId,input);verifyOperationalDay(config,input);assertCaptureCommand(config,input);
        const subject=await tx.entityRecord.findFirst({where:{id:input.subjectRecordId,entityTypeId:context.sourceEntityType.id},select:{id:true,displayName:true}});if(!subject)return writeError("OPERATION_SUBJECT_UNAVAILABLE","La persona o entidad ya no está disponible.");
        const requested=await resolveRequestedStates({context:scoped,input});if(!requested.ok)return writeError(requested.result.code,requested.result.message);
        const record=await createStateUpdateRecord({appId:args.appId,context:{...scoped,independentException:{intentRequestId:key,existingRecordId:existing.id,resolvedBy:args.userId,resolvedAt:decidedAt}},contractId:args.contractId,idempotencyKey:null,input,requestedStates:requested.states,subject,userId:intent.operatorUserId});
        const result:StateUpdateResult={result:"CREATED",recordId:record.id,updatedAt:record.updatedAt.toISOString(),subjectRecordId:input.subjectRecordId,operationReceipt:{version:1,clientRequestId:key,semantics:"FACT",kind:"CREATE",outcome:"ACCEPTED",policyKey:intent.policyKey}};
        if(config.captureTime){const values=await tx.entityValue.findMany({where:{entityRecordId:record.id,entityFieldId:config.captureTime.fieldId},select:{entityFieldId:true,dateValue:true}});Object.assign(result,captureTimeRead(config,values));}
        if(input.writeCommand)result.writeCommand=input.writeCommand;
        return {ok:true as const,result};
      });
      if(!outcome.ok)return outcome;result=outcome.result;
    }
    const data={version:1,appView:loaded.context.appView,intentRequestId:key,action,resolverUserId:args.userId,resolvedAt:decidedAt,originalRecordId:raw.expectedRecordId,result};
    await tx.apiIdempotencyKey.create({data:{externalAppId:args.appId,operation,clientRequestId:key,requestHash,contractId:args.contractId,entityTypeId:loaded.context.targetEntityType.id,entityRecordId:"recordId"in result?result.recordId:undefined,completedAt:new Date(),responseBody:data as Prisma.InputJsonValue}});
    return {ok:true as const,data};
  },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
  } catch (error) { return mapStateUpdateException(error); }
}
