import { revisionBoundRead } from "@/lib/revision-bound-read";
import { requireApiContractAccess } from "@/lib/api-auth";
import {
  apiEntityNotFoundResponse,
  getApiEntityDefinition,
  getApiEntityRecords,
  parseApiRecordListQuery,
} from "@/lib/api-entities";
import { badRequest, success } from "@/lib/api-response";
import { serializeApiEntityRecord } from "@/lib/api-entity-serializer";
import { createApiEntityRecord } from "@/lib/api-record-writes";

export const runtime = "nodejs";

async function legacyGET(
  request: Request,
  { params }: { params: Promise<{ contractId: string; entityTypeId: string }> },
) {
  const { contractId, entityTypeId } = await params;
  const access = await requireApiContractAccess(request, contractId);

  if (!access.ok) {
    return access.response;
  }

  const entity = await getApiEntityDefinition(access.context.contract.id, entityTypeId);

  if (!entity) {
    return apiEntityNotFoundResponse();
  }

  const parsedQuery = parseApiRecordListQuery(
    new URL(request.url).searchParams,
    entity.fields,
  );

  if (!parsedQuery.ok) {
    return parsedQuery.response;
  }

  const data = await getApiEntityRecords({
    entityType: entity,
    query: parsedQuery.query,
  });

  return success({
    pagination: data.pagination,
    records: data.records.map((record) =>
      serializeApiEntityRecord({
        fields: entity.fields,
        record,
      }),
    ),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ contractId: string; entityTypeId: string }> },
) {
  const { contractId, entityTypeId } = await params;
  const access = await requireApiContractAccess(request, contractId);

  if (!access.ok) {
    return access.response;
  }

  const entity = await getApiEntityDefinition(access.context.contract.id, entityTypeId);

  if (!entity) {
    return apiEntityNotFoundResponse();
  }

  const body = await readJsonBody(request);

  if (!body.ok) {
    return body.response;
  }

  const offered=body.body && typeof body.body==="object" && "createEvidenceAcceptance" in body.body ? body.body.createEvidenceAcceptance : undefined;
  const result = await createApiEntityRecord({
    allowIdentityReceipt:Array.isArray(offered) && offered.includes("identity-v1"),
    appId: access.context.app.id,
    body: body.body,
    contractId: access.context.contract.id,
    entity,
    userId: access.context.user.id,
  });

  if (!result.ok) {
    return result.response;
  }

  return success(
    "identityOnly" in result && result.identityOnly
      ? {record:result.record,createEvidence:{version:1,kind:"identity-only",recordId:result.recordId,
          clientRequestId:(body.body as {clientRequestId:string}).clientRequestId}}
      : { record: result.record, createReceiptVersion: 1 },
    { status: result.replay ? 200 : 201 },
  );
}

async function readJsonBody(request: Request) {
  try {
    return { ok: true as const, body: await request.json() };
  } catch {
    return {
      ok: false as const,
      response: badRequest("JSON inválido.", "INVALID_JSON"),
    };
  }
}

export async function GET(request: Request, context: { params: Promise<{ contractId: string; entityTypeId: string }> }) {
  return revisionBoundRead(request, { kind: "records", ...await context.params }, () => legacyGET(request, context));
}
