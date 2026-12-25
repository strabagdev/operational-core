import {isOperationalFact} from "./operation-integrity";
import { attendanceCreationCommands } from "./attendance-creation-command";
import { operationalDayContract } from "./operational-day-server";
import { captureTimeContract, captureTimeRead } from "./capture-time";
import {attendanceRepetitionPolicy, allowsAttendanceRepetition, type AttendanceRepetitionPolicy} from "./attendance-repetition";
import { releaseRejectedWorkflowClaim, isWorkflowWriteRejectionCode, workflowWriteMetadata, parseWorkflowWriteCommand, WorkflowWritePolicyError, type WorkflowWriteCommand } from "./workflow-write-policy";
import {withSubjectPresentation} from "./subject-presentation-core";
import { workflowSearchMetadata, usesWorkflowSearchComparison, workflowSubjectsSql } from "./workflow-search-comparison";
import { SearchComparisonError } from "./search-comparison";
import { requestedCodeSearchField, codeSearchRecordWhere, WorkflowCodeSearchError } from "./workflow-code-search";
import { Prisma, type EntityFieldType } from "@prisma/client";

import { userCanAccessAppView } from "@/lib/app-view-access";
import { parseAppViewConfig, type AppViewConfig } from "@/lib/app-views";
import { stableRecordRequestHash } from "@/lib/api-record-writes";
import { badRequest, conflict, forbidden, internalError, notFound } from "@/lib/api-response";
import { dateOnlyToUtcDate } from "@/lib/date-only";
import { getRelationConfig } from "@/lib/field-validation";
import { prisma } from "@/lib/prisma";
import {
  attendanceStateUpdateConfig,
  getStateUpdateContextForConfig,
  mapStateUpdateException,
  saveStateUpdateEntry,
  type StateUpdateResult,
} from "@/lib/state-update-workflow";

export type AttendanceEntryInput = {
  targetRecordId?: string;
  repetitionPolicy?: AttendanceRepetitionPolicy;
  repetitionAcknowledged?: boolean;
  writeCommand?: WorkflowWriteCommand;
  contextValues?: Record<string, string | null>;
  expectedUpdatedAt?: string;
  observation?: string | null;
  overwrite?: boolean;
  personRecordId: string;
  statusOptionId: string;
};
export type AttendanceEntryResult = (
  | {
      personRecordId: string;
      recordId: string;
      result: "CREATED" | "UNCHANGED" | "UPDATED";
    }
  | {
      existing: {
        recordId: string;
        statusLabel: string | null;
        statusOptionId: string | null;
        updatedAt: string;
      };
      personRecordId: string;
      requested: {
        statusLabel: string;
        statusOptionId: string;
      };
      result: "CONFLICT";
    }
  | {
      code: string;
      message: string;
      personRecordId: string;
      result: "ERROR";
    }) & {writeCommand?:WorkflowWriteCommand};

type AttendanceConfig = Extract<AppViewConfig, { type: "WORKFLOW"; workflowKey: "attendance" }>;
type AttendanceField = {
  config: Prisma.JsonValue | null;
  id: string;
  key: string;
  name: string;
  options: Array<{ id: string; isActive: boolean; label: string; sortOrder: number; value: string }>;
  multiple: boolean;
  required: boolean;
  searchable: boolean;
  isActive: boolean;
  sortOrder: number;
  type: EntityFieldType;
};
type AttendanceStatusOption = {
  id: string;
  isDefaultCheckIn: boolean;
  label: string;
  value: string;
};
type AttendanceContext = {
  appView: {
    id: string;
    name: string;
    slug: string;
  };
  config: AttendanceConfig;
  sourceEntityType: {
    fields: AttendanceField[];
    id: string;
    name: string;
  };
  targetEntityType: {
    fields: AttendanceField[];
    id: string;
    name: string;
  };
  contextFields: AttendanceField[];
  statusOptions: AttendanceStatusOption[];
  statusOptionsByValue: Map<string, AttendanceStatusOption>;
};
const attendanceSearchLimit = 20;
const latestAttendanceLimit = 10;

