import { Prisma, type PrismaClient } from "@prisma/client";
import {seedLocalPanel,panelLocalScope as s} from "./panel-local-seed";
import {panelFixtureIds as i,panelFixtureConfig} from "./panel-local-fixture";
export const panelExportFields={capture:"local_panel_capture",tags:"local_panel_tags"};
export async function seedPanelExport(p:PrismaClient){
 if(await p.appView.count({where:{id:s.view}}))return;
 await seedLocalPanel(p);const f=panelExportFields;
 await p.entityField.create({data:{id:f.capture,entityTypeId:i.events,key:f.capture,name:"Instante original",type:"DATETIME",sortOrder:6}});
 await p.entityField.create({data:{id:f.tags,entityTypeId:i.events,key:f.tags,name:"Etiquetas vinculadas",type:"RELATION",config:{targetEntityTypeId:i.workers,relationKind:"MANY"},sortOrder:7}});
 for(const [n,at]of [[1,"2026-11-18T01:00:00.123Z"],[2,"2026-11-18T01:00:00.123Z"],[4,"2026-11-17T20:00:00.123Z"],[5,"2026-11-17T01:00:00.123Z"]] as const)await p.entityValue.create({data:{entityRecordId:`local_event_${n}`,entityFieldId:f.capture,dateValue:new Date(at)}});
 await p.entityRelation.createMany({data:[{sourceRecordId:"local_event_1",sourceFieldId:f.tags,targetRecordId:"local_person_1"},{sourceRecordId:"local_event_1",sourceFieldId:f.tags,targetRecordId:"local_person_2"},{sourceRecordId:"local_event_2",sourceFieldId:f.tags,targetRecordId:"local_person_2"}]});
 const raw=panelFixtureConfig();const cfg=raw as unknown as {filters:{temporal?:unknown}[];datasets:{sort?:unknown;filters:unknown[];transformation:{fieldIds:string[]}}[];modules:{visualization:{type:string;config:{columns?:{fieldId:string}[]}}}[];reporting?:unknown};
 cfg.filters[0].temporal={modes:["DAY","PERIOD"],initialMode:"DAY"};cfg.datasets[0].filters=[{type:"PANEL_FILTER",filterId:"day",fieldId:i.date,operator:"DATE_RANGE"}];cfg.datasets[0].sort=[{fieldId:i.date,direction:"desc"},{fieldId:f.capture,direction:"desc"}];cfg.datasets[0].transformation.fieldIds.push(f.capture,f.tags);
 cfg.datasets[1].sort=[{fieldId:i.initial,direction:"asc"},{fieldId:i.code,direction:"asc"}];
 cfg.modules.find(m=>m.visualization.type==="TABLE")!.visualization.config.columns!.push({fieldId:f.capture},{fieldId:f.tags});
 cfg.reporting={enabled:true,formats:["XLSX","PDF"],timeFilterId:"day",presentationTimeZone:"UTC",moduleIds:raw.modules.map(m=>m.id)};
 await p.appView.update({where:{id:s.view},data:{config:cfg as unknown as Prisma.InputJsonValue}});
 await p.entityType.update({where:{id:i.events},data:{recordListConfig:{version:1,sort:[{fieldId:i.date,direction:"asc"}]}}});
 await p.entityValue.updateMany({where:{entityRecordId:"local_person_1",entityFieldId:i.identifier},data:{textValue:"000041"}});
}
