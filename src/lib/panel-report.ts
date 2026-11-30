import { getRelationConfig } from "./field-validation";
import { userCanAccessAppView } from "./app-view-access";
import { randomUUID, createHash } from "node:crypto";
import type { PanelConfig } from "./app-views";
import { parseAppViewConfig } from "./app-views";
import { getApiPanel } from "./panels";
import { panelDateRange } from "./panel-report-period";
import { PANEL_FEATURES } from "./panel-consumer";
import { prisma } from "./prisma";
import { reportDateLabel, reportDateTimeLabel } from "./panel-report-presentation";
import { PANEL_REPORT_LIMITS, PANEL_REPORT_NOTICE, type PanelReport, type ReportCell, type ReportTable, type PanelReportPacket } from "./panel-report-model";
import { PanelReportLimitError, panelReportPdf, panelReportXlsx } from "./panel-report-files";

type PanelData=Extract<Awaited<ReturnType<typeof getApiPanel>>,{ok:true}>["data"];
type Field=PanelData["datasets"][number]["schema"]["fields"][number];
export class PanelReportError extends Error {constructor(readonly code:string,message:string,readonly status=400){super(message);}}
export type PanelReportInput={filters:Record<string,unknown>;searchByDataset?:Record<string,string>;expectedRevision:string};
export function reportCell(field:Field,value:unknown,zone:string,internal=false):ReportCell {
 const base={type:field.type,value:null,text:field.emptyLabel??"—"};if(value==null)return base;
 if(Array.isArray(value)){const cells=value.map(v=>reportCell(field,v,zone,internal));return {type:"TEXT",value:cells.map(c=>c.text).join("; "),text:cells.map(c=>c.text).join("; ")};}
 if(typeof value==="object"){const label="displayName" in value?String(value.displayName):"—";return {type:"TEXT",value:label,text:label};}
 if(field.type==="DATE"){const range=panelDateRange(String(value));return {type:"DATE",value:range.from,text:range.from.split("-").reverse().join("/")};}
 if(field.type==="DATETIME")return {type:"DATETIME",value:String(value),text:reportDateTimeLabel(String(value),zone),timeZone:zone};
 if(field.type==="BOOLEAN"){const v=value===true||value==="true";return {type:"BOOLEAN",value:v,text:v?"Sí":"No"};}
 if(["INTEGER","DECIMAL","MONEY"].includes(field.type)){
  const n=Number(value),digits=String(value).replace(/[^0-9]/g,"").replace(/^0+/,"").length;
  if(Number.isFinite(n)&&digits<=15)return {type:field.type,value:n,text:String(value)};
  return {type:"TEXT",value:String(value),text:String(value)};
 }
 const text=!internal&&["SELECT","MULTISELECT"].includes(field.type)?field.options.find(o=>o.value===value||o.id===value)?.label??"Opción sin etiqueta disponible":String(value);
 return {type:field.type,value:text,text};
}