export async function getAttendanceWorkflowDay({
  appId,
  appViewId,
  contractId,
  date,
  personRecordId,
  search,
  searchFieldId,
  searchComparisonVersion,
  daySnapshotVersion, page, pageSize,
  userId,
  operationalDayVersion,
}: {
  appId?: string;
  appViewId: string;
  contractId: string;
  date: string | null;
  personRecordId?: string | null;
  search?: string | null;
  searchFieldId?: string | null;
  searchComparisonVersion?: string | null;
  daySnapshotVersion?: string | null;
  page?: string | null;
  pageSize?: string | null;
  userId: string;
  operationalDayVersion?: string | null;
}) {
  const parsedDate = parseAttendanceDate(date);

  if (!parsedDate.ok) {
    return parsedDate;
  }

  const paged = daySnapshotVersion !== undefined && daySnapshotVersion !== null;
  const pageNumber = Number(page ?? 1), size = Number(pageSize ?? 100);
  if ((paged && (daySnapshotVersion !== "1" || !/^[1-9]\d*$/.test(page ?? "1") || !/^[1-9]\d*$/.test(pageSize ?? "100") ||
      !Number.isSafeInteger(pageNumber) || !Number.isSafeInteger(size) || size > 100 || !Number.isSafeInteger((pageNumber-1)*size) ||
      !!search?.trim() || !!personRecordId || searchFieldId != null || searchComparisonVersion != null)) ||
      (!paged && (page != null || pageSize != null))) {
    return {ok:false as const,response:badRequest("La selección paginada del día no es válida.","INVALID_ATTENDANCE_DAY_QUERY")};
  }
  const context = await getAttendanceWorkflowContext({ appViewId, contractId, userId });

  if (!context.ok) {
    return context;
  }

  let codeSearch;
  try { codeSearch = requestedCodeSearchField(context.context.sourceEntityType.fields, context.context.config.codeSearch, searchFieldId); }
  catch (error) { if (error instanceof WorkflowCodeSearchError) return { ok: false as const, response: badRequest(error.message, "INVALID_CODE_SEARCH_FIELD") }; throw error; }
  if (searchFieldId && (!search?.trim() || personRecordId)) return { ok: false as const, response: badRequest("La búsqueda por campo requiere texto y no admite personRecordId.", "INVALID_CODE_SEARCH_QUERY") };

  let searchComparison;
  try {
    if(searchComparisonVersion!==undefined&&searchComparisonVersion!==null&&searchComparisonVersion!=="1")throw new SearchComparisonError("La versión de comparación solicitada no es compatible.");
    searchComparison=workflowSearchMetadata(context.context.sourceEntityType.fields,context.context.sourceEntityType.id,"attendance",search,codeSearch.fieldId,personRecordId);
  } catch(error) { if(error instanceof SearchComparisonError)return {ok:false as const,response:badRequest(error.message,error.code)};throw error; }

  if (context.context.config.operationalCalendar && operationalDayVersion !== "1") return {ok:false as const,response:new Response(JSON.stringify({ok:false,error:{code:"OPERATIONAL_DAY_CLIENT_UPDATE_REQUIRED",message:"Actualiza Opco Client para esta jornada. Tus datos y pendientes se conservan."}}),{status:426,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}})};
  const people = await findAttendancePeople({
    context: context.context,
    personRecordId,
    search,
    searchFieldId: codeSearch.fieldId,
  });
  const attendances = people.length === 0
    ? []
    : await findExistingAttendances({
        config: context.context.config,
        contextFields: context.context.contextFields,
        date: parsedDate.date,
        includeAll: allowsAttendanceRepetition(context.context.config.repetitionPolicy) || isOperationalFact(context.context.config),
        personRecordIds: people.map((person) => person.id),
        statusOptionsByValue: context.context.statusOptionsByValue,
        targetEntityTypeId: context.context.targetEntityType.id,
      });
  const attendanceByPersonId = new Map(
    attendances.filter(attendance => !attendance.exception).map((attendance) => [attendance.personRecordId, attendance]),
  );

  const writeMetadata = await workflowWriteMetadata(context.context.targetEntityType.id, context.context.appView.id);
  const latest = await getLatestAttendanceRecords({
    config: context.context.config,
    contextFields: context.context.contextFields,
    date: parsedDate.date,
    limit: paged ? size : latestAttendanceLimit,
    ...(paged ? {offset:(pageNumber-1)*size} : {}),
    statusOptionsByValue: context.context.statusOptionsByValue,
    targetEntityTypeId: context.context.targetEntityType.id,
  });
  const creationCommands = await attendanceCreationCommands({appId,contractId,appViewId,
    targetEntityTypeId:context.context.targetEntityType.id,date:parsedDate.value},
    [...attendances.map(a=>a.record.id),...latest.map(a=>a.attendanceRecordId)]);
  const creation = (id:string, subject:string|null|undefined) => {
    const proof=creationCommands.get(id);
    return proof && proof.subjectRecordId===subject ? {creationCommand:proof} : {};
  };
  const totalRegistered = await countRegisteredAttendances({config:context.context.config,date:parsedDate.date,targetEntityTypeId:context.context.targetEntityType.id});
  return {
    ok: true as const,
    data: await withSubjectPresentation({
      appView: context.context.appView,
      ...captureTimeContract(context.context.config), ...operationalDayContract(context.context.config),
      ...writeMetadata,
      searchComparison,
      ...(codeSearch.metadata ? { codeSearchField: codeSearch.metadata } : {}),
      ...(codeSearch.fieldId ? { searchFieldId: codeSearch.fieldId } : {}),
      ...(context.context.config.operationIntegrity?{operationIntegrity:context.context.config.operationIntegrity}:{}),
      repetitionPolicy: attendanceRepetitionPolicy(context.context.config.repetitionPolicy),
      contextFields: serializeAttendanceContextFields(context.context.contextFields),
      ...(context.context.config.observationFieldId ? {observationProjection: {version: 1 as const, fieldId: context.context.config.observationFieldId}} : {}),
      daySnapshotCapabilities: {version:1 as const,maxPageSize:100},
      ...(paged ? {daySnapshot:{version:1 as const,page:pageNumber,pageSize:size,total:totalRegistered,totalPages:Math.max(1,Math.ceil(totalRegistered/size)),hasMore:pageNumber*size<totalRegistered}} : {}),
      date: parsedDate.value,
      items: people.map((person) => {
        const attendance = attendanceByPersonId.get(person.id);

        return {
          person,
          dailyRecordCount: attendance?.dailyRecordCount ?? 0,
          attendance: attendance
            ? {
                ...creation(attendance.record.id,person.id),
                ...captureTimeRead(context.context.config,attendance.record.values),
                ...(attendance.eventOccurredAt ? {eventOccurredAt:attendance.eventOccurredAt} : {}),
                observation: attendance.observation,
                contextValues: attendance.contextValues,
                recordId: attendance.record.id,
                statusLabel: attendance.statusOption?.label ?? null,
                statusOptionId: attendance.statusOption?.id ?? null,
                updatedAt: attendance.record.updatedAt.toISOString(),
              }
            : null,
        };
      }),
      ...((allowsAttendanceRepetition(context.context.config.repetitionPolicy) || isOperationalFact(context.context.config)) && personRecordId ? {dailyRecords:attendances.map(a=>({person:people.find(p=>p.id===a.personRecordId)!,attendance:{...creation(a.record.id,a.personRecordId),...captureTimeRead(context.context.config,a.record.values),...(a.eventOccurredAt?{eventOccurredAt:a.eventOccurredAt}:{}),recordId:a.record.id,updatedAt:a.record.updatedAt.toISOString(),statusOptionId:a.statusOption?.id??null,statusLabel:a.statusOption?.label??null,observation:a.observation,contextValues:a.contextValues}}))} : {}),
      latest: latest.map(row=>({...row,...creation(row.attendanceRecordId,row.person?.id)})),
      sourceEntityType: {
        id: context.context.sourceEntityType.id,
        name: context.context.sourceEntityType.name,
      },
      statuses: context.context.statusOptions.map((option) => ({
        isDefaultCheckIn: option.isDefaultCheckIn,
        label: option.label,
        optionId: option.id,
      })),
      statusFieldId: context.context.config.statusFieldId,
      summary: {
        totalRegistered,
        ...(isOperationalFact(context.context.config) && !search?.trim() && !personRecordId
          ? {independentFacts:await independentAttendanceCounts(context.context,parsedDate.date)} : {}),
      },
      targetEntityType: {
        id: context.context.targetEntityType.id,
        name: context.context.targetEntityType.name,
      },
    }, context.context, contractId),
  };
}

