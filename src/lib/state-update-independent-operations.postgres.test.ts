import { assertSyncCriticalPostgresTarget } from "../test/sync-critical-postgres";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, withPrismaReadSnapshot } from "./prisma";
import {getApiPanel} from "./panels";
import {PANEL_FEATURES} from "./panel-consumer";
import {collectPanelReport,serializePanelReport} from "./panel-report";
import ExcelJS from "exceljs";
import { createAppView, updateAppView, getAppViewInput } from "./app-views";
import {operationPolicyKey} from "./operation-integrity";
import {operationalCalendarKey} from "./operational-calendar";
import { saveStateUpdateWorkflow, resolveIndependentOperation, listIndependentOperations } from "./state-update-workflow";


const auditFault = vi.hoisted(() => ({ enabled: false }));
vi.mock("./audit", async importOriginal => {
 const actual = await importOriginal<typeof import("./audit")>();
 return {...actual,createAuditEvent: async (...args: Parameters<typeof actual.createAuditEvent>) => {
  const metadata=args[1].metadata as {independentOperation?:{classification?:string}}|undefined;
  if(auditFault.enabled && metadata?.independentOperation?.classification === "EXCEPTION") throw Error("SYNTHETIC_EXCEPTION_AUDIT_FAILURE");
  return actual.createAuditEvent(...args);
 }};
});

const suite = process.env.S07_PG === "1" || process.env.VALIDATION_RECOVERY_PG === "1" ? describe.sequential : describe.skip;
const prefix = "independent_intent_" + randomUUID().replaceAll("-", "").slice(0, 12);
const id = (key: string) => prefix + "_" + key;
const f = Object.fromEntries(["org", "user", "denied", "operatorB", "contract", "source", "target", "catalog", "subject", "date", "status", "choice", "relation", "observation", "a", "b", "c", "one", "lot1", "lot2", "app"].map(key => [key, id(key)]));
const people = Array.from({ length: 80 }, (_, i) => id("person" + i));
const day = "2026-11-03";
let view = "", otherView = "", validated = false;
const config = () => ({ sourceEntityTypeId: f.source, targetEntityTypeId: f.target, personFieldId: f.subject, dateFieldId: f.date, statusFieldId: f.status, defaultCheckInOptionId: f.a, contextFieldIds: [f.choice, f.relation], observationFieldId: f.observation });
const body = (key: string, person = people[0], change: Record<string, unknown> = {}) => ({ clientRequestId: id(key), subjectRecordId: person, date: day, states: { [f.status]: f.a }, extraValues: { [f.choice]: "one", [f.relation]: f.lot1, [f.observation]: "Synthetic observation" }, ...change });
const save = (command: Record<string,unknown>, appViewId = view, userId = f.user) => saveStateUpdateWorkflow({ appId: f.app, appViewId, contractId: f.contract, userId, body: command });
function result(response: Awaited<ReturnType<typeof save>>) { if (!response.ok) throw Error("Synthetic request rejected"); return response.data.result; }
async function rows(person: string, date = day) { return prisma.entityRecord.findMany({ where: { entityTypeId: f.target, outgoingRelations: { some: { sourceFieldId: f.subject, targetRecordId: person } }, values: { some: { entityFieldId: f.date, dateValue: new Date(date + "T00:00:00Z") } } }, include: { outgoingRelations: true, values: true } }); }

