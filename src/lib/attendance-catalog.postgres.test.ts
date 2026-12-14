import {beforeAll,afterAll,describe,expect,it} from "vitest";
import {prisma} from "./prisma";
import {readAttendanceCatalog} from "./attendance-catalog";
const suite=process.env.CATALOG_DELTA_PG==="1"?describe.sequential:describe.skip;
const ids={org:"new-delta-org",user:"new-delta-user",app:"new-delta-app",contractId:"new-delta-contract",appViewId:"new-delta-view",source:"new-delta-people",target:"new-delta-events",person:"new-delta-person",date:"new-delta-date",state:"new-delta-state",option:"new-delta-present"};
const input={appId:ids.app,userId:ids.user,contractId:ids.contractId,appViewId:ids.appViewId,since:null as string|null,expected:null as string|null,page:1};
let revision:string;
suite("Attendance catalog on isolated PostgreSQL",()=>{
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL!);if(url.hostname!=="127.0.0.1" || url.port!=="19432" || url.pathname!=="/catalog_delta_new")throw Error("ISOLATED_DATABASE_REQUIRED");
  await prisma.organization.create({data:{id:ids.org,name:"Synthetic delta",slug:ids.org}});
  await prisma.user.create({data:{id:ids.user,email:"new-delta@example.invalid",passwordHash:"synthetic-unusable-password"}});
  await prisma.membership.create({data:{userId:ids.user,organizationId:ids.org,role:"ADMIN"}});
  await prisma.contract.create({data:{id:ids.contractId,organizationId:ids.org,name:"Synthetic delta",code:ids.contractId,slug:ids.contractId}});
  await prisma.externalApp.create({data:{id:ids.app,organizationId:ids.org,name:"Synthetic delta app",clientId:"new-delta-client",slug:ids.app}});
  await prisma.entityType.createMany({data:[{id:ids.source,contractId:ids.contractId,name:"Synthetic people",slug:ids.source},{id:ids.target,contractId:ids.contractId,name:"Synthetic events",slug:ids.target,nature:"TRANSACTION"}]});
  await prisma.entityField.create({data:{id:"new-delta-code",entityTypeId:ids.source,name:"Synthetic code",key:"code",type:"TEXT",searchable:true}});
  for(const field of [{id:ids.person,name:"Person",key:"person",type:"RELATION" as const,config:{targetEntityTypeId:ids.source,relationKind:"ONE"}},{id:ids.date,name:"Day",key:"date",type:"DATE" as const},{id:ids.state,name:"State",key:"state",type:"SELECT" as const}])await prisma.entityField.create({data:{...field,entityTypeId:ids.target,required:true}});
  await prisma.fieldOption.create({data:{id:ids.option,entityFieldId:ids.state,label:"Synthetic present",value:"PRESENTE"}});
  await prisma.appView.create({data:{id:ids.appViewId,contractId:ids.contractId,name:"Synthetic attendance",slug:ids.appViewId,type:"WORKFLOW",config:{workflowKey:"attendance",sourceEntityTypeId:ids.source,targetEntityTypeId:ids.target,personFieldId:ids.person,dateFieldId:ids.date,statusFieldId:ids.state,defaultCheckInOptionId:ids.option,statuses:[{optionId:ids.option,status:"PRESENTE"}]}}});
  await prisma.userAppViewAccess.create({data:{userId:ids.user,contractId:ids.contractId,appViewId:ids.appViewId}});
  await prisma.entityRecord.createMany({data:Array.from({length:201},(_,n)=>({id:"new-delta-person-"+String(n).padStart(4,"0"),entityTypeId:ids.source,displayName:"Synthetic person "+n}))});
 });
 afterAll(async()=>{await prisma.$disconnect();});
 it("returns a complete revision-bound initial catalog and an unchanged small response",async()=>{
  const first=await readAttendanceCatalog(input);expect(first.ok).toBe(true);if(!first.ok)throw Error(await first.response.text());expect(first.data.mode).toBe("full");expect(first.data.records).toHaveLength(100);expect(first.data.total).toBe(201);revision=first.data.revision;
  const second=await readAttendanceCatalog({...input,expected:revision,page:2});if(!second.ok)throw Error(await second.response.text());expect(second.data.records).toHaveLength(100);expect(second.data.complete).toBe(false);
  const third=await readAttendanceCatalog({...input,expected:revision,page:3});if(!third.ok)throw Error(await third.response.text());expect(third.data.records).toHaveLength(1);expect(third.data.complete).toBe(true);
  const unchanged=await readAttendanceCatalog({...input,since:revision});if(!unchanged.ok)throw Error(await unchanged.response.text());expect(unchanged.data.mode).toBe("unchanged");expect(unchanged.data.records).toEqual([]);expect(unchanged.data.tombstones).toEqual([]);expect(JSON.stringify(unchanged.data).length).toBeLessThan(JSON.stringify(first.data).length);
 });
 it("returns only addition, modification and explicit deletion, rejecting stale page revisions",async()=>{
  await prisma.entityRecord.create({data:{id:"new-delta-added",entityTypeId:ids.source,displayName:"Synthetic addition"}});
  await prisma.entityValue.create({data:{entityRecordId:"new-delta-person-0000",entityFieldId:"new-delta-code",textValue:"SYNTHETIC-CHANGED"}});
  await prisma.entityRecord.delete({where:{id:"new-delta-person-0001"}});
  const result=await readAttendanceCatalog({...input,since:revision});expect(result.ok).toBe(true);if(!result.ok)throw Error(await result.response.text());expect(result.data.mode).toBe("delta");expect(result.data.total).toBe(3);expect(result.data.records.map(x=>x.id)).toEqual(["new-delta-added","new-delta-person-0000"]);expect(result.data.records[1].values.code).toBe("SYNTHETIC-CHANGED");expect(result.data.tombstones).toEqual(["new-delta-person-0001"]);expect(result.data.complete).toBe(true);
  await expect(readAttendanceCatalog({...input,expected:revision,page:2})).rejects.toThrow("CATALOG_REVISION_CHANGED");revision=result.data.revision;
 });
 it("does not invalidate the people revision on an unrelated attendance target write",async()=>{
  await prisma.entityRecord.create({data:{id:"new-delta-unrelated-event",entityTypeId:ids.target,displayName:"Synthetic event"}});
  const result=await readAttendanceCatalog({...input,since:revision});if(!result.ok)throw Error(await result.response.text());expect(result.data.mode).toBe("unchanged");expect(result.data.records).toEqual([]);
 });
 it("does not expose another contract or unassigned AppView",async()=>{
  const result=await readAttendanceCatalog({...input,contractId:"foreign-contract"});expect(result.ok).toBe(false);
 });

 it("retires the old cursor when the same view leaves Attendance, source changes untracked, and the view returns",async()=>{
  const original=await prisma.appView.findUniqueOrThrow({where:{id:ids.appViewId}});
  const before=await readAttendanceCatalog({...input,since:revision});if(!before.ok)throw Error(await before.response.text());expect(before.data.mode).toBe("unchanged");
  const historyBefore=await prisma.$queryRaw<Array<{n:bigint}>>`SELECT count(*) AS n FROM "AttendanceCatalogChange" WHERE "entityTypeId"=${ids.source}`;
  await prisma.appView.update({where:{id:ids.appViewId},data:{type:"RECORDS",config:{entityTypeId:ids.source}}});
  await prisma.entityValue.update({where:{entityRecordId_entityFieldId:{entityRecordId:"new-delta-person-0000",entityFieldId:"new-delta-code"}},data:{textValue:"SYNTHETIC-RETIRED-EDIT"}});
  await prisma.entityRecord.delete({where:{id:"new-delta-person-0002"}});
  const historyAfter=await prisma.$queryRaw<Array<{n:bigint}>>`SELECT count(*) AS n FROM "AttendanceCatalogChange" WHERE "entityTypeId"=${ids.source}`;
  expect(historyAfter).toEqual(historyBefore);
  await prisma.appView.update({where:{id:ids.appViewId},data:{type:original.type,config:original.config!}});
  const fresh=await readAttendanceCatalog({...input,since:revision});if(!fresh.ok)throw Error(await fresh.response.text());expect(fresh.data.mode).toBe("full");expect(fresh.data.revision).not.toBe(revision);
  const records=[...fresh.data.records];for(let p=2;!((p-1)*100>=fresh.data.total);p++){const next=await readAttendanceCatalog({...input,since:revision,expected:fresh.data.revision,page:p});if(!next.ok)throw Error(await next.response.text());expect(next.data.mode).toBe("full");records.push(...next.data.records);}
  const core=await prisma.entityRecord.findMany({where:{entityTypeId:ids.source},orderBy:{id:"asc"},select:{id:true}});expect(records.map(x=>x.id)).toEqual(core.map(x=>x.id));expect(records.map(x=>x.id)).not.toContain("new-delta-person-0002");expect(records.find(x=>x.id==="new-delta-person-0000")?.values.code).toBe("SYNTHETIC-RETIRED-EDIT");expect(historyAfter).toEqual(historyBefore);revision=fresh.data.revision;
 });
 it("keeps the canonical epoch while another Attendance view still tracks the source, and invalidates even an unchanged retirement",async()=>{
  const original=await prisma.appView.findUniqueOrThrow({where:{id:ids.appViewId}});const second="new-delta-view-second";
  await prisma.appView.create({data:{id:second,contractId:ids.contractId,name:"Synthetic second",slug:second,type:original.type,config:original.config!}});await prisma.userAppViewAccess.create({data:{userId:ids.user,contractId:ids.contractId,appViewId:second}});
  const base=await readAttendanceCatalog({...input,since:null});if(!base.ok)throw Error(await base.response.text());const baseEpoch=JSON.parse(Buffer.from(base.data.revision,"base64url").toString()).epoch;
  await prisma.appView.update({where:{id:ids.appViewId},data:{type:"RECORDS",config:{entityTypeId:ids.source}}});
  await prisma.entityRecord.update({where:{id:"new-delta-person-0000"},data:{displayName:"Synthetic tracked by second view"}});
  await prisma.appView.update({where:{id:ids.appViewId},data:{type:original.type,config:original.config!}});
  const delta=await readAttendanceCatalog({...input,since:base.data.revision});if(!delta.ok)throw Error(await delta.response.text());expect(delta.data.mode).toBe("delta");expect(JSON.parse(Buffer.from(delta.data.revision,"base64url").toString()).epoch).toBe(baseEpoch);expect(delta.data.records.map(x=>x.id)).toEqual(["new-delta-person-0000"]);
  await prisma.appView.updateMany({where:{id:{in:[ids.appViewId,second]}},data:{type:"RECORDS",config:{entityTypeId:ids.source}}});
  await prisma.appView.update({where:{id:ids.appViewId},data:{type:original.type,config:original.config!}});
  const reincorporated=await readAttendanceCatalog({...input,since:delta.data.revision});if(!reincorporated.ok)throw Error(await reincorporated.response.text());expect(reincorporated.data.mode).toBe("full");expect(JSON.parse(Buffer.from(reincorporated.data.revision,"base64url").toString()).epoch).not.toBe(baseEpoch);
 });
});
