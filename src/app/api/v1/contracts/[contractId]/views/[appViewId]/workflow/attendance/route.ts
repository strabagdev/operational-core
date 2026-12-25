import {panelConsumerFeatures} from "@/lib/panel-consumer";
import { revisionBoundRead } from "@/lib/revision-bound-read";
import { requireApiContractAccess } from "@/lib/api-auth";
import { applyApiDiagnosticsHeaders, createApiServerTiming } from "@/lib/api-diagnostics";
import {
  getAttendanceWorkflowDay,
  saveAttendanceWorkflowDay,
} from "@/lib/attendance-workflow";
import { success } from "@/lib/api-response";

export const runtime = "nodejs";

async function legacyGET(
  request: Request,
  { params }: { params: Promise<{ appViewId: string; contractId: string }> },
) {
  const timing = createApiServerTiming("attendance workflow GET timing");
  const { appViewId, contractId } = await params;
  timing.setScope({ appViewId, contractId });
  timing.mark("params");
  const access = await requireApiContractAccess(request, contractId);
  timing.mark("auth_context");

  if (!access.ok) {
    return applyApiDiagnosticsHeaders(access.response, request, timing.finish("auth_error", access.response.status));
  }

  const searchParams = new URL(request.url).searchParams;
  const result = await getAttendanceWorkflowDay({
    appId: access.context.app.id,
    appViewId,
    contractId: access.context.contract.id,
    date: searchParams.get("date"),
    ...(searchParams.has("operationalDayVersion") || panelConsumerFeatures(request.headers.get("Accept")).includes("operational-day-v1") ? {operationalDayVersion: searchParams.get("operationalDayVersion") ?? "1"} : {}),
    ...(searchParams.has("daySnapshotVersion") ? {daySnapshotVersion:searchParams.get("daySnapshotVersion")} : {}),
    ...(searchParams.has("page") ? {page:searchParams.get("page")} : {}),
    ...(searchParams.has("pageSize") ? {pageSize:searchParams.get("pageSize")} : {}),
    personRecordId: searchParams.get("personRecordId"),
    search: searchParams.get("search"),
    ...(searchParams.has("searchComparisonVersion") ? {searchComparisonVersion:searchParams.get("searchComparisonVersion")} : {}),
    ...(searchParams.has("searchFieldId") ? { searchFieldId: searchParams.get("searchFieldId") } : {}),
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
  const timing = createApiServerTiming("attendance workflow POST timing");
  const { appViewId, contractId } = await params;
  timing.setScope({ appViewId, contractId });
  timing.mark("params");
  const access = await requireApiContractAccess(request, contractId);
  timing.mark("auth_context");

  if (!access.ok) {
    return applyApiDiagnosticsHeaders(access.response, request, timing.finish("auth_error", access.response.status));
  }

  const result = await saveAttendanceWorkflowDay({
    appId: access.context.app.id,
    appViewId,
    body: await request.json(),
    contractId: access.context.contract.id,
    userId: access.context.user.id,
  });
  timing.mark("workflow_completed");

  if (!result.ok) {
    return applyApiDiagnosticsHeaders(result.response, request, timing.finish("domain_error", result.response.status));
  }

  const response = success(result.data);

  timing.mark("response_serialization");

  return applyApiDiagnosticsHeaders(response, request, timing.finish("ok", response.status));
}

export async function GET(request: Request, context: { params: Promise<{ contractId: string; appViewId: string }> }) {
  return revisionBoundRead(request, { kind: "attendance", ...await context.params }, () => legacyGET(request, context));
}