suite("legacy write identity on validated local PostgreSQL", () => {
 beforeAll(async () => {
  if (process.env.VALIDATION_RECOVERY_PG === "1") {
    const url=new URL(process.env.DATABASE_URL??"");
    if(url.hostname!=="127.0.0.1" || url.port!=="25432" || url.pathname!=="/lf_test" || url.username!=="lf_owner" || url.searchParams.get("schema")!=="lf_v3_offline") throw Error("ISOLATED_VALIDATION_RECOVERY_TARGET_REQUIRED");
    const [target]=await prisma.$queryRaw<Array<{database:string;role:string;schema:string}>>`SELECT current_database() AS database,current_user AS role,current_schema() AS schema`;
    expect(target).toEqual({database:"lf_test",role:"lf_owner",schema:"lf_v3_offline"});
  } else if (!(await assertSyncCriticalPostgresTarget())) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (url.hostname !== "127.0.0.1" || url.port !== "5432" || url.pathname !== "/opco_development" || decodeURIComponent(url.username) !== "opco_dev") throw Error("LOCAL_DATABASE_REQUIRED");
  const [connection] = await prisma.$queryRaw<Array<{ database: string; role: string; address: string }>>`SELECT current_database() AS database,current_user AS role,inet_server_addr()::text AS address`;
  expect(connection).toEqual({ database: "opco_development", role: "opco_dev", address: "127.0.0.1/32" });   }
  validated = true;
  await prisma.organization.create({ data: { id: f.org, name: "Synthetic write identity", slug: f.org } });
  for (const user of [f.user, f.denied, f.operatorB]) { await prisma.user.create({ data: { id: user, email: user + "@example.invalid", passwordHash: "no-login-synthetic" } }); await prisma.membership.create({ data: { userId: user, organizationId: f.org, role: user === f.user ? "ADMIN" : "MEMBER" } }); }
  await prisma.contract.create({ data: { id: f.contract, organizationId: f.org, name: "Synthetic contract", code: f.contract, slug: f.contract } });
  await prisma.externalApp.create({ data: { id: f.app, organizationId: f.org, name: "Synthetic app", clientId: id("client"), slug: f.app } });
  await prisma.entityType.createMany({ data: [f.source, f.target, f.catalog].map(entity => ({ id: entity, contractId: f.contract, name: entity, slug: entity, nature: entity === f.target ? "TRANSACTION" : "MASTER" })) });
  for (const field of [
   { id: f.subject, key: "subject", type: "RELATION" as const, required: true, config: { targetEntityTypeId: f.source, relationKind: "ONE" } },
   { id: f.date, key: "date", type: "DATE" as const, required: true, config: {} },
   { id: f.status, key: "state", type: "SELECT" as const, required: true, config: {} },
   { id: f.choice, key: "choice", type: "SELECT" as const, required: true, config: {} },
   { id: f.relation, key: "relation", type: "RELATION" as const, required: true, config: { targetEntityTypeId: f.catalog, relationKind: "ONE" } },
   { id: f.observation, key: "observation", type: "TEXTAREA" as const, required: false, config: {} },
  ]) await prisma.entityField.create({ data: { ...field, name: field.key, entityTypeId: f.target } });
  await prisma.fieldOption.createMany({ data: [{ id: f.a, entityFieldId: f.status, label: "A", value: "a" }, { id: f.b, entityFieldId: f.status, label: "B", value: "b" }, { id: f.c, entityFieldId: f.status, label: "C", value: "c" }, { id: f.one, entityFieldId: f.choice, label: "One", value: "one" }] });
  await prisma.entityRecord.createMany({ data: [...people.map(person => ({ id: person, entityTypeId: f.source, displayName: "Synthetic subject" })), ...[f.lot1, f.lot2].map(lot => ({ id: lot, entityTypeId: f.catalog, displayName: "Synthetic catalog" }))] });
  for (const key of ["view", "other_view"]) {
   const form = new FormData();
   for (const [k, value] of Object.entries({ ...config(), type: "WORKFLOW", workflowKey: "attendance", name: id(key), slug: id(key).replaceAll("_", "-"), active: "on" })) if (typeof value === "string") form.set(k, value);
   for (const field of config().contextFieldIds) form.append("contextFieldIds", field);
   const appView = await createAppView(f.contract, f.user, getAppViewInput(form)); if (!appView) throw Error("Synthetic view rejected");
   await prisma.userAppViewAccess.create({ data: { appViewId: appView.id, userId: f.user, contractId: f.contract } });
   await prisma.userAppViewAccess.create({data:{appViewId:appView.id,userId:f.operatorB,contractId:f.contract}});
   if (key === "view") view = appView.id; else otherView = appView.id;
  }
 });
 afterAll(async () => {
  vi.restoreAllMocks();
  if (validated) { await prisma.stateUpdateIdentitySlot.deleteMany({where:{definition:{targetEntityType:{contractId:f.contract}}}});await prisma.stateUpdateIdentityDefinition.deleteMany({where:{targetEntityType:{contractId:f.contract}}});await prisma.apiIdempotencyKey.deleteMany({ where: { contractId: f.contract } }); await prisma.auditEvent.deleteMany({ where: { contractId: f.contract } }); await prisma.entityRelation.deleteMany({ where: { sourceRecord: { entityType: { contractId: f.contract } } } }); await prisma.organization.deleteMany({ where: { id: f.org } }); await prisma.user.deleteMany({ where: { id: { in: [f.user, f.denied, f.operatorB] } } }); }
  await prisma.$disconnect();
 });
 it("FACT: identical independent commands conflict instead of borrowing the first intention", async () => {
  const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});
  await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),operationIntegrity:{version:1,semantics:"FACT",allowAdditionalResolution:true}}}});
  const first=result(await save(body("fact_A"))),second=result(await save(body("fact_B")));
  expect(first.result).toBe("CREATED");expect(second.result).toBe("CONFLICT");
  expect(await rows(people[0])).toHaveLength(1);
  expect(result(await save(body("fact_A")))).toEqual(first);
 });

 async function fact(){const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),operationIntegrity:{version:1,semantics:"FACT",allowAdditionalResolution:true}}}});}
 async function collide(person:string,tag:string){await fact();const a=result(await save(body(tag+"_A",person))),b=result(await save(body(tag+"_B",person),view,f.operatorB));expect(a.result).toBe("CREATED");expect(b.result).toBe("CONFLICT");if(b.result!=="CONFLICT"||!b.operationReceipt)throw Error("Missing own conflict proof");return {a,b,key:id(tag+"_B"),command:{version:1,clientRequestId:id(tag+"_B"),expectedRecordId:b.existing.recordId,expectedUpdatedAt:b.existing.updatedAt,policyKey:b.operationReceipt.policyKey}};}
 const decide=(body:Record<string,unknown>,userId=f.operatorB)=>resolveIndependentOperation({appId:f.app,contractId:f.contract,appViewId:view,userId,body});
 it("confirms an additional physical fact, preserves A and the original B command, and replays the decision exactly",async()=>{
  const x=await collide(people[1],"additional");const before=await rows(people[1]);const request={...x.command,action:"CONFIRM_ADDITIONAL"};const accepted=await decide(request);expect(accepted.ok).toBe(true);if(!accepted.ok)throw Error("Rejected resolution");
  expect(await rows(people[1])).toHaveLength(2);expect((await rows(people[1])).find(row=>row.id===before[0].id)).toEqual(before[0]);expect(await decide(request)).toEqual(accepted);
  expect(result(await save(body("additional_B",people[1]),view,f.operatorB))).toEqual(x.b);
  const audits=await prisma.auditEvent.findMany({where:{contractId:f.contract,entityRecordId:{in:(await rows(people[1])).map(row=>row.id)},action:"RECORD_CREATED"}});expect(audits).toHaveLength(2);expect(audits.find(row=>(row.metadata as {independentOperation?:{classification:string}})?.independentOperation?.classification==="EXCEPTION")?.actorUserId).toBe(f.operatorB);
 });
 it("explicit discard is durable and idempotent without another business record",async()=>{
  const x=await collide(people[2],"discard");const request={...x.command,action:"DISCARD"};const accepted=await decide(request);expect(accepted.ok).toBe(true);expect(await decide(request)).toEqual(accepted);expect(await rows(people[2])).toHaveLength(1);
  const list=await listIndependentOperations({appId:f.app,contractId:f.contract,appViewId:view,userId:f.operatorB});expect(list.ok).toBe(true);if(!list.ok)throw Error("Missing owned ledger");expect(list.data.items.find(row=>row.clientRequestId===x.key)?.resolution).toMatchObject({action:"DISCARD",resolverUserId:f.operatorB,result:{result:"DISCARDED"}});
 });
 it("two contradictory resolutions serialize to one immutable decision",async()=>{
  const x=await collide(people[3],"contradict");const responses=await Promise.all([decide({...x.command,action:"CONFIRM_ADDITIONAL"}),decide({...x.command,action:"DISCARD"})]);expect(responses.filter(r=>r.ok)).toHaveLength(1);expect(responses.filter(r=>!r.ok)).toHaveLength(1);expect(await prisma.apiIdempotencyKey.count({where:{clientRequestId:x.key,operation:{startsWith:"workflow:state-update-resolution:"}}})).toBe(1);expect((await rows(people[3])).length).toBeLessThanOrEqual(2);const rejected=await prisma.apiIdempotencyKey.findMany({where:{clientRequestId:x.key,operation:{startsWith:"workflow:state-update-resolution-rejection:"}}});expect(rejected).toHaveLength(1);expect(rejected[0].responseBody).toMatchObject({intentRequestId:x.key,operatorUserId:f.operatorB,outcome:"REJECTED",policyKey:x.command.policyKey});const owned=await listIndependentOperations({appId:f.app,contractId:f.contract,appViewId:view,userId:f.operatorB});expect(owned.ok).toBe(true);if(!owned.ok)throw Error("Missing owned rejected decision");expect(owned.data.items.find(item=>item.clientRequestId===x.key)?.rejectedResolutions).toHaveLength(1);
 });
 it("does not allow another operator or an unassigned user to resolve the intention",async()=>{
  const x=await collide(people[4],"ownership");expect((await decide({...x.command,action:"CONFIRM_ADDITIONAL"},f.user)).ok).toBe(false);expect((await decide({...x.command,action:"DISCARD"},f.denied)).ok).toBe(false);expect(await rows(people[4])).toHaveLength(1);
 });
 it("remote version changes reject an exception without replacing the frozen original",async()=>{
  const x=await collide(people[5],"changed");const changed=await prisma.entityRecord.update({where:{id:x.b.existing.recordId},data:{displayName:"Changed remotely"}});const rejected=await decide({...x.command,action:"CONFIRM_ADDITIONAL"});expect(rejected.ok).toBe(false);expect(await rows(people[5])).toHaveLength(1);expect(await prisma.apiIdempotencyKey.count({where:{clientRequestId:x.key,operation:{startsWith:"workflow:state-update-resolution:"}}})).toBe(0);
  if(rejected.ok)throw Error("Expected explicit review");const error=await rejected.response.json();expect(error.error.details.independentConflict).toMatchObject({result:"CONFLICT",existing:{recordId:changed.id,updatedAt:changed.updatedAt.toISOString()},operationReceipt:{clientRequestId:x.key,outcome:"CONFLICT"}});
  expect((await decide({...x.command,expectedUpdatedAt:changed.updatedAt.toISOString(),action:"CONFIRM_ADDITIONAL"})).ok).toBe(true);expect(await rows(people[5])).toHaveLength(2);expect((await rows(people[5])).find(r=>r.id===changed.id)?.displayName).toBe("Changed remotely");
 });
 it("normal STATE configurations retain legitimate convergence",async()=>{
  const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),operationIntegrity:{version:1,semantics:"STATE"}}}});expect(result(await save(body("state_A",people[6]))).result).toBe("CREATED");expect(result(await save(body("state_B",people[6]))).result).toBe("UNCHANGED");
 });
 it("an exception audit failure rolls back the business effect and the decision receipt together",async()=>{
  const x=await collide(people[7],"atomic_exception");auditFault.enabled=true;
  try { const rejected=await decide({...x.command,action:"CONFIRM_ADDITIONAL"}); expect(rejected.ok).toBe(false);if(!rejected.ok)expect(rejected.response.status).toBe(500); }
  finally { auditFault.enabled=false; }
  expect(await rows(people[7])).toHaveLength(1);
  expect(await prisma.apiIdempotencyKey.count({where:{clientRequestId:x.key,operation:{startsWith:"workflow:state-update-resolution:"}}})).toBe(0);
  expect((await decide({...x.command,action:"CONFIRM_ADDITIONAL"})).ok).toBe(true);
  expect(await rows(people[7])).toHaveLength(2);
 });
 it.each([
  ["different lot",{[f.relation]:f.lot2}],
  ["different observation",{[f.observation]:"Another physical fact"}],
 ] as const)("FACT retains an independent command with %s",async(_name,change)=>{
  await fact();const person=_name==="different lot"?people[8]:people[9];
  const a=result(await save(body(_name+"_A",person)));
  const b=result(await save(body(_name+"_B",person,{extraValues:{...body("unused").extraValues,...change}}),view,f.operatorB));
  expect(a.result).toBe("CREATED");expect(b.result).toBe("CONFLICT");expect(b.operationReceipt?.clientRequestId).toBe(id(_name+"_B"));
  expect(await rows(person)).toHaveLength(1);
 });
 it("does not expose another operator's received commands",async()=>{
  const x=await collide(people[10],"ledger_scope");
  const other=await listIndependentOperations({appId:f.app,contractId:f.contract,appViewId:view,userId:f.user});
  expect(other.ok).toBe(true);if(other.ok)expect(other.data.items.some(row=>row.clientRequestId===x.key)).toBe(false);
  const wrongView=await listIndependentOperations({appId:f.app,contractId:f.contract,appViewId:otherView,userId:f.operatorB});
  expect(wrongView.ok).toBe(true);if(wrongView.ok)expect(wrongView.data.items.some(row=>row.clientRequestId===x.key)).toBe(false);
 });

 it("a confirmed decision cannot be reused to point at another original or action",async()=>{
  const x=await collide(people[20],"reuse_resolution");expect((await decide({...x.command,action:"CONFIRM_ADDITIONAL"})).ok).toBe(true);
  expect((await decide({...x.command,action:"DISCARD"})).ok).toBe(false);
  expect((await decide({...x.command,expectedRecordId:"foreign-record",action:"CONFIRM_ADDITIONAL"})).ok).toBe(false);expect(await rows(people[20])).toHaveLength(2);
 });
 it("additional resolution stays blocked when configuration revokes permission; discard remains available",async()=>{
  const x=await collide(people[21],"exception_revoked");const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),operationIntegrity:{version:1,semantics:"FACT",allowAdditionalResolution:false}}}});
  expect((await decide({...x.command,action:"CONFIRM_ADDITIONAL"})).ok).toBe(false);expect(await rows(people[21])).toHaveLength(1);expect((await decide({...x.command,action:"DISCARD"})).ok).toBe(true);expect(await rows(people[21])).toHaveLength(1);
 });
 it("three independent intentions remain distinct after an exception is accepted",async()=>{
  const x=await collide(people[22],"three_intentions");expect((await decide({...x.command,action:"CONFIRM_ADDITIONAL"})).ok).toBe(true);
  const third=result(await save(body("three_C",people[22]),view,f.operatorB));expect(third.result).toBe("CONFLICT");if(third.result!=="CONFLICT")throw Error("Third intention disappeared");expect(third.existing.recordId).toBe(x.b.existing.recordId);expect(await rows(people[22])).toHaveLength(2);
 });
 it("different operational dates accept their own facts",async()=>{
  await fact();const a=result(await save(body("day_A",people[23]))),b=result(await save(body("day_B",people[23],{date:"2026-11-04"})));expect(a.result).toBe("CREATED");expect(b.result).toBe("CREATED");expect(await rows(people[23])).toHaveLength(1);expect(await rows(people[23],"2026-11-04")).toHaveLength(1);
 });

 it("FACT UPDATE without its original version cannot create a new operational fact",async()=>{
  await fact();const current=await prisma.appView.findUniqueOrThrow({where:{id:view}}),marker={version:1,kind:"UPDATE",policyKey:operationPolicyKey(current.config)};const response=await save(body("update_without_base",people[67],{independentOperation:marker}));expect(response.ok).toBe(false);if(response.ok)throw Error("An update requires its original base");expect((await response.response.json()).error.code).toBe("OPERATION_BASE_REQUIRED");expect(await rows(people[67])).toHaveLength(0);
 });
 it("FACT UPDATE keeps the original record and rejects a stale edit even when values converge",async()=>{
  await fact();const original=result(await save(body("update_original",people[68])));if(original.result!=="CREATED")throw Error("Missing original");const current=await prisma.appView.findUniqueOrThrow({where:{id:view}}),marker={version:1,kind:"UPDATE",policyKey:operationPolicyKey(current.config)};
  const changed=result(await save(body("update_own",people[68],{independentOperation:marker,expectedUpdatedAt:original.updatedAt,overwrite:true,states:{[f.status]:f.b}})));expect(changed).toMatchObject({result:"UPDATED",recordId:original.recordId,operationReceipt:{kind:"UPDATE",clientRequestId:id("update_own")}});const before=await rows(people[68]);expect(before).toHaveLength(1);const stale=result(await save(body("update_stale",people[68],{independentOperation:marker,expectedUpdatedAt:original.updatedAt,overwrite:true,states:{[f.status]:f.b}})));expect(stale).toMatchObject({result:"CONFLICT",conflictReason:"EXPECTED_UPDATED_AT_MISMATCH"});expect(await rows(people[68])).toEqual(before);
 });
 it("FACT UPDATE cannot turn a deleted original into another regular delivery",async()=>{
  await fact();const original=result(await save(body("update_deleted_original",people[69])));if(original.result!=="CREATED")throw Error("Missing original");const current=await prisma.appView.findUniqueOrThrow({where:{id:view}}),marker={version:1,kind:"UPDATE",policyKey:operationPolicyKey(current.config)};await prisma.entityRecord.delete({where:{id:original.recordId}});const response=result(await save(body("update_deleted_retry",people[69],{independentOperation:marker,expectedUpdatedAt:original.updatedAt,overwrite:true})));expect(response).toMatchObject({result:"ERROR",code:"OPERATION_UPDATE_TARGET_UNAVAILABLE"});expect(await rows(people[69])).toHaveLength(0);
 });
 it("does not replay a historical borrowed UNCHANGED as confirmation after FACT activation",async()=>{
  const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),operationIntegrity:{version:1,semantics:"STATE"}}}});expect(result(await save(body("historical_A",people[66]))).result).toBe("CREATED");expect(result(await save(body("historical_B",people[66]),view,f.operatorB)).result).toBe("UNCHANGED");const prior=await prisma.apiIdempotencyKey.findFirstOrThrow({where:{clientRequestId:id("historical_B")}});await fact();const replay=await save(body("historical_B",people[66]),view,f.operatorB);expect(replay.ok).toBe(false);if(replay.ok)throw Error("Historical foreign record cannot confirm this fact");expect(replay.response.status).toBe(409);expect((await replay.response.json()).error.code).toBe("OPERATION_PROVENANCE_REVIEW_REQUIRED");expect(await prisma.apiIdempotencyKey.findUniqueOrThrow({where:{id:prior.id}})).toEqual(prior);expect(await rows(people[66])).toHaveLength(1);
 });
 it("an older editor cannot silently remove FACT; an explicit STATE declaration is distinguishable",async()=>{
  const current=await prisma.appView.findUniqueOrThrow({where:{id:otherView}}),policy={version:1,semantics:"FACT",allowAdditionalResolution:true};await prisma.appView.update({where:{id:otherView},data:{config:{...(current.config as object),operationIntegrity:policy}}});
  const form=new FormData();for(const [k,v]of Object.entries({...config(),type:"WORKFLOW",workflowKey:"attendance",name:current.name,slug:current.slug,active:"on"}))if(typeof v==="string")form.set(k,v);for(const field of config().contextFieldIds)form.append("contextFieldIds",field);
  const preserved=await updateAppView(f.contract,otherView,f.user,getAppViewInput(form));expect((preserved?.config as {operationIntegrity?:unknown}).operationIntegrity).toEqual(policy);
  form.set("operationIntegrity",JSON.stringify({version:1,semantics:"STATE"}));const explicit=await updateAppView(f.contract,otherView,f.user,getAppViewInput(form));expect((explicit?.config as {operationIntegrity?:{semantics:string}}).operationIntegrity?.semantics).toBe("STATE");
 });
 it("generic FACT STATE_UPDATE preserves composite identity slots across linked exceptions",async()=>{
  const target=id("generic_target"),subject=id("generic_subject"),date=id("generic_date"),status=id("generic_state"),context=id("generic_context"),option=id("generic_option"),x=id("generic_x"),y=id("generic_y");
  await prisma.entityType.create({data:{id:target,contractId:f.contract,name:"Generic synthetic facts",slug:target,nature:"TRANSACTION"}});
  for(const field of [{id:subject,key:"subject",type:"RELATION" as const,config:{targetEntityTypeId:f.source,relationKind:"ONE"}},{id:date,key:"day",type:"DATE" as const,config:{}},{id:status,key:"state",type:"SELECT" as const,config:{}},{id:context,key:"context",type:"SELECT" as const,config:{}}])await prisma.entityField.create({data:{...field,name:field.key,entityTypeId:target,required:true}});
  await prisma.fieldOption.createMany({data:[{id:option,entityFieldId:status,label:"Accepted",value:"accepted"},{id:x,entityFieldId:context,label:"Context X",value:"x"},{id:y,entityFieldId:context,label:"Context Y",value:"y"}]});
  const form=new FormData();for(const [k,v]of Object.entries({type:"WORKFLOW",workflowKey:"state-update",name:id("generic_view"),slug:id("generic-view").replaceAll("_","-"),active:"on",sourceEntityTypeId:f.source,targetEntityTypeId:target,subjectFieldId:subject,dateFieldId:date,uniquenessMode:"subject-date-fields",historyMode:"update-current"}))form.set(k,v);form.append("stateFieldIds",status);form.append("requiredStateFieldIds",status);form.append("identityFieldIds",context);
  const generic=await createAppView(f.contract,f.user,getAppViewInput(form));if(!generic)throw Error("Generic FACT view rejected");await prisma.appView.update({where:{id:generic.id},data:{config:{...(generic.config as object),operationIntegrity:{version:1,semantics:"FACT",allowAdditionalResolution:true}}}});for(const userId of [f.user,f.operatorB])await prisma.userAppViewAccess.create({data:{appViewId:generic.id,userId,contractId:f.contract}});
  const definition=await prisma.stateUpdateIdentityDefinition.findUniqueOrThrow({where:{targetEntityTypeId:target}}),identity=(value:string)=>({version:1,definitionId:definition.id,values:{[context]:value}}),command=(key:string,value=x)=>({clientRequestId:id(key),subjectRecordId:people[65],date:day,identity:identity(value),states:{[status]:option}});
  const accepted=result(await save(command("generic_A"),generic.id)),conflicted=result(await save(command("generic_B"),generic.id,f.operatorB));expect(accepted.result).toBe("CREATED");expect(conflicted.result).toBe("CONFLICT");if(accepted.result!=="CREATED"||conflicted.result!=="CONFLICT"||!conflicted.operationReceipt)throw Error("Missing generic own evidence");
  const before=await prisma.entityRecord.findUniqueOrThrow({where:{id:accepted.recordId}});const resolution=await resolveIndependentOperation({appId:f.app,contractId:f.contract,appViewId:generic.id,userId:f.operatorB,body:{version:1,clientRequestId:id("generic_B"),action:"CONFIRM_ADDITIONAL",expectedRecordId:conflicted.existing.recordId,expectedUpdatedAt:conflicted.existing.updatedAt,policyKey:conflicted.operationReceipt.policyKey}});expect(resolution.ok).toBe(true);
  expect(result(await save(command("generic_C"),generic.id))).toMatchObject({result:"CONFLICT",existing:{recordId:accepted.recordId}});expect(result(await save(command("generic_D",y),generic.id))).toMatchObject({result:"CREATED"});expect(await prisma.entityRecord.count({where:{entityTypeId:target}})).toBe(3);expect(await prisma.entityRecord.findUniqueOrThrow({where:{id:accepted.recordId}})).toEqual(before);expect(await prisma.stateUpdateIdentitySlot.findFirstOrThrow({where:{definitionId:definition.id,recordId:accepted.recordId}})).toBeTruthy();expect(result(await save(command("generic_A"),generic.id))).toEqual(accepted);const factView=await prisma.appView.findUniqueOrThrow({where:{id:generic.id}});await prisma.appView.update({where:{id:generic.id},data:{config:{...(factView.config as object),operationIntegrity:{version:1,semantics:"STATE"}}}});expect(result(await save(command("generic_historical",y),generic.id))).toMatchObject({result:"UNCHANGED"});await prisma.appView.update({where:{id:generic.id},data:{config:factView.config as never}});const ambiguous=await save(command("generic_historical",y),generic.id);expect(ambiguous.ok).toBe(false);if(ambiguous.ok)throw Error("Unverified composite convergence");expect((await ambiguous.response.json()).error.code).toBe("OPERATION_PROVENANCE_REVIEW_REQUIRED");expect(await prisma.entityRecord.count({where:{entityTypeId:target}})).toBe(3);
 });
 it("PANEL metrics, context filters and full XLSX export count only accepted facts",async()=>{
  const additional=await collide(people[61],"panel_add"),discard=await collide(people[62],"panel_discard"),review=await collide(people[63],"panel_review");
  expect((await decide({...additional.command,action:"CONFIRM_ADDITIONAL"})).ok).toBe(true);expect((await decide({...discard.command,action:"DISCARD"})).ok).toBe(true);
  const fields=[f.subject,f.date,f.status,f.choice,f.relation,f.observation],filterIds=["day","person","lot","choice"];
  const cfg={schemaVersion:1,layout:{columns:12,rowHeight:8},filters:[{id:"day",valueType:"DATE",required:true,temporal:{modes:["DAY","PERIOD"],initialMode:"DAY"}},{id:"person",valueType:"RECORD"},{id:"lot",valueType:"RECORD"},{id:"choice",valueType:"OPTION"}],datasets:[{id:"facts",source:{type:"ENTITY",entityTypeId:f.target},filters:[{type:"PANEL_FILTER",filterId:"day",fieldId:f.date,operator:"DATE_RANGE"},{type:"PANEL_FILTER",filterId:"person",fieldId:f.subject,operator:"EQ"},{type:"PANEL_FILTER",filterId:"lot",fieldId:f.relation,operator:"EQ"},{type:"PANEL_FILTER",filterId:"choice",fieldId:f.choice,operator:"EQ"}],transformation:{type:"RECORDS",fieldIds:fields,pagination:{pageSize:1}}}],metrics:[{id:"deliveries",name:"Facts",datasetId:"facts",aggregation:"COUNT",fieldId:null,filterIds},{id:"people",name:"People",datasetId:"facts",aggregation:"COUNT_DISTINCT",fieldId:f.subject,filterIds}],calculatedFields:[],modules:[{id:"facts-table",title:"Synthetic facts",datasetId:"facts",layout:{x:0,y:0,w:12,h:10},visualization:{type:"TABLE",config:{columns:fields.map(fieldId=>({fieldId})),paginated:true}}}],reporting:{enabled:true,formats:["XLSX"],timeFilterId:"day",presentationTimeZone:"UTC",moduleIds:["facts-table"]}};
  const form=new FormData();for(const [k,v]of Object.entries({name:id("panel"),slug:id("panel").replaceAll("_","-"),type:"PANEL",active:"on",panelConfig:JSON.stringify(cfg)}))form.set(k,v);const panel=await createAppView(f.contract,f.user,getAppViewInput(form));if(!panel)throw Error("Synthetic PANEL rejected");await prisma.userAppViewAccess.create({data:{appViewId:panel.id,userId:f.user,contractId:f.contract}});
  for(const [person,total]of [[people[61],2],[people[62],1],[people[63],1]] as const){
   const filters={day,person,lot:f.lot1,choice:f.one};const current=await getApiPanel({appViewId:panel.id,contractId:f.contract,userId:f.user,consumerFeatures:PANEL_FEATURES,query:{filters:JSON.stringify(filters),pageSize:"1"}});if(!current.ok)throw Error(await current.response.text());expect(Object.fromEntries(current.data.metrics.map(m=>[m.id,m.value]))).toEqual({deliveries:total,people:1});expect(current.data.datasets[0].pagination.total).toBe(total);
   const report=await withPrismaReadSnapshot(()=>collectPanelReport({appViewId:panel.id,contractId:f.contract,userId:f.user,input:{filters,expectedRevision:current.data.configRevision}}));expect(report.tables[0].rows.map(r=>r.id).sort()).toEqual((await rows(person)).map(r=>r.id).sort());const packet=await serializePanelReport(report,["XLSX"]);expect(packet.files).toHaveLength(1);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(packet.files[0].base64,"base64") as unknown as ExcelJS.Buffer);expect(workbook.worksheets[0].rowCount).toBeGreaterThanOrEqual(total);
   const absent=await getApiPanel({appViewId:panel.id,contractId:f.contract,userId:f.user,consumerFeatures:PANEL_FEATURES,query:{filters:JSON.stringify({...filters,lot:f.lot2})}});if(!absent.ok)throw Error(await absent.response.text());expect(absent.data.datasets[0].rows).toHaveLength(0);
  }
  const stillPending=await listIndependentOperations({appId:f.app,contractId:f.contract,appViewId:view,userId:f.operatorB});if(!stillPending.ok)throw Error("Missing review intention");expect(stillPending.data.items.find(item=>item.clientRequestId===review.key)?.resolution).toBeNull();
 });
 it("presentation or exception-permission changes cannot invalidate an exact own CREATE replay",async()=>{
  await fact();const current=await prisma.appView.findUniqueOrThrow({where:{id:view}}),parts=JSON.parse(operationPolicyKey(current.config));parts[1]={version:1,semantics:"FACT",allowAdditionalResolution:false,presentation:{title:"Historical title"}};const legacyPolicy=JSON.stringify(parts);
  const command=body("presentation_replay",people[29],{independentOperation:{version:1,kind:"CREATE",policyKey:legacyPolicy}});const accepted=result(await save(command));expect(accepted.result).toBe("CREATED");expect(accepted.operationReceipt?.policyKey).toBe(legacyPolicy);
  await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),operationIntegrity:{version:1,semantics:"FACT",allowAdditionalResolution:false,presentation:{title:"New operational title"}}}}});
  expect(result(await save(command))).toEqual(accepted);expect(await rows(people[29])).toHaveLength(1);
 });
 it("two physical captures across calendar midnight retain their own clocks in one operational day",async()=>{
  await fact();const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});const field=id("capture_time");await prisma.entityField.create({data:{id:field,entityTypeId:f.target,key:"captured_at",name:"Capture",type:"DATETIME"}});
  const calendar={version:1 as const,timeZone:"America/Santiago",dayStart:"08:00",bands:[{optionId:f.a,start:"08:00",end:"20:00"},{optionId:f.b,start:"20:00",end:"08:00"}]};
  await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),captureTime:{fieldId:field,timeZone:"America/Santiago"},operationalCalendar:calendar}}});
  try{
   const capture={captureTime:{version:1,fieldId:field,timeZone:"America/Santiago"},operationalDay:{version:1,calendarKey:operationalCalendarKey(calendar),mode:"AUTO"},states:{[f.status]:f.b}};
   const a=result(await save(body("clock_A",people[30],{...capture,eventOccurredAt:"2026-11-04T02:55:00.000Z"}))),b=result(await save(body("clock_B",people[30],{...capture,eventOccurredAt:"2026-11-04T03:05:00.000Z"}),view,f.operatorB));expect(a.result).toBe("CREATED");expect(b.result).toBe("CONFLICT");if(b.result!=="CONFLICT"||!b.operationReceipt)throw Error("Own clock conflict missing");
   expect(a.captureTime?.value).toBe("2026-11-04T02:55:00.000Z");const decision=await decide({version:1,clientRequestId:id("clock_B"),action:"CONFIRM_ADDITIONAL",expectedRecordId:b.existing.recordId,expectedUpdatedAt:b.existing.updatedAt,policyKey:b.operationReceipt.policyKey});expect(decision.ok).toBe(true);
   const records=await rows(people[30]);expect(records).toHaveLength(2);expect(records.map(r=>r.values.find(v=>v.entityFieldId===field)?.dateValue?.toISOString()).sort()).toEqual(["2026-11-04T02:55:00.000Z","2026-11-04T03:05:00.000Z"]);
  }finally{await prisma.appView.update({where:{id:view},data:{config:current.config!}});}
 });
 it.each(["MULTIPLE","MULTIPLE_WITH_WARNING"] as const)("FACT keeps allowed repetitions and individual idempotency for %s",async policy=>{
  await fact();const current=await prisma.appView.findUniqueOrThrow({where:{id:view}});await prisma.appView.update({where:{id:otherView},data:{active:false}});await prisma.appView.update({where:{id:view},data:{config:{...(current.config as object),repetitionPolicy:policy}}});
  try{const person=policy==="MULTIPLE"?people[31]:people[32],meta={repetitionPolicy:policy,repetitionAcknowledged:true,eventOccurredAt:"2026-11-03T14:00:00.000Z"};const command=body(policy+"_A",person,meta);const a=result(await save(command)),b=result(await save(body(policy+"_B",person,{...meta,eventOccurredAt:"2026-11-03T15:00:00.000Z"}),view,f.operatorB));expect(a.result).toBe("CREATED");expect(b.result).toBe("CREATED");expect(result(await save(command))).toEqual(a);expect(await rows(person)).toHaveLength(2);}
  finally{await prisma.appView.update({where:{id:view},data:{config:current.config!}});await prisma.appView.update({where:{id:otherView},data:{active:true}});}
 });

 it("validation rejection rolls back every effect; a corrected successor creates exactly one accepted fact",async()=>{
  await fact();const person=people[79];
  const rejected=await save(body("validation_rejected",person,{extraValues:{[f.relation]:f.lot1}}));
  expect(rejected.ok).toBe(false);if(rejected.ok)throw Error("Incomplete fact was accepted");
  expect(rejected.response.status).toBe(400);
  const error=await rejected.response.json();expect(error.error.code).toBe("INVALID_FIELD_VALUE");
  expect(error.error.details).toMatchObject({entityTypeId:f.target,fields:expect.arrayContaining([expect.objectContaining({fieldId:f.choice,source:"extra"})])});
  expect(await rows(person)).toHaveLength(0);
  expect(await prisma.apiIdempotencyKey.count({where:{clientRequestId:id("validation_rejected"),contractId:f.contract}})).toBe(0);
  const command=body("validation_corrected",person);const first=result(await save(command));expect(first.result).toBe("CREATED");
  expect(result(await save(command))).toEqual(first);expect(await rows(person)).toHaveLength(1);
  const again=result(await save(body("validation_rejected",person,{extraValues:{[f.relation]:f.lot1}})));expect(again.result).toBe("CONFLICT");expect(await rows(person)).toHaveLength(1);
 });

});
