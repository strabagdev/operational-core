import {randomUUID} from "node:crypto";
import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it} from "vitest";
import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {getApiEntityDefinition} from "@/lib/api-entities";
import {configureIntegerFieldReplacement,guardIntegerReplacementFieldEdit} from "@/lib/integer-field-replacement-config";
import {integerReplacementReview,type IntegerReplacementReview} from "./integer-field-replacement-review";
import {lockWritePolicyTargets} from "@/lib/workflow-write-policy";

const run=process.env.RUN_INTEGER_REPLACEMENT_POSTGRES_TESTS==="1"?describe.sequential:describe.skip;
const prefix="activation_review_"+randomUUID().replaceAll("-","");
const org=prefix+"_org",user=prefix+"_user",contract=prefix+"_contract";
let entity:string,source:string,target:string,record:string,created=false;
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return{promise,resolve};};
async function waitFor(condition:()=>Promise<boolean>){const end=Date.now()+1500;while(!await condition()){if(Date.now()>end)throw Error("Expected database lock was not observed");await new Promise(r=>setTimeout(r,10));}}
const definition=async()=> (await getApiEntityDefinition(contract,entity,undefined,true))!;
const review=async()=>integerReplacementReview(contract,entity,(await definition()).fields);
const input=(expectedDefinition:IntegerReplacementReview)=>({contractId:contract,entityTypeId:entity,sourceFieldId:source,canonicalFieldId:target,name:"Received",userId:user,expectedDefinition});
const state=async()=>({fields:(await definition()).fields,records:await prisma.entityRecord.findMany({where:{entityTypeId:entity},orderBy:{id:"asc"},include:{values:{orderBy:{id:"asc"}},outgoingRelations:{orderBy:{id:"asc"}}}})});
run("reviewed activation uses the existing exclusive entity fence",()=>{
 beforeAll(async()=>{const url=new URL(process.env.DATABASE_URL??"");expect(url.hostname).toBe("127.0.0.1");expect(url.pathname).toBe("/lot_quantity_isolated");
  await prisma.organization.create({data:{id:org,name:"Synthetic activation",slug:org}});created=true;
  await prisma.user.create({data:{id:user,email:user+"@example.invalid"}});await prisma.membership.create({data:{userId:user,organizationId:org,role:"ADMIN"}});
  await prisma.contract.create({data:{id:contract,organizationId:org,name:"Synthetic activation",slug:contract,code:contract}});
 });
 beforeEach(async()=>{entity=prefix+"_"+randomUUID().replaceAll("-","");source=entity+"_source";target=entity+"_target";record=entity+"_record";
  await prisma.entityType.create({data:{id:entity,contractId:contract,name:entity,slug:entity,fields:{create:[
   {id:source,key:"previous",name:"Previous",type:"TEXT",required:true,config:{custom:"keep-source",validation:{required:true},display:{showInList:true,showInClient:true}}},
   {id:target,key:"quantity",name:"Reviewed initial label",type:"INTEGER",required:false,config:{custom:"keep-target",validation:{required:false,minimum:0},display:{showInList:true,showInClient:true}}},
  ]}}});
  await prisma.entityRecord.create({data:{id:record,entityTypeId:entity,displayName:"Synthetic historical",values:{create:[{entityFieldId:source,textValue:"500"},{entityFieldId:target,integerValue:60}]}}});
 });
 afterEach(async()=>{await prisma.entityType.deleteMany({where:{id:entity}});});
 afterAll(async()=>{try{if(created){await prisma.organization.deleteMany({where:{id:org}});await prisma.user.deleteMany({where:{id:user}});}}finally{await prisma.$disconnect();}});
 it("refuses activation when metadata changed after the reviewed preflight",async()=>{
  const expected=await review(),reviewed=await prisma.entityField.findUniqueOrThrow({where:{id:target}});
  await prisma.$transaction(async tx=>{await lockWritePolicyTargets(tx,[entity],true);await tx.entityField.update({where:{id:target},data:{name:"Concurrent administrative label"}});});
  const concurrent=await prisma.entityField.findUniqueOrThrow({where:{id:target}});expect(concurrent.name).not.toBe(reviewed.name);const before=await state();
  let error:unknown=null;try{await configureIntegerFieldReplacement({...input(expected),name:"Approved final label"});}catch(e){error=e;}
  const after=await prisma.entityField.findUniqueOrThrow({where:{id:target}});
  expect(error,"A stale activation must be refused, not overwrite the concurrent field label").not.toBeNull();
  expect(after.name).toBe(concurrent.name);expect(error).toMatchObject({code:"FIELD_DEFINITION_CHANGED"});expect(await state()).toEqual(before);
 });
 it.each(["source","target"])("rejects a changed %s without partial metadata or record writes",async side=>{
  const expected=await review(),saved=JSON.stringify(expected);await prisma.$transaction(async tx=>{await lockWritePolicyTargets(tx,[entity],true);await tx.entityField.update({where:{id:side==="source"?source:target},data:{description:"Concurrent description"}});});
  const before=await state();await expect(configureIntegerFieldReplacement(input(expected))).rejects.toMatchObject({code:"FIELD_DEFINITION_CHANGED",message:expect.stringContaining("descripción")});expect(await state()).toEqual(before);expect(JSON.stringify(expected)).toBe(saved);
 });
 it("applies exactly nine reviewed changes and preserves historical values",async()=>{
  const expected=await review(),before=await state();expect(await configureIntegerFieldReplacement(input(expected))).toEqual({canonicalFieldId:target,sourceFieldId:source});const after=await state();expect(after.records).toEqual(before.records);
  const beforeFields=Object.fromEntries(expected.fields.map(f=>[f.id,f]));const afterFields=Object.fromEntries((await review()).fields.map(f=>[f.id,f]));const changes:string[]=[];
  function diff(a:unknown,b:unknown,path:string){if(JSON.stringify(a)===JSON.stringify(b))return;if(a&&b&&typeof a==="object"&&typeof b==="object"&&!Array.isArray(a)&&!Array.isArray(b))for(const key of new Set([...Object.keys(a),...Object.keys(b)])){if(key!=="updatedAt")diff((a as Record<string,unknown>)[key],(b as Record<string,unknown>)[key],path+"/"+key);}else changes.push(path);}
  diff(beforeFields,afterFields,"");expect(changes.sort()).toEqual([
   `/${source}/required`,`/${source}/isActive`,`/${source}/config/validation/required`,`/${source}/config/display/showInList`,`/${source}/config/display/showInClient`,
   `/${target}/name`,`/${target}/required`,`/${target}/config/validation/required`,`/${target}/config/integerReplacement`,
  ].sort());expect(after.fields.find(f=>f.id===source)?.isActive).toBe(false);expect(after.records[0].values.find(v=>v.entityFieldId===source)?.textValue).toBe("500");expect(after.records[0].values.find(v=>v.entityFieldId===target)?.integerValue).toBe(60);
 });
 it("never reconstructs a missing expected definition from current metadata",async()=>{const before=await state();await expect(configureIntegerFieldReplacement(input(undefined as unknown as IntegerReplacementReview))).rejects.toMatchObject({code:"FIELD_DEFINITION_CHANGED"});expect(await state()).toEqual(before);});
 it("rereads after waiting behind a concurrent editor and rejects the stale review",async()=>{
  const expected=await review(),entered=deferred(),release=deferred();let editorPid=0;
  const editor=prisma.$transaction(async tx=>{await lockWritePolicyTargets(tx,[entity],true);editorPid=(await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() AS pid`)[0].pid;await tx.entityField.update({where:{id:source},data:{name:"Concurrent source name"}});entered.resolve();await release.promise;});
  let activation:ReturnType<typeof configureIntegerFieldReplacement>|undefined;
  let observed:Promise<{value:unknown;error:unknown}>|undefined;
  try{await Promise.race([entered.promise,editor]);activation=configureIntegerFieldReplacement(input(expected));observed=activation.then(value=>({value,error:null}),error=>({value:null,error}));await waitFor(async()=>{const rows=await prisma.$queryRaw<Array<{blocked:boolean}>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE ${editorPid} = ANY(pg_blocking_pids(pid))) AS blocked`;return rows[0].blocked;});}finally{release.resolve();await Promise.allSettled([editor,observed].filter(Boolean));}
  const result=await observed!;expect(result.error).toMatchObject({code:"FIELD_DEFINITION_CHANGED"});expect((await definition()).fields.find(f=>f.id===source)?.name).toBe("Concurrent source name");expect((await definition()).fields.find(f=>f.id===target)?.name).toBe("Reviewed initial label");
 });
 it("prevents an editor from interleaving after comparison and before activation commits",async()=>{
  const expected=await review(),previous=(await definition()).fields.find(f=>f.id===target)!;const beforeRecords=(await state()).records;
  const functionName="activation_pause_"+randomUUID().replaceAll("-","");const triggerName=functionName+"_trigger";const key=Math.floor(Math.random()*1000000000)+1000000000;
  const held=deferred(),release=deferred();let holder:Promise<void>|undefined,activation:Promise<{value:unknown;error:unknown}>|undefined,editing:Promise<{value:unknown;error:unknown}>|undefined;let editorPid=0;
  try{
   await prisma.$executeRawUnsafe(`CREATE FUNCTION "${functionName}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${source}' THEN PERFORM pg_advisory_xact_lock(${key}); END IF; RETURN NEW; END $$`);
   await prisma.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" BEFORE UPDATE ON "EntityField" FOR EACH ROW EXECUTE FUNCTION "${functionName}"()`);
   holder=prisma.$transaction(async tx=>{await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${key})::text AS locked`);held.resolve();await release.promise;});await Promise.race([held.promise,holder]);
   activation=configureIntegerFieldReplacement(input(expected)).then(value=>({value,error:null}),error=>({value:null,error}));
   // Reaching the first field update proves comparison succeeded; the trigger pauses it under the existing fence.
   await waitFor(async()=>{const rows=await prisma.$queryRaw<Array<{waiting:boolean}>>`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=${key}::oid AND NOT granted) AS waiting`;return rows[0].waiting;});
   editing=prisma.$transaction(async tx=>{editorPid=(await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() AS pid`)[0].pid;await lockWritePolicyTargets(tx,[entity],true);await guardIntegerReplacementFieldEdit(tx,contract,entity,previous,{key:previous.key,type:previous.type});return tx.entityField.update({where:{id:target},data:{name:"Must not interleave"}});}).then(value=>({value,error:null}),error=>({value:null,error}));
   await waitFor(async()=>editorPid!==0&&(await prisma.$queryRaw<Array<{blocked:boolean}>>`SELECT cardinality(pg_blocking_pids(${editorPid}::int)) > 0 AS blocked`)[0].blocked);
   release.resolve();await holder;const activated=await activation,edited=await editing;expect(activated.error).toBeNull();expect(edited.error).toMatchObject({code:"FIELD_DEFINITION_CHANGED"});expect((await definition()).fields.find(f=>f.id===target)?.name).toBe("Received");expect((await state()).records).toEqual(beforeRecords);
  }finally{
   release.resolve();await Promise.allSettled([holder,activation,editing].filter(Boolean));
   await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON "EntityField"`);await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${functionName}"()`);
  }
 });
});