export async function saveAttendanceWorkflowDay({
  appId,
  appViewId,
  body,
  contractId,
  userId,
}: {
  appId: string;
  appViewId: string;
  body: unknown;
  contractId: string;
  userId: string;
}) {
  const context = await getAttendanceWorkflowContext({ appViewId, contractId, userId });

  if (!context.ok) {
    return context;
  }

  if (allowsAttendanceRepetition(context.context.config.repetitionPolicy)) return {ok:false as const,response:badRequest("Esta política requiere el comando individual versionado de STATE_UPDATE.","ATTENDANCE_REPETITION_COMMAND_REQUIRED")};
  const parsed = (() => { try { return parseAttendanceSaveBody(body); } catch (error) { if (error instanceof WorkflowWritePolicyError) return {ok:false as const,response:badRequest(error.message,error.code)}; throw error; } })();

  if (!parsed.ok) {
    return parsed;
  }

  const idempotency = await registerAttendanceRequestIdempotency({
    appId,
    appViewId,
    body: parsed.body,
    contractId,
    targetEntityTypeId: context.context.targetEntityType.id,
    userId,
  });

  if (!idempotency.ok) {
    return idempotency;
  }

  if (idempotency.replay) {
    return { ok: true as const, data: idempotency.data };
  }

  const personIds = Array.from(new Set(parsed.body.entries.map((entry) => entry.personRecordId)));
  const people = personIds.length === 0
    ? []
    : await prisma.entityRecord.findMany({
        select: {
          displayName: true,
          id: true,
        },
        where: {
          entityTypeId: context.context.sourceEntityType.id,
          id: { in: personIds },
        },
      });
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const results: AttendanceEntryResult[] = [];
  const stateUpdateContext = await getStateUpdateContextForConfig({
    appView: context.context.appView,
      ...captureTimeContract(context.context.config), ...operationalDayContract(context.context.config),
    config: attendanceStateUpdateConfig(context.context.config),
    contractId,
  });

  if (!stateUpdateContext.ok) {
    return stateUpdateContext;
  }

  for (const entry of parsed.body.entries) {
    const person = peopleById.get(entry.personRecordId);

    if (!person) {
      results.push({
        code: "INVALID_PERSON",
        message: "La persona no pertenece a la entidad fuente configurada.",
        personRecordId: entry.personRecordId,
        result: "ERROR",
      });
      continue;
    }

    const stateUpdateResult = await saveStateUpdateEntry({
      appId,
      context: stateUpdateContext.context,
      contractId,
      idempotencyKey: null,
      input: {
        ...(entry.writeCommand ? {writeCommand: entry.writeCommand} : {}),
        date: parsed.body.date,
        dateValue: parsed.body.dateValue,
        expectedUpdatedAt: entry.expectedUpdatedAt,
        extraValues: attendanceEntryExtraValues({
          config: context.context.config,
          contextFields: context.context.contextFields,
          entry,
        }),
        overwrite: entry.overwrite === true,
        states: { [context.context.config.statusFieldId]: entry.statusOptionId },
        subjectRecordId: entry.personRecordId,
      },
      userId,
    }).catch((error) => mapStateUpdateException(error));

    results.push(mapStateUpdateResultToAttendance({
      personRecordId: entry.personRecordId,
      result: stateUpdateResult.ok
        ? stateUpdateResult.result
        : {
            code: "STATE_UPDATE_FAILED",
            message: "No fue posible guardar la asistencia.",
            result: "ERROR",
          },
      statusFieldId: context.context.config.statusFieldId,
    }));
  }

  const data = {
    appView: context.context.appView,
      ...captureTimeContract(context.context.config), ...operationalDayContract(context.context.config),
    date: parsed.body.dateValue,
    results,
  };

  if (idempotency.key && results.length > 0 && results.every(result => result.result === "ERROR" && isWorkflowWriteRejectionCode(result.code))) {
    await releaseRejectedWorkflowClaim(prisma,appId,contractId,parsed.body.clientRequestId,idempotency.key);
  } else if (idempotency.key) {
    await persistAttendanceIdempotencyResult({
      appId,
      clientRequestId: parsed.body.clientRequestId,
      data,
      entityRecordId: firstAttendanceRecordId(results),
      operation: idempotency.key.operation,
    });
  }

  return {
    ok: true as const,
    data,
  };
}

function mapStateUpdateResultToAttendance({
  personRecordId,
  result,
  statusFieldId,
}: {
  personRecordId: string;
  result: StateUpdateResult | { code: string; message: string; result: "ERROR" };
  statusFieldId: string;
}): AttendanceEntryResult {
  if (result.result === "CREATED" || result.result === "UNCHANGED" || result.result === "UPDATED") {
    return {
      ...(result.writeCommand ? {writeCommand:result.writeCommand} : {}),
      personRecordId,
      recordId: result.recordId,
      result: result.result,
    };
  }

  if (result.result === "CONFLICT") {
    const difference = result.differences.find((item) => item.fieldId === statusFieldId) ?? result.differences[0];

    return {
      existing: {
        recordId: result.existing.recordId,
        statusLabel: difference?.existingLabel ?? null,
        statusOptionId: difference?.existingOptionId ?? null,
        updatedAt: result.existing.updatedAt,
      },
      personRecordId,
      requested: {
        statusLabel: difference?.requestedLabel ?? "",
        statusOptionId: difference?.requestedOptionId ?? "",
      },
      result: "CONFLICT",
    };
  }

  return {
    code: "code" in result && result.code === "INVALID_STATE_OPTION"
      ? "INVALID_STATUS_OPTION"
      : "code" in result ? result.code : "STATE_UPDATE_FAILED",
    message: "message" in result ? result.message : "No fue posible guardar la asistencia.",
    personRecordId,
    result: "ERROR",
  };
}

