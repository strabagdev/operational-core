import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "./prisma";
import { updateContractForAdmin } from "./contract-admin";
import { getAuthorizedEntityRecord } from "./entity-records";
import { formatPresentationDateTime } from "./presentation-time-zone";
const enabled=process.env.CONTRACT_TIME_ZONE_PG==="1";
let isolated=false;
const key=`tz_pg_${Date.now()}`,id=(name:string)=>`${key}_${name}`;
const originalInstant=new Date("2026-11-22T03:09:28.241Z");
async function snapshot(){return{records:await prisma.entityRecord.findMany({where:{entityTypeId:id("entity")},include:{values:{orderBy:{id:"asc"}},outgoingRelations:{orderBy:{id:"asc"}}},orderBy:{id:"asc"}}),views:await prisma.appView.findMany({where:{contractId:id("contract")},orderBy:{id:"asc"}})};}
describe.skipIf(!enabled)("contract presentation zone with isolated PostgreSQL",()=>{
 beforeAll(async()=>{
  const u=new URL(process.env.DATABASE_URL??"");if(u.hostname!=="127.0.0.1"||u.port!=="19622"||u.pathname!=="/opco_contract_timezone")throw Error("ISOLATED_CONTRACT_TIME_ZONE_DATABASE_REQUIRED");
  isolated=true;
  await prisma.organization.create({data:{id:id("org"),name:"Synthetic timezone test",slug:id("org")}});
  for(const user of["admin","member","outsider"])await prisma.user.create({data:{id:id(user),email:`${id(user)}@example.invalid`}});
  for(const[user,role]of[["admin","ADMIN"],["member","MEMBER"]]as const)await prisma.membership.create({data:{userId:id(user),organizationId:id("org"),role}});
  for(const c of["contract","other"])await prisma.contract.create({data:{id:id(c),organizationId:id("org"),name:"Synthetic",code:id(c),slug:id(c)}});
  await prisma.entityType.create({data:{id:id("entity"),contractId:id("contract"),name:"Synthetic record",slug:id("entity")}});
  for(const[field,type]of[["day","DATE"],["capture","DATETIME"]]as const)await prisma.entityField.create({data:{id:id(field),entityTypeId:id("entity"),name:field,key:field,type}});
  await prisma.entityRecord.create({data:{id:id("record"),entityTypeId:id("entity"),displayName:"Synthetic only",createdAt:originalInstant,updatedAt:originalInstant,values:{create:[{entityFieldId:id("day"),dateValue:new Date("2026-11-22T00:00:00Z")},{entityFieldId:id("capture"),dateValue:originalInstant}]}}});
  for(const[name,type,config]of[["attendance","WORKFLOW",{workflowKey:"attendance",captureTime:{fieldId:id("capture"),timeZone:"Europe/Paris"}}],["panel","PANEL",{schemaVersion:1,configuredTimeZone:"Asia/Tokyo"}]]as const)await prisma.appView.create({data:{id:id(name),contractId:id("contract"),name,slug:id(name),type,config}});
 });
 afterAll(async()=>{if(!isolated)return;await prisma.auditEvent.deleteMany({where:{contractId:{in:[id("contract"),id("other")]}}});await prisma.organization.delete({where:{id:id("org")}});await prisma.user.deleteMany({where:{id:{in:[id("admin"),id("member"),id("outsider")]}}});await prisma.$disconnect();});
 it("uses UTC for legacy and new contracts until a zone is explicitly saved",async()=>{expect((await prisma.contract.findUniqueOrThrow({where:{id:id("contract")}})).presentationTimeZone).toBe("UTC");});
 it("saves and audits the zone while all business data and experience zones remain byte-equivalent",async()=>{
  const before=await snapshot();const saved=await updateContractForAdmin(id("admin"),id("contract"),{name:"Synthetic",code:id("contract"),status:"ACTIVE",presentationTimeZone:"America/Santiago"});expect(saved?.presentationTimeZone).toBe("America/Santiago");expect(await snapshot()).toEqual(before);
  const audit=await prisma.auditEvent.findFirstOrThrow({where:{contractId:id("contract"),action:"CONTRACT_UPDATED"},include:{changes:true}});expect(audit.changes).toEqual([expect.objectContaining({fieldName:"Zona de presentación",oldValue:"UTC",newValue:"America/Santiago"})]);
 });
 it("loads the selected zone in the normal authorized record query without altering its instant",async()=>{
  const result=await getAuthorizedEntityRecord(id("contract"),id("entity"),id("record"),id("admin"));expect(result?.contract.presentationTimeZone).toBe("America/Santiago");expect(result?.record.createdAt.toISOString()).toBe(originalInstant.toISOString());expect(formatPresentationDateTime(result!.record.createdAt,result?.contract.presentationTimeZone)).toBe("22-11-2026, 00:09:28 America/Santiago (UTC-03:00)");expect((await prisma.contract.findUniqueOrThrow({where:{id:id("other")}})).presentationTimeZone).toBe("UTC");
 });
 it("preserves the zone when an old editor omits it and does not update any record timestamp",async()=>{
  const before=await snapshot();await updateContractForAdmin(id("admin"),id("contract"),{name:"Synthetic renamed",code:id("contract"),status:"ACTIVE"});expect((await prisma.contract.findUniqueOrThrow({where:{id:id("contract")}})).presentationTimeZone).toBe("America/Santiago");expect(await snapshot()).toEqual(before);
 });
 it("rejects members, another organization and invalid IANA input without mutations",async()=>{
  const before=await snapshot(),saved=await prisma.contract.findUniqueOrThrow({where:{id:id("contract")}});
  for(const user of["member","outsider"])expect(await updateContractForAdmin(id(user),id("contract"),{name:"Must not change",code:id("contract"),status:"ACTIVE",presentationTimeZone:"UTC"})).toBeNull();
  await expect(updateContractForAdmin(id("admin"),id("contract"),{name:"Must not change",code:id("contract"),status:"ACTIVE",presentationTimeZone:"-03:00"})).rejects.toThrow("zona IANA");expect(await prisma.contract.findUniqueOrThrow({where:{id:id("contract")}})).toEqual(saved);expect(await snapshot()).toEqual(before);
 });
});
