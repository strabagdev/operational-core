import { legacyFactConflictRequiresUpgrade } from "@/lib/operation-integrity";
import { revisionBoundRead } from "@/lib/revision-bound-read";
import { requireApiContractAccess } from "@/lib/api-auth";
import { applyApiDiagnosticsHeaders, createApiServerTiming } from "@/lib/api-diagnostics";
import { apiError, badRequest, success } from "@/lib/api-response";
import {
  getStateUpdateWorkflow,
  getStateUpdateCurrentBatch,
  saveStateUpdateWorkflow,
} from "@/lib/state-update-workflow";

export const runtime = "nodejs";

async function legacyGET(
  request: Request,
  { params }: { params: Promise<{ appViewId: string; contractId: string }> },
) {
  const timing = createApiServerTiming("state-update workflow GET timing");
  const { appViewId, contractId } = await params;
  timing.setScope({ appViewId, contractId });
  timing.mark("params");
  const access = await requireApiContractAccess(request, contractId);
  timing.mark("auth_context");

  if (!access.ok) {
    return applyApiDiagnosticsHeaders(access.response, request, timing.finish("auth_error", access.response.status));
  }

  const searchParams = new URL(request.url).searchParams;
  const batch = searchParams.has("currentBatchVersion") || searchParams.has("subjectRecordIds");
  if (batch && ["search", "searchFieldId", "subjectRecordId", "page", "pageSize"].some(key => searchParams.has(key))) {
    const response = badRequest("El lote current no admite búsqueda ni paginación.", "INVALID_CURRENT_BATCH");
    return applyApiDiagnosticsHeaders(response,request,timing.finish("invalid_batch_query",response.status));
  }
  const result = batch ? await getStateUpdateCurrentBatch({ appViewId, contractId: access.context.contract.id,
    userId: access.context.user.id, date: searchParams.get("date"), identity: parseIdentityQuery(searchParams.get("identity")),
    version: searchParams.get("currentBatchVersion"), configurationFingerprint: searchParams.get("currentBatchFingerprint"),
    subjectRecordIds: searchParams.getAll("subjectRecordIds"),
  }) : await getStateUpdateWorkflow({
    appViewId,
    contractId: access.context.contract.id,
    date: searchParams.get("date"),
    page: searchParams.get("page"),
    pageSize: searchParams.get("pageSize"),
    search: searchParams.get("search"),
    ...(searchParams.has("searchComparisonVersion") ? {searchComparisonVersion:searchParams.get("searchComparisonVersion")} : {}),
    ...(searchParams.has("searchFieldId") ? { searchFieldId: searchParams.get("searchFieldId") } : {}),
    subjectRecordId: searchParams.get("subjectRecordId"),
    identity: parseIdentityQuery(searchParams.get("identity")),
    userId: access.context.user.id,
  });
  timing.mark("workflow_completed");

  if (!result.ok) {
    return applyApiDiagnosticsHeaders(result.response, request, timing.finish("domain_error", result.response.status));
  }

  const integrity=(result.data as {operationIntegrity?:{semantics?:string};workflow?:{operationIntegrity?:{semantics?:string}}}).operationIntegrity??(result.data as {workflow?:{operationIntegrity?:{semantics?:string}}}).workflow?.operationIntegrity;
  if(integrity?.semantics==="FACT"&&new URL(request.url).searchParams.get("independentOperationVersion")!=="1"&&!/(?:^|;)\s*independent=1(?:;|,|$)/i.test(request.headers.get("Accept")??""))return new Response(JSON.stringify({ok:false,error:{code:"INDEPENDENT_OPERATION_CLIENT_UPDATE_REQUIRED",message:"Actualiza Client para conservar y resolver tus operaciones independientes. Los pendientes se conservan."}}),{status:426,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  const response = success(result.data);

  timing.mark("response_serialization");

  return applyApiDiagnosticsHeaders(response, request, timing.finish("ok", response.status));
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ appViewId: string; contractId: string }> },
) {
  const timing = createApiServerTiming("state-update workflow POST timing");
  const { appViewId, contractId } = await params;

  timing.setScope({ appViewId, contractId });
  timing.mark("params");

  try {
    const access = await requireApiContractAccess(request, contractId);

    timing.mark("auth_context");

    if (!access.ok) {
      return applyApiDiagnosticsHeaders(access.response, request, timing.finish("auth_error", access.response.status));
    }

    const body = await readJsonBody(request);

    timing.mark("request_body_parse");

    if (!body.ok) {
      return applyApiDiagnosticsHeaders(body.response, request, timing.finish("invalid_json", body.response.status));
    }

    const result = await saveStateUpdateWorkflow({
      appId: access.context.app.id,
      appViewId,
      body: body.body,
      contractId: access.context.contract.id,
      timing,
      userId: access.context.user.id,
    });

    timing.mark("engine_completed");

    if (!result.ok) {
      return applyApiDiagnosticsHeaders(result.response, request, timing.finish("domain_error", result.response.status));
    }

    // The engine transaction (including idempotent replays) has completed here.
    // Old clients must not expose an owned FACT conflict as STATE convergence.
    const response = legacyFactConflictRequiresUpgrade(body.body, result.data.result)
      ? apiError({ status: 426, code: "INDEPENDENT_OPERATION_CLIENT_UPDATE_REQUIRED",
          message: "Actualiza Client para resolver esta entrega independiente. La intención y su recibo se conservan.",
          headers: { "Cache-Control": "no-store" } })
      : success(result.data);

    timing.mark("response_serialization");
    return applyApiDiagnosticsHeaders(response, request, timing.finish("ok", response.status));
  } catch (error) {
    timing.finish("thrown");
    throw error;
  }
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

function parseIdentityQuery(value: string | null): unknown { if (value === null) return undefined; try { return JSON.parse(value); } catch { return false; } }

export async function GET(request: Request, context: { params: Promise<{ contractId: string; appViewId: string }> }) {
  return revisionBoundRead(request, { kind: "state-update", ...await context.params }, () => legacyGET(request, context));
}
