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
