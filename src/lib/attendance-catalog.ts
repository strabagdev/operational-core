import {getRelationConfig} from "./field-validation";
import { prisma, withPrismaReadSnapshot } from "./prisma";
import { getAttendanceWorkflowContext } from "./attendance-workflow";
import { getApiEntityDefinition } from "./api-entities";
import { serializeApiEntityRecord } from "./api-entity-serializer";
import { buildOfflineManifest, offlineManifestHash } from "./offline-manifest";

export type CatalogRevision = { version: 1; scope: string; epoch: string; sequence: string };
export function decodeCatalogRevision(value: string | null): CatalogRevision | null {
  if (!value || value.length > 4096) return null;
  try {
    const v=JSON.parse(Buffer.from(value,"base64url").toString("utf8"));
    return v.version===1 && typeof v.scope==="string" && typeof v.epoch==="string" && typeof v.sequence==="string" && /^(0|[1-9]\d{0,19})$/.test(v.sequence) ? v : null;
  } catch { return null; }
}
export function catalogMode(base: CatalogRevision | null, current: CatalogRevision) {
  if (!base || base.scope!==current.scope || base.epoch!==current.epoch || BigInt(base.sequence)>BigInt(current.sequence)) return "full" as const;
  return base.sequence===current.sequence ? "unchanged" as const : "delta" as const;
}
export async function readAttendanceCatalog(input: { appId:string; userId:string; contractId:string; appViewId:string; since:string|null; expected:string|null; page:number }) {
  if (!Number.isSafeInteger(input.page) || input.page<1 || input.page>1000000 || (input.page>1 && !input.expected)) throw Error("CATALOG_INVALID_PAGE");
  return withPrismaReadSnapshot(async tx=>{
    const context=await getAttendanceWorkflowContext(input);
    if (!context.ok) return context;
    const entityId=context.context.sourceEntityType.id;
    const manifest=await buildOfflineManifest(tx,{appId:input.appId,userId:input.userId,contractId:input.contractId},{version:1,appViewIds:[input.appViewId]},{entityTypeIds:[entityId]});
    if (!manifest.tracking.dependenciesResolved || !manifest.readBindingVector.available) throw Error("CATALOG_DEPENDENCIES_UNAVAILABLE");
    const definition=await getApiEntityDefinition(input.contractId,entityId);
    if (!definition) throw Error("CATALOG_SOURCE_UNAVAILABLE");
    const rows=await tx.$queryRaw<Array<{epoch:string;revision:bigint}>>`SELECT epoch,revision FROM "AttendanceCatalogRevision" WHERE "entityTypeId"=${entityId}`;
    if (rows.length!==1) throw Error("CATALOG_HISTORY_UNAVAILABLE");
    // Source data is tracked record by record. Other dependencies/definitions require
    // a full refresh when changed, including labels projected through relations.
    const catalogDependencies=new Set<string>([entityId]),queue=[definition];
    while(queue.length){
      const item=queue.shift()!;
      for(const field of item.fields.filter(field=>field.type==="RELATION")){
        const target=getRelationConfig(field.config).targetEntityTypeId;
        if(!target)throw Error("CATALOG_DEPENDENCY_UNAVAILABLE");
        if(!catalogDependencies.has(target)){
          const related=await getApiEntityDefinition(input.contractId,target);
          if(!related)throw Error("CATALOG_DEPENDENCY_UNAVAILABLE");
          catalogDependencies.add(target);queue.push(related);
        }
      }
    }
    // Data projection is entity-wide, not AppView-filtered. Keep the complete
    // application/user/contract authorization fingerprint and source dependencies.
    // Each requesting view is still authorized above and bound in every page.
    const scope=offlineManifestHash({scope:manifest.scope,entityId,definition,
      dependencies:manifest.entities.filter(x=>catalogDependencies.has(x.entityTypeId)).map(x=>({...x,dataRevision:x.entityTypeId===entityId?null:x.dataRevision}))});
    const current:CatalogRevision={version:1,scope,epoch:rows[0].epoch,sequence:String(rows[0].revision)};
    const revision=Buffer.from(JSON.stringify(current)).toString("base64url");
    if (input.expected && input.expected!==revision) throw Error("CATALOG_REVISION_CHANGED");
    const base=decodeCatalogRevision(input.since), mode=catalogMode(base,current), pageSize=100;
    const common={version:1 as const,contractId:input.contractId,appViewId:input.appViewId,entityTypeId:entityId,revision,baseRevision:input.since,mode};
    if(mode==="unchanged") return {ok:true as const,data:{...common,page:1,pageSize,total:0,complete:true,records:[],tombstones:[]}};
    let ids:string[], total:number;
    if(mode==="full") {
      total=await prisma.entityRecord.count({where:{entityTypeId:entityId}});
      ids=(await prisma.entityRecord.findMany({where:{entityTypeId:entityId},select:{id:true},orderBy:{id:"asc"},skip:(input.page-1)*pageSize,take:pageSize})).map(x=>x.id);
    } else {
      const changes=await tx.$queryRaw<Array<{recordId:string}>>`SELECT DISTINCT "recordId" FROM "AttendanceCatalogChange" WHERE "entityTypeId"=${entityId} AND revision>${BigInt(base!.sequence)} AND revision<=${rows[0].revision} ORDER BY "recordId"`;
      total=changes.length;ids=changes.slice((input.page-1)*pageSize,input.page*pageSize).map(x=>x.recordId);
    }
    if(input.page>1 && ids.length===0) throw Error("CATALOG_INVALID_PAGE");
    const records=await prisma.entityRecord.findMany({where:{entityTypeId:entityId,id:{in:ids}},include:{values:true,outgoingRelations:{include:{targetRecord:{select:{id:true,displayName:true,entityTypeId:true}}}}},orderBy:{id:"asc"}});
    const present=new Set(records.map(x=>x.id));
    return {ok:true as const,data:{...common,page:input.page,pageSize,total,complete:input.page*pageSize>=total,
      records:records.map(record=>serializeApiEntityRecord({fields:definition.fields,record})),tombstones:ids.filter(id=>!present.has(id))}};
  });
}