/** Called ONLY within the existing read-only snapshot. No file generation holds the DB transaction. */
export async function collectPanelReport({appViewId,contractId,userId,input,cutAt}:{appViewId:string;contractId:string;userId:string;input:PanelReportInput;cutAt?:Date}):Promise<PanelReport>{
 const clock=cutAt?[{at:cutAt}]:await prisma.$queryRaw<{at:Date}[]>`SELECT clock_timestamp() AS at`;
 if(!await userCanAccessAppView({appViewId,contractId,userId}))throw new PanelReportError("APP_VIEW_FORBIDDEN","No tienes acceso a esta experiencia.",403);
 const view=await prisma.appView.findFirst({where:{id:appViewId,contractId,active:true,type:"PANEL"}});if(!view)throw new PanelReportError("PANEL_NOT_FOUND","PANEL no disponible.",404);const parsed=parseAppViewConfig(view);
 if(parsed.type!=="PANEL"||!parsed.reporting?.enabled)throw new PanelReportError("PANEL_REPORT_DISABLED","Esta experiencia no tiene informes habilitados.");
 const config:PanelConfig=parsed,reporting=parsed.reporting;
 const modules=config.modules.filter(m=>reporting.moduleIds.includes(m.id));
 // The first requested dataset is selected by the configured modules, not an unrelated source.
 const first=await getApiPanel({appViewId,contractId,userId,consumerFeatures:PANEL_FEATURES,query:{datasetId:modules[0].datasetId,search:input.searchByDataset?.[modules[0].datasetId],filters:JSON.stringify(input.filters),complete:{maxSourceRows:PANEL_REPORT_LIMITS.maxSourceRows,maxOutputRows:PANEL_REPORT_LIMITS.maxRows}}});
 if(!first.ok){const body=await first.response.json();throw new PanelReportError(body.error.code,body.error.message,first.response.status);}
 if(first.data.configRevision!==input.expectedRevision)throw new PanelReportError("PANEL_REPORT_CHANGED","La configuración cambió. Actualiza el PANEL antes de preparar el informe.",409);
 const period=panelDateRange(input.filters[reporting.timeFilterId]);
 const contract=await prisma.contract.findUniqueOrThrow({where:{id:contractId},select:{name:true,presentationTimeZone:true}});
 const cutUtc=clock[0].at.toISOString(),timeZone=reporting.presentationTimeZone??contract.presentationTimeZone;
 const ids=[...new Set(modules.map(m=>m.datasetId))];const responses=new Map<string,PanelData>();
 for(const id of ids){if(id===first.data.datasets[0].id){responses.set(id,first.data);continue;}const result=await getApiPanel({appViewId,contractId,userId,consumerFeatures:PANEL_FEATURES,query:{datasetId:id,filters:JSON.stringify(input.filters),search:input.searchByDataset?.[id],complete:{maxSourceRows:PANEL_REPORT_LIMITS.maxSourceRows,maxOutputRows:PANEL_REPORT_LIMITS.maxRows}}});
  if(!result.ok){const b=await result.response.json();throw new PanelReportError(b.error.code,b.error.message,result.response.status);}responses.set(id,result.data);
 }
 // Filter labels must not depend on a matching detail row. Resolve only configured,
 // active fields and selected references, in batches within this same snapshot.
 const selectedDefinitions=config.datasets.filter(d=>ids.includes(d.id));
 const bindings=selectedDefinitions.flatMap(d=>d.filters??[]).filter(b=>b.type==="PANEL_FILTER");
 const nativeFields=await prisma.entityField.findMany({where:{id:{in:bindings.map(b=>b.fieldId)},entityTypeId:{in:selectedDefinitions.map(d=>d.source.entityTypeId)},entityType:{contractId,isActive:true},isActive:true},include:{options:{where:{isActive:true}}}});
 const fieldsById=new Map<string,Field>(nativeFields.map(f=>[f.id,f]));
 for(const response of responses.values())for(const field of response.datasets[0].schema.fields)fieldsById.set(field.id,field);
 const nativeById=new Map(nativeFields.map(f=>[f.id,f]));const targets=new Set<string>(),referenceIds=new Set<string>();
 for(const binding of bindings){const field=nativeById.get(binding.fieldId);if(field?.type!=="RELATION")continue;const target=getRelationConfig(field.config).targetEntityTypeId;if(target)targets.add(target);const value=input.filters[binding.filterId];for(const id of Array.isArray(value)?value:[value])if(typeof id==="string")referenceIds.add(id);}
 const references=referenceIds.size?await prisma.entityRecord.findMany({where:{id:{in:[...referenceIds]},entityTypeId:{in:[...targets]},entityType:{contractId,isActive:true}},select:{id:true,entityTypeId:true,displayName:true}}):[];
 const refsById=new Map(references.map(r=>[r.id,r]));
 const filterLabels=(filterIds:string[])=>filterIds.flatMap(id=>{
  const f=config.filters.find(f=>f.id===id),value=input.filters[id];if(!f||value==null||value==="")return[];
  const binding=bindings.find(b=>b.filterId===id),field=binding?fieldsById.get(binding.fieldId):undefined;
  const label=f.label??field?.name??"Filtro";
  if(f.temporal){const r=panelDateRange(value);return [`${label}: ${r.from===r.to?reportDateLabel(r.from):`Desde ${reportDateLabel(r.from)} · Hasta ${reportDateLabel(r.to)}`}`];}
  if(!field)throw new PanelReportError("PANEL_REPORT_FILTER","No se pudo acreditar la selección de un filtro del informe.");
  const selected=Array.isArray(value)?value:[value];
  const names=selected.map(v=>{
   if(field.type!=="RELATION")return reportCell(field,v,timeZone).text;
   const native=nativeById.get(field.id),target=native?getRelationConfig(native.config).targetEntityTypeId:null,ref=typeof v==="string"?refsById.get(v):undefined;
   if(!ref||ref.entityTypeId!==target)throw new PanelReportError("PANEL_REPORT_FILTER",`Revisa la selección de ${f.label??f.id}; su referencia no está disponible en este ámbito.`);
   return ref.displayName;
  });
  return [`${label}: ${names.join("; ")}`];
 });
 const tables:ReportTable[]=[],metrics:PanelReport["metrics"]=[];
 for(const panelModule of modules){const response=responses.get(panelModule.datasetId)!,data=response.datasets[0],definition=config.datasets.find(d=>d.id===panelModule.datasetId)!;
  const boundFilters=(definition.filters??[]).flatMap(b=>b.type==="PANEL_FILTER"?[b.filterId]:[]);
  const periodApplies=boundFilters.includes(reporting.timeFilterId),scope=periodApplies?"Período seleccionado":"Acumulado al corte · independiente del período";
  if(panelModule.visualization.type==="KPI"){
   const cfg=panelModule.visualization.config;const result=cfg.composition?response.moduleResults.find(x=>x.moduleId===panelModule.id):response.metrics.find(m=>m.id===cfg.metricId);
   if(!result||("reason" in result && result.reason))throw new PanelReportError("PANEL_REPORT_INCOMPLETE","No están disponibles todas las métricas del informe.");
   const value=result.value;const text=value==null?"—":typeof value==="number"?new Intl.NumberFormat("es-CL",cfg.format==="PERCENT"?{style:"percent",maximumFractionDigits:2}:cfg.format==="MONEY"?{style:"currency",currency:cfg.currencyCode??"USD"}:{maximumFractionDigits:6}).format(cfg.format==="PERCENT"&&cfg.percentScale==="WHOLE"?value/100:value):String(value);
   const mf=config.metrics.find(m=>m.id===cfg.metricId);const applied=[...new Set([...config.filters.filter(f=>f.required&&boundFilters.includes(f.id)).map(f=>f.id),...(mf?.filterIds??[])])];
   const metricCell=cfg.format==="DATE"||cfg.format==="DATETIME"?reportCell({id:panelModule.id,name:cfg.label,type:cfg.format,options:[]},value,timeZone):undefined;
   metrics.push({...(metricCell?{cell:metricCell}:{}),id:panelModule.id,label:cfg.label??panelModule.title??"Indicador",value,text:metricCell?.text??text,scope:filterLabels(applied).join(" · ")||scope});continue;
  }
  const fields=data.schema.fields;const tableConfig=panelModule.visualization.config;
  const groupColumns=[data.grouping?.primaryFieldId,data.grouping?.secondaryFieldId].flatMap(fieldId=>fieldId?[tableConfig.columns.find(c=>c.fieldId===fieldId)??{fieldId}]:[]);
  const columns=[...groupColumns,...tableConfig.columns].filter((c,i,all)=>all.findIndex(x=>x.fieldId===c.fieldId)===i);
  const resolved=columns.map(c=>{const field=fields.find(f=>f.id===c.fieldId);if(!field)throw new PanelReportError("PANEL_REPORT_FIELD","Una columna configurada ya no está disponible.");const zone="captureTime" in c&&c.captureTime?c.captureTime.timeZone:timeZone;return {column:c,field,zone};});
  const source=new Map(data.rows.map(row=>[row.id,row]));const ordered=data.grouping?data.grouping.groups.flatMap(g=>g.recordIds.map(id=>source.get(id)!)):data.rows;
  if(ordered.some(x=>!x)||new Set(ordered.map(r=>r.id)).size!==ordered.length||ordered.length!==data.rows.length)throw new PanelReportError("PANEL_REPORT_INCOMPLETE","El detalle no está completo.");
  const order=(definition.sort??[]).map(s=>`${fields.find(f=>f.id===s.fieldId)?.name??"Campo configurado"} ${s.direction.toUpperCase()}`);order.push("ID ASC · nulos al final");
  tables.push({id:panelModule.id,title:panelModule.title??definition.name??"Detalle",scope,filters:[...filterLabels(boundFilters),...(input.searchByDataset?.[definition.id]?[`Búsqueda: ${input.searchByDataset[definition.id]}`]:[])],order,columns:resolved.map(({field,column,zone})=>({id:field.id,label:("label" in column&&typeof column.label==="string"?column.label:field.name),type:field.type,...(field.type==="DATETIME"?{timeZone:zone}:{})})),rows:ordered.map(row=>({id:row.id,cells:resolved.map(({field,column,zone})=>{const cell=reportCell(field,row.values[field.id],zone,"valueDisplay" in column&&column.valueDisplay==="INTERNAL_VALUE");if(field.type==="DATE"&&cell.value&&"format" in column){if(column.format==="DD-MM-YYYY")cell.text=cell.text.replaceAll("/","-");else if(column.format==="YYYY-MM-DD")cell.text=String(cell.value);}return cell;})}))});
 }
 if(tables.reduce((n,t)=>n+t.rows.length,0)>PANEL_REPORT_LIMITS.maxRows)throw new PanelReportLimitError(`El detalle supera ${PANEL_REPORT_LIMITS.maxRows} filas entre módulos. Reduce los filtros.`);
 return {version:1,id:randomUUID(),appViewId,revision:first.data.configRevision,title:view.name,contract:contract.name,cutUtc,timeZone,period,filters:filterLabels([...new Set(bindings.map(b=>b.filterId))]),notice:PANEL_REPORT_NOTICE,metrics,tables};
}
export async function serializePanelReport(report:PanelReport,formats:("XLSX"|"PDF")[]):Promise<PanelReportPacket>{
 const files:PanelReportPacket["files"]=[];for(const format of formats){const buffer=format==="XLSX"?await panelReportXlsx(report):await panelReportPdf(report);files.push({format,name:`informe-${report.period.from}-${report.period.to}.${format.toLowerCase()}`,mime:format==="XLSX"?"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"application/pdf",base64:buffer.toString("base64"),sha256:createHash("sha256").update(buffer).digest("hex")});}
 const packet={report,files};if(Buffer.byteLength(JSON.stringify(packet))>PANEL_REPORT_LIMITS.maxBytes)throw new PanelReportLimitError("El informe supera el tamaño de descarga permitido. Reduce el período o los filtros.");return packet;
}