function serializeAttendanceContextFields(fields: AttendanceField[]) {
  return fields.map((field) => field.type === "RELATION" ? ({
    id: field.id, key: field.key, name: field.name, required: field.required, type: "RELATION" as const,
    multiple: false, config: { relation: getRelationConfig(field.config) },
  }) : ({
    id: field.id,
    key: field.key,
    name: field.name,
    options: field.options
      .filter((option) => option.isActive)
      .map((option) => ({
        label: option.label,
        optionId: option.id,
        order: option.sortOrder,
        value: option.value,
      })),
    required: field.required,
    type: field.type,
  }));
}

function attendanceEntryExtraValues({
  config,
  contextFields,
  entry,
}: {
  config: AttendanceConfig;
  contextFields: AttendanceField[];
  entry: AttendanceEntryInput;
}) {
  const extraValues: Record<string, string | null> = {};

  for (const field of contextFields) {
    if (!entry.contextValues || !(field.id in entry.contextValues)) {
      continue;
    }

    const optionId = entry.contextValues[field.id];

    if (!optionId) {
      extraValues[field.id] = null;
      continue;
    }

    if (field.type === "RELATION") {
      extraValues[field.id] = optionId;
      continue;
    }
    const option = field.options.find((item) => item.id === optionId && item.isActive);
    extraValues[field.id] = option?.value ?? optionId;
  }

  if (config.observationFieldId) {
    extraValues[config.observationFieldId] = entry.observation ?? null;
  }

  return extraValues;
}

function attendanceContextValuesFromRecord(
  values: Array<{ entityFieldId: string; textValue: string | null }>,
  contextFields: AttendanceField[],
  relations: Array<{ sourceFieldId: string; targetRecordId: string; targetRecord?: { id: string; displayName: string } | null }> = [],
) {
  return Object.fromEntries(contextFields.map((field) => {
    if (field.type === "RELATION") {
      const relation = relations.find(item => item.sourceFieldId === field.id);
      return [field.id, relation ? { id: relation.targetRecordId, ...(relation.targetRecord ? { displayName: relation.targetRecord.displayName } : {}) } : null];
    }
    const value = values.find((item) => item.entityFieldId === field.id)?.textValue ?? null;
    const option = value
      ? field.options.find((item) => item.value === value && item.isActive)
      : null;

    return [field.id, option ? { label: option.label, optionId: option.id } : null];
  }));
}

type ExistingAttendance = {
  exception?: boolean;
  eventOccurredAt?: string;
  dailyRecordCount?: number;
  contextValues: Record<string, { label: string; optionId: string } | { id: string; displayName?: string } | null>;
  observation: string | null;
  personRecordId: string;
  record: {
    displayName: string;
    id: string;
    updatedAt: Date;
    values: Array<{
      dateValue: Date | null;
      entityFieldId: string;
      textValue: string | null;
    }>;
  };
  statusOption: AttendanceStatusOption | null;
};

