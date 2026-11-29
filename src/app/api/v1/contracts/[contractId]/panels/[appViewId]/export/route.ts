import { assertReadRelationScope, RevisionReadError } from "@/lib/revision-bound-read";
import { buildOfflineManifest, offlineManifestHash } from "@/lib/offline-manifest";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireApiContractAccess } from "@/lib/api-auth";
import { apiError, success } from "@/lib/api-response";
import { withPrismaReadSnapshot, prisma } from "@/lib/prisma";
import { parseAppViewConfig } from "@/lib/app-views";
import { collectPanelReport, serializePanelReport, PanelReportError } from "@/lib/panel-report";
import { PanelReportLimitError } from "@/lib/panel-report-files";
export const runtime="nodejs";
async function metadataGuard(tx:Prisma.TransactionClient,scope:{appViewId:string;contractId:string},appId:string,userId:string){
 const manifest=await buildOfflineManifest(tx,{appId,userId,contractId:scope.contractId},{version:1,appViewIds:[scope.appViewId]});
 return offlineManifestHash({scope:manifest.scope,definitions:manifest.readDefinitionsRevision,entities:manifest.entities.map(e=>({id:e.entityTypeId,definition:e.definitionRevision}))});
}
async function readInput(request:Request){const reader=request.body?.getReader();if(!reader)throw new SyntaxError();const chunks:Uint8Array[]=[];let size=0;try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>65536){await reader.cancel();throw new PanelReportError("PANEL_REPORT_INPUT","La solicitud es demasiado extensa.");}chunks.push(next.value);}}finally{reader.releaseLock();}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
const inputSchema=z.object({filters:z.record(z.string().max(200),z.unknown()),searchByDataset:z.record(z.string().max(200),z.string().max(500)).optional(),expectedRevision:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export async function POST(request:Request,{params}:{params:Promise<{contractId:string;appViewId:string}>}){
 const headers={"Cache-Control":"private, no-store"};
 try{
  if(Number(request.headers.get("content-length"))>65536)throw new PanelReportError("PANEL_REPORT_INPUT","La solicitud es demasiado extensa.");
  const input=inputSchema.parse(await readInput(request)),scope=await params;
  const snapshot=await withPrismaReadSnapshot(async(tx)=>{
   const [clock]=await tx.$queryRaw<{at:Date}[]>`SELECT clock_timestamp() AS at`;
   const access=await requireApiContractAccess(request,scope.contractId);if(!access.ok)return {response:access.response};
   await assertReadRelationScope(tx,scope.contractId);
   const guard=await metadataGuard(tx,scope,access.context.app.id,access.context.user.id);
   const report=await collectPanelReport({...scope,userId:access.context.user.id,input,cutAt:clock.at});
   const view=await prisma.appView.findUniqueOrThrow({where:{id:scope.appViewId}}),cfg=parseAppViewConfig(view);
   if(cfg.type!=="PANEL"||!cfg.reporting)throw new PanelReportError("PANEL_REPORT_DISABLED","Informe no habilitado.");
   return {report,formats:cfg.reporting.formats,guard};
  });
  if(snapshot.response){snapshot.response.headers.set("Cache-Control",headers["Cache-Control"]);return snapshot.response;}
  const packet=await serializePanelReport(snapshot.report,snapshot.formats);
  const valid=await withPrismaReadSnapshot(async tx=>{
   const access=await requireApiContractAccess(request,scope.contractId);if(!access.ok)return false;
   return snapshot.guard===await metadataGuard(tx,scope,access.context.app.id,access.context.user.id);
  });
  if(!valid)throw new PanelReportError("PANEL_REPORT_CHANGED","Los permisos o la configuración cambiaron durante la preparación. Actualiza el PANEL.",409);
  return success(packet,{headers});
 }catch(error){
  if(error instanceof RevisionReadError)return apiError({status:error.status,code:error.code,message:error.message,headers});
  if(error instanceof PanelReportError)return apiError({status:error.status,code:error.code,message:error.message,headers});
  if(error instanceof PanelReportLimitError)return apiError({status:422,code:error.code,message:error.message,headers});
  if(error instanceof z.ZodError||error instanceof SyntaxError)return apiError({status:400,code:"PANEL_REPORT_INPUT",message:"Revisa los filtros y la revisión del PANEL.",headers});
  return apiError({status:503,code:"PANEL_REPORT_UNAVAILABLE",message:"No fue posible preparar el informe completo. Conserva los filtros y vuelve a intentarlo.",headers});
 }
}
