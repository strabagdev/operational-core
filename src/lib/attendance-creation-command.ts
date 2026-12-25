import { prisma } from "@/lib/prisma";
export async function attendanceCreationCommands(scope: {
  appId?: string; contractId: string; appViewId: string; targetEntityTypeId: string; date: string;
}, recordIds: string[]) {
  const result = new Map<string, {version:1;clientRequestId:string;recordId:string;subjectRecordId:string;contractId:string;appViewId:string;targetEntityTypeId:string;date:string}>();
  if (!scope.appId || !recordIds.length) return result;
  const rows = await prisma.apiIdempotencyKey.findMany({where:{externalAppId:scope.appId,
    contractId:scope.contractId,entityTypeId:scope.targetEntityTypeId,
    operation:{in:[`workflow:state-update:${scope.contractId}:${scope.appViewId}`,`workflow:state-update-resolution:${scope.contractId}:${scope.appViewId}`]},
    entityRecordId:{in:[...new Set(recordIds)]},completedAt:{not:null}},
    select:{entityRecordId:true,clientRequestId:true,responseBody:true}});
  const ambiguous = new Set<string>();
  for (const row of rows) {
    const body = row.responseBody as {appView?:{id?:string};result?:{result?:string;recordId?:string;subjectRecordId?:string}} | null;
    const r = body?.result, id = row.entityRecordId;
    if (!id || body?.appView?.id !== scope.appViewId || r?.result !== "CREATED" || r.recordId !== id ||
      typeof r.subjectRecordId !== "string" || !r.subjectRecordId || !row.clientRequestId) continue;
    if (result.has(id)) {ambiguous.add(id);continue;}
    result.set(id,{version:1,clientRequestId:row.clientRequestId,recordId:id,subjectRecordId:r.subjectRecordId,
      contractId:scope.contractId,appViewId:scope.appViewId,targetEntityTypeId:scope.targetEntityTypeId,date:scope.date});
  }
  for (const id of ambiguous) result.delete(id);
  return result;
}