async function findExistingAttendances({
  config,
  contextFields,
  date,
  personRecordIds,
  statusOptionsByValue,
  targetEntityTypeId,
  includeAll = false,
}: {
  config: AttendanceConfig;
  contextFields: AttendanceField[];
  date: Date;
  personRecordIds: string[];
  statusOptionsByValue: Map<string, AttendanceStatusOption>;
  targetEntityTypeId: string;
  includeAll?: boolean;
}): Promise<ExistingAttendance[]> {
  if (personRecordIds.length === 0) {
    return [];
  }

  const records = await prisma.entityRecord.findMany({
    include: {
      ...((allowsAttendanceRepetition(config.repetitionPolicy)||isOperationalFact(config))?{auditEvents:{where:{action:"RECORD_CREATED" as const},select:{metadata:true as const},orderBy:{createdAt:"asc" as const},take:1}}:{}),
      outgoingRelations: {
        select: {
          sourceFieldId: true,
          targetRecordId: true,
          targetRecord: { select: { id: true, displayName: true } },
        },
        where: {
          sourceFieldId: { in: [config.personFieldId, ...contextFields.filter(field => field.type === "RELATION").map(field => field.id)] },
        },
      },
      values: {
        select: {
          dateValue: true,
          entityFieldId: true,
          textValue: true,
        },
        where: {
          entityFieldId: {
            in: [
              config.dateFieldId,
              config.statusFieldId,
              ...(config.captureTime ? [config.captureTime.fieldId] : []),
              ...contextFields.map((field) => field.id),
              ...(config.observationFieldId ? [config.observationFieldId] : []),
            ],
          },
        },
      },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    where: {
      entityTypeId: targetEntityTypeId,
      outgoingRelations: {
        some: {
          sourceFieldId: config.personFieldId,
          targetRecordId: { in: personRecordIds },
        },
      },
      values: {
        some: {
          dateValue: date,
          entityFieldId: config.dateFieldId,
        },
      },
    },
  });
  const counts = new Map<string,number>();
  for (const r of records) { const p=r.outgoingRelations.find(x=>x.sourceFieldId===config.personFieldId)?.targetRecordId; if(p)counts.set(p,(counts.get(p)??0)+1); }
  const firstByPerson = new Map<string, ExistingAttendance>();
  const all: ExistingAttendance[] = [];

  for (const record of records) {
    const personRecordId = record.outgoingRelations.find(relation => relation.sourceFieldId === config.personFieldId)?.targetRecordId;

    if (!personRecordId || (!includeAll && firstByPerson.has(personRecordId))) {
      continue;
    }

    const statusValue = record.values.find((value) => value.entityFieldId === config.statusFieldId)?.textValue;

    const attendance: ExistingAttendance = {
      exception: isIndependentException(record),
      ...((allowsAttendanceRepetition(config.repetitionPolicy)||isOperationalFact(config))?{eventOccurredAt:config.captureTime ? record.values.find(v=>v.entityFieldId===config.captureTime!.fieldId)?.dateValue?.toISOString() : attendanceEventTime(record)}:{}),
      observation: config.observationFieldId
        ? record.values.find((value) => value.entityFieldId === config.observationFieldId)?.textValue ?? null
        : null,
      contextValues: attendanceContextValuesFromRecord(record.values, contextFields, record.outgoingRelations),
      dailyRecordCount: counts.get(personRecordId) ?? 0,
      personRecordId,
      record,
      statusOption: statusValue ? statusOptionsByValue.get(statusValue) ?? null : null,
    };
    all.push(attendance);
    if (!attendance.exception && !firstByPerson.has(personRecordId)) firstByPerson.set(personRecordId, attendance);
  }

  return includeAll ? all : Array.from(firstByPerson.values());
}

async function findAttendancePeople({
  context,
  personRecordId,
  search,
  searchFieldId,
}: {
  context: AttendanceContext;
  personRecordId?: string | null;
  search?: string | null;
  searchFieldId?: string;
}) {
  const normalizedPersonRecordId = personRecordId?.trim();
  const normalizedSearch = search?.trim();

  if (normalizedPersonRecordId) {
    return prisma.entityRecord.findMany({
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      select: {
        displayName: true,
        id: true,
      },
      take: 1,
      where: {
        entityTypeId: context.sourceEntityType.id,
        id: normalizedPersonRecordId,
      },
    });
  }

  if (!normalizedSearch) {
    return [];
  }

  const metadata=workflowSearchMetadata(context.sourceEntityType.fields,context.sourceEntityType.id,"attendance",normalizedSearch,searchFieldId);
  if(usesWorkflowSearchComparison(metadata,searchFieldId))return prisma.$queryRaw<Array<{id:string;displayName:string}>>(workflowSubjectsSql(metadata,normalizedSearch,searchFieldId));

  return prisma.entityRecord.findMany({
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    select: {
      displayName: true,
      id: true,
    },
    take: attendanceSearchLimit,
    where: searchFieldId ? { entityTypeId: context.sourceEntityType.id, ...codeSearchRecordWhere(searchFieldId, normalizedSearch) } : buildAttendancePeopleSearchWhere({
      entityTypeId: context.sourceEntityType.id,
      fields: context.sourceEntityType.fields,
      query: normalizedSearch,
    }),
  });
}

function buildAttendancePeopleSearchWhere({
  entityTypeId,
  fields,
  query,
}: {
  entityTypeId: string;
  fields: AttendanceField[];
  query: string;
}): Prisma.EntityRecordWhereInput {
  const textFieldIds = fields
    .filter((field) => field.searchable && attendanceSearchableTextFieldTypes.has(field.type))
    .map((field) => field.id);
  const selectValueSearches = fields
    .filter((field) => field.searchable && field.type === "SELECT")
    .map((field) => ({
      fieldId: field.id,
      values: field.options
        .filter((option) => optionMatchesSearch(option, query))
        .map((option) => option.value),
    }))
    .filter((item) => item.values.length > 0);
  const orConditions: Prisma.EntityRecordWhereInput[] = [
    {
      displayName: {
        contains: query,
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
            contains: query,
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

  return {
    entityTypeId,
    OR: orConditions,
  };
}

async function countRegisteredAttendances({
  config,
  date,
  targetEntityTypeId,
}: {
  config: AttendanceConfig;
  date: Date;
  targetEntityTypeId: string;
}) {
  return prisma.entityRecord.count({
    where: {
      entityTypeId: targetEntityTypeId,
      values: {
        some: {
          dateValue: date,
          entityFieldId: config.dateFieldId,
        },
      },
    },
  });
}

async function getLatestAttendanceRecords({
  config,
  contextFields,
  date,
  limit,
  offset,
  statusOptionsByValue,
  targetEntityTypeId,
}: {
  config: AttendanceConfig;
  contextFields: AttendanceField[];
  date: Date;
  limit: number;
  offset?: number;
  statusOptionsByValue: Map<string, AttendanceStatusOption>;
  targetEntityTypeId: string;
}) {
  const orderedIds = config.captureTime ? await prisma.$queryRaw<Array<{id:string}>>(Prisma.sql`SELECT r.id FROM "EntityRecord" r LEFT JOIN "EntityValue" capture ON capture."entityRecordId"=r.id AND capture."entityFieldId"=${config.captureTime.fieldId} WHERE r."entityTypeId"=${targetEntityTypeId} AND EXISTS(SELECT 1 FROM "EntityValue" d WHERE d."entityRecordId"=r.id AND d."entityFieldId"=${config.dateFieldId} AND d."dateValue"=${date.toISOString().slice(0,10)}::date) ORDER BY capture."dateValue" DESC NULLS LAST,r.id ASC LIMIT ${limit} OFFSET ${offset??0}`) : undefined;
  const records = await prisma.entityRecord.findMany({
    include: {
      ...((allowsAttendanceRepetition(config.repetitionPolicy)||isOperationalFact(config))?{auditEvents:{where:{action:"RECORD_CREATED" as const},select:{metadata:true as const},orderBy:{createdAt:"asc" as const},take:1}}:{}),
      outgoingRelations: {
        select: {
          sourceFieldId: true,
          targetRecord: {
            select: {
              displayName: true,
              id: true,
            },
          },
          targetRecordId: true,
        },
        where: {
          sourceFieldId: { in: [config.personFieldId, ...contextFields.filter(field => field.type === "RELATION").map(field => field.id)] },
        },
      },
      values: {
        select: {
          entityFieldId: true,
          textValue: true,
          dateValue: true,
        },
        where: {
          entityFieldId: {
            in: [
              config.statusFieldId,
              ...(config.captureTime ? [config.captureTime.fieldId] : []),
              ...(config.observationFieldId ? [config.observationFieldId] : []),
              ...contextFields.map((field) => field.id),
            ],
          },
        },
      },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    ...(orderedIds ? {} : {take:limit}),
    ...(!orderedIds && offset !== undefined ? {skip:offset} : {}),
    where: {
      entityTypeId: targetEntityTypeId,
      ...(orderedIds ? {id:{in:orderedIds.map(r=>r.id)}} : {}),
      values: {
        some: {
          dateValue: date,
          entityFieldId: config.dateFieldId,
        },
      },
    },
  });

  if(orderedIds){const order=new Map(orderedIds.map((r,i)=>[r.id,i]));records.sort((a,b)=>order.get(a.id)!-order.get(b.id)!);}
  return records.map((record) => {
    const statusValue = record.values.find((value) => value.entityFieldId === config.statusFieldId)?.textValue;
    const statusOption = statusValue ? statusOptionsByValue.get(statusValue) ?? null : null;
    const person = record.outgoingRelations.find(relation => relation.sourceFieldId === config.personFieldId)?.targetRecord ?? null;

    return {
      attendanceRecordId: record.id,
      ...captureTimeRead(config,record.values),
      ...((allowsAttendanceRepetition(config.repetitionPolicy)||isOperationalFact(config))?{eventOccurredAt:config.captureTime ? record.values.find(v=>v.entityFieldId===config.captureTime!.fieldId)?.dateValue?.toISOString() : attendanceEventTime(record)}:{}),
      ...(config.observationFieldId ? {observation: record.values.find(value => value.entityFieldId === config.observationFieldId)?.textValue ?? null} : {}),
      person: person
        ? {
            displayName: person.displayName,
            id: person.id,
          }
        : null,
      statusLabel: statusOption?.label ?? null,
      statusOptionId: statusOption?.id ?? null,
      contextValues: attendanceContextValuesFromRecord(record.values, contextFields, record.outgoingRelations),
      updatedAt: record.updatedAt.toISOString(),
    };
  });
}

export async function getAttendanceWorkflowContext({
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
    select: {
      config: true,
      id: true,
      name: true,
      slug: true,
      type: true,
    },
    where: {
      active: true,
      contractId,
      id: appViewId,
      type: "WORKFLOW",
    },
  });

  if (!appView) {
    return {
      ok: false as const,
      response: notFound("Vista no encontrada.", "APP_VIEW_NOT_FOUND"),
    };
  }

  const config = parseAppViewConfig(appView);

  if (config.type !== "WORKFLOW" || config.workflowKey !== "attendance") {
    return {
      ok: false as const,
      response: badRequest("La vista no está configurada para asistencia.", "INVALID_WORKFLOW"),
    };
  }

  const [sourceEntityType, targetEntityType] = await Promise.all([
    prisma.entityType.findFirst({
      select: {
        fields: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
          select: {
            config: true,
            id: true,
            key: true,
            multiple: true,
            name: true,
            options: {
              orderBy: [{ sortOrder: "asc" }, { label: "asc" }, { id: "asc" }],
              select: {
                id: true,
                isActive: true,
                label: true,
                sortOrder: true,
                value: true,
              },
            },
            required: true,
            searchable: true,
            isActive: true,
            sortOrder: true,
            type: true,
          },
          where: { isActive: true },
        },
        id: true,
        name: true,
      },
      where: {
        contractId,
        id: config.sourceEntityTypeId,
        isActive: true,
      },
    }),
    prisma.entityType.findFirst({
      select: {
        fields: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
          select: {
            config: true,
            id: true,
            key: true,
            multiple: true,
            name: true,
            options: {
              orderBy: [{ sortOrder: "asc" }, { label: "asc" }, { id: "asc" }],
              select: {
                id: true,
                isActive: true,
                label: true,
                sortOrder: true,
                value: true,
              },
            },
            required: true,
            searchable: true,
            isActive: true,
            sortOrder: true,
            type: true,
          },
          where: { isActive: true },
        },
        id: true,
        name: true,
      },
      where: {
        contractId,
        id: config.targetEntityTypeId,
        isActive: true,
      },
    }),
  ]);

  if (!sourceEntityType || !targetEntityType) {
    return {
      ok: false as const,
      response: badRequest("La configuración de asistencia referencia entidades no disponibles.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  const configValidation = validateAttendanceRuntimeConfig({
    config,
    sourceEntityTypeId: sourceEntityType.id,
    targetFields: targetEntityType.fields,
  });

  if (!configValidation.ok) {
    return configValidation;
  }

  return {
    ok: true as const,
    context: {
      appView: {
        id: appView.id,
        name: appView.name,
        slug: appView.slug,
      },
      config,
      sourceEntityType: {
        fields: sourceEntityType.fields,
        id: sourceEntityType.id,
        name: sourceEntityType.name,
      },
      targetEntityType,
      contextFields: configValidation.contextFields,
      statusOptions: configValidation.statusOptions,
      statusOptionsByValue: configValidation.statusOptionsByValue,
    },
  };
}

function validateAttendanceRuntimeConfig({
  config,
  sourceEntityTypeId,
  targetFields,
}: {
  config: AttendanceConfig;
  sourceEntityTypeId: string;
  targetFields: AttendanceField[];
}) {
  const personField = targetFields.find((field) => field.id === config.personFieldId);
  const dateField = targetFields.find((field) => field.id === config.dateFieldId);
  const statusField = targetFields.find((field) => field.id === config.statusFieldId);
  const observationField = config.observationFieldId
    ? targetFields.find((field) => field.id === config.observationFieldId)
    : undefined;
  const semanticFieldIds = new Set([
    config.personFieldId,
    config.dateFieldId,
    config.statusFieldId,
    config.observationFieldId,
  ].filter(Boolean));

  if (
    !personField ||
    personField.type !== "RELATION" ||
    !fieldRelationTargetsEntity(personField.config, sourceEntityTypeId) ||
    getRelationConfig(personField.config).relationKind !== "ONE"
  ) {
    return {
      ok: false as const,
      response: badRequest("La configuración de asistencia tiene un campo Persona inválido.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  if (!dateField || dateField.type !== "DATE") {
    return {
      ok: false as const,
      response: badRequest("La configuración de asistencia tiene un campo Fecha inválido.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  if (!statusField || statusField.type !== "SELECT" || statusField.multiple) {
    return {
      ok: false as const,
      response: badRequest("La configuración de asistencia tiene un campo Estado inválido.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  const statusOptions = getAttendanceStatusOptions({
    defaultCheckInOptionId: config.defaultCheckInOptionId,
    statusField,
  });

  if (!statusOptions.ok) {
    return {
      ok: false as const,
      response: badRequest(statusOptions.message, "INVALID_WORKFLOW_CONFIG"),
    };
  }

  if (config.observationFieldId && (!observationField || observationField.type !== "TEXTAREA")) {
    return {
      ok: false as const,
      response: badRequest("La configuración de asistencia tiene un campo Observación inválido.", "INVALID_WORKFLOW_CONFIG"),
    };
  }

  const contextFields: AttendanceField[] = [];
  for (const contextFieldId of config.contextFieldIds ?? []) {
    const contextField = targetFields.find((field) => field.id === contextFieldId);

    if (
      semanticFieldIds.has(contextFieldId) ||
      !contextField ||
      (contextField.type === "SELECT" && contextField.multiple) ||
      (contextField.type !== "SELECT" && contextField.type !== "RELATION") ||
      (contextField.type === "RELATION" && (!getRelationConfig(contextField.config).targetEntityTypeId || getRelationConfig(contextField.config).relationKind !== "ONE"))
    ) {
      return {
        ok: false as const,
        response: badRequest("La configuración de asistencia tiene campos de contexto inválidos.", "INVALID_WORKFLOW_CONFIG"),
      };
    }

    contextFields.push(contextField);
  }

	  return {
	    ok: true as const,
	    contextFields,
	    statusOptions: statusOptions.statusOptions,
	    statusOptionsByValue: statusOptions.statusOptionsByValue,
	  };
}

function fieldRelationTargetsEntity(config: Prisma.JsonValue | null, entityTypeId: string) {
  return getRelationConfig(config).targetEntityTypeId === entityTypeId;
}

function parseAttendanceDate(value: string | null) {
  if (!value) {
    return {
      ok: false as const,
      response: badRequest("date es obligatorio.", "INVALID_ATTENDANCE_DATE"),
    };
  }

  const date = dateOnlyToUtcDate(value);

  if (!date) {
    return {
      ok: false as const,
      response: badRequest("date debe tener formato YYYY-MM-DD.", "INVALID_ATTENDANCE_DATE"),
    };
  }

  return { ok: true as const, date, value };
}

function parseAttendanceSaveBody(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false as const,
      response: badRequest("El body debe ser un objeto JSON.", "INVALID_ATTENDANCE_BODY"),
    };
  }

  const raw = body as Record<string, unknown>;
  const parsedDate = parseAttendanceDate(typeof raw.date === "string" ? raw.date : null);

  if (!parsedDate.ok) {
    return parsedDate;
  }

  if (!Array.isArray(raw.entries)) {
    return {
      ok: false as const,
      response: badRequest("entries debe ser un arreglo.", "INVALID_ATTENDANCE_BODY"),
    };
  }

  const entries: AttendanceEntryInput[] = [];

  for (const item of raw.entries) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false as const,
        response: badRequest("Cada entry debe ser un objeto.", "INVALID_ATTENDANCE_BODY"),
      };
    }

    const entry = item as Record<string, unknown>;

    if (typeof entry.personRecordId !== "string" || !entry.personRecordId.trim()) {
      return {
        ok: false as const,
        response: badRequest("personRecordId es obligatorio.", "INVALID_ATTENDANCE_BODY"),
      };
    }

    if (typeof entry.statusOptionId !== "string" || !entry.statusOptionId.trim()) {
      return {
        ok: false as const,
        response: badRequest("statusOptionId es obligatorio.", "INVALID_ATTENDANCE_STATUS"),
      };
    }

    entries.push({
      ...(entry.writeCommand !== undefined ? { writeCommand: parseWorkflowWriteCommand(entry.writeCommand) } : {}),
      contextValues: parseAttendanceContextValues(entry.contextValues),
      expectedUpdatedAt: typeof entry.expectedUpdatedAt === "string" ? entry.expectedUpdatedAt : undefined,
      observation: typeof entry.observation === "string"
        ? entry.observation.trim() || null
        : entry.observation === null ? null : undefined,
      overwrite: entry.overwrite === true,
      personRecordId: entry.personRecordId.trim(),
      statusOptionId: entry.statusOptionId.trim(),
    });
  }

  return {
    ok: true as const,
    body: {
      clientRequestId: typeof raw.clientRequestId === "string" ? raw.clientRequestId.trim() || undefined : undefined,
      date: parsedDate.date,
      dateValue: parsedDate.value,
      entries,
    },
  };
}

function parseAttendanceContextValues(value: unknown): Record<string, string | null> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([fieldId]) => fieldId.trim().length > 0)
    .map(([fieldId, optionId]) => [
      fieldId.trim(),
      typeof optionId === "string" ? optionId.trim() || null : optionId === null ? null : null,
    ]));
}

async function registerAttendanceRequestIdempotency({
  appId,
  appViewId,
  body,
  contractId,
  targetEntityTypeId,
  userId,
}: {
  appId: string;
  appViewId: string;
  body: {
    clientRequestId?: string;
    dateValue: string;
    entries: AttendanceEntryInput[];
  };
  contractId: string;
  targetEntityTypeId: string;
  userId: string;
}) {
  if (!body.clientRequestId) {
    return { key: null, ok: true as const, replay: false as const };
  }

  const operation = `workflow:attendance:${contractId}:${appViewId}`;
  const requestHash = stableRecordRequestHash({
    date: body.dateValue,
    entries: body.entries,
    userId,
  });
  const key = { operation, requestHash };

  try {
    await prisma.apiIdempotencyKey.create({
      data: {
        clientRequestId: body.clientRequestId,
        contractId,
        entityTypeId: targetEntityTypeId,
        externalAppId: appId,
        operation,
        requestHash,
      },
    });

    return { key, ok: true as const, replay: false as const };
  } catch (error) {
    if (!isIdempotencyConflict(error)) {
      throw error;
    }

    const replay = await resolveAttendanceIdempotencyReplay({
      appId,
      clientRequestId: body.clientRequestId,
      operation,
      requestHash,
    });

    if (!replay.ok) {
      return replay;
    }

    return { key, ok: true as const, replay: true as const, data: replay.data };
  }
}

async function resolveAttendanceIdempotencyReplay({
  appId,
  clientRequestId,
  operation,
  requestHash,
}: {
  appId: string;
  clientRequestId: string;
  operation: string;
  requestHash: string;
}) {
  const existing = await prisma.apiIdempotencyKey.findUnique({
    select: { requestHash: true, responseBody: true },
    where: {
      externalAppId_operation_clientRequestId: {
        clientRequestId,
        externalAppId: appId,
        operation,
      },
    },
  });

  if (!existing) {
    return {
      ok: false as const,
      response: internalError("No se pudo resolver la idempotencia.", "IDEMPOTENCY_RESOLUTION_FAILED"),
    };
  }

  if (existing.requestHash !== requestHash) {
    return {
      ok: false as const,
      response: conflict("clientRequestId ya fue usado con otro payload.", "IDEMPOTENCY_KEY_REUSED"),
    };
  }

  if (!isAttendanceReplayData(existing.responseBody)) {
    return {
      ok: false as const,
      response: conflict(
        "La llave idempotente existe pero no tiene resultado replayable.",
        "IDEMPOTENCY_RESULT_UNAVAILABLE",
      ),
    };
  }

  return { ok: true as const, data: existing.responseBody };
}

async function persistAttendanceIdempotencyResult({
  appId,
  clientRequestId,
  data,
  entityRecordId,
  operation,
}: {
  appId: string;
  clientRequestId?: string;
  data: { appView: { id: string; name: string; slug: string }; date: string; results: AttendanceEntryResult[] };
  entityRecordId: string | null;
  operation: string;
}) {
  if (!clientRequestId) return;

  await prisma.apiIdempotencyKey.update({
    data: {
      completedAt: new Date(),
      entityRecordId,
      responseBody: data as Prisma.InputJsonValue,
    },
    where: {
      externalAppId_operation_clientRequestId: {
        clientRequestId,
        externalAppId: appId,
        operation,
      },
    },
  });
}

function firstAttendanceRecordId(results: AttendanceEntryResult[]) {
  return results.find((result) => "recordId" in result)?.recordId ?? null;
}

function isAttendanceReplayData(value: Prisma.JsonValue | null): value is {
  appView: { id: string; name: string; slug: string };
  date: string;
  results: AttendanceEntryResult[];
} {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      "appView" in value &&
      "date" in value &&
      "results" in value,
  );
}

function isIdempotencyConflict(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function getAttendanceStatusOptions({
  defaultCheckInOptionId,
  statusField,
}: {
  defaultCheckInOptionId: string;
  statusField: AttendanceField;
}):
  | {
      ok: true;
      statusOptions: AttendanceStatusOption[];
      statusOptionsByValue: Map<string, AttendanceStatusOption>;
    }
  | { ok: false; message: string } {
  const activeOptions = statusField.options.filter((option) => option.isActive);

  if (activeOptions.length === 0) {
    return {
      ok: false,
      message: "El campo Estado debe tener al menos una opción activa.",
    };
  }

  if (!activeOptions.some((option) => option.id === defaultCheckInOptionId)) {
    return {
      ok: false,
      message: "El estado por defecto de checking debe pertenecer al campo Estado y estar activo.",
    };
  }

  const statusOptions = activeOptions.map((option) => ({
    id: option.id,
    isDefaultCheckIn: option.id === defaultCheckInOptionId,
    label: option.label,
    value: option.value,
  }));

	  return {
	    ok: true,
	    statusOptions,
	    statusOptionsByValue: new Map(statusOptions.map((option) => [option.value, option])),
	  };
	}

const attendanceSearchableTextFieldTypes = new Set<EntityFieldType>([
  "TEXT",
  "TEXTAREA",
  "EMAIL",
  "PHONE",
  "URL",
  "TIME",
]);

function optionMatchesSearch(
  option: { label: string; value: string },
  query: string,
) {
  const normalizedQuery = query.toLocaleLowerCase();

  return (
    option.label.toLocaleLowerCase().includes(normalizedQuery) ||
    option.value.toLocaleLowerCase().includes(normalizedQuery)
  );
}

function attendanceEventTime(record:{createdAt?:Date;auditEvents?:{metadata:Prisma.JsonValue|null}[]}){
 const metadata=record.auditEvents?.[0]?.metadata;
 const captured=metadata&&typeof metadata==="object"&&!Array.isArray(metadata)?metadata.eventOccurredAt:undefined;
 return typeof captured==="string"&&Number.isFinite(Date.parse(captured))?captured:record.createdAt?.toISOString();
}

function isIndependentException(record: {auditEvents?: {metadata: Prisma.JsonValue | null}[]}) {
 const metadata=record.auditEvents?.[0]?.metadata;
 if(!metadata||typeof metadata!=="object"||Array.isArray(metadata))return false;
 const operation=metadata.independentOperation;
 return Boolean(operation&&typeof operation==="object"&&!Array.isArray(operation)&&operation.classification==="EXCEPTION");
}

/** Counts accepted business records only. A pending/discarded intention is never a delivery. */
async function independentAttendanceCounts(context:AttendanceContext,date:Date){
 const c=context.config;
 const [counts]=await prisma.$queryRaw<Array<{uniquePeople:number;regular:number;exceptions:number;total:number}>>(Prisma.sql`
 SELECT count(DISTINCT subject."targetRecordId")::int AS "uniquePeople",
 count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM "AuditEvent" a WHERE a."entityRecordId"=r.id AND a.action='RECORD_CREATED' AND a.metadata #>> '{independentOperation,classification}'='EXCEPTION'))::int AS regular,
 count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "AuditEvent" a WHERE a."entityRecordId"=r.id AND a.action='RECORD_CREATED' AND a.metadata #>> '{independentOperation,classification}'='EXCEPTION'))::int AS exceptions,
 count(*)::int AS total
 FROM "EntityRecord" r JOIN "EntityRelation" subject ON subject."sourceRecordId"=r.id AND subject."sourceFieldId"=${c.personFieldId}
 WHERE r."entityTypeId"=${context.targetEntityType.id} AND EXISTS(SELECT 1 FROM "EntityValue" d WHERE d."entityRecordId"=r.id AND d."entityFieldId"=${c.dateFieldId} AND d."dateValue"=${date})`);
 return {version:1 as const,...counts};
}
