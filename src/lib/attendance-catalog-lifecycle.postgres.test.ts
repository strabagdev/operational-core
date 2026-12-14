import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {prisma} from "./prisma";
import {readAttendanceCatalog,decodeCatalogRevision} from "./attendance-catalog";
const suite=process.env.CATALOG_LIFECYCLE_PG==="1"?describe.sequential:describe.skip;
const id="new-delta-view",other="new-delta-view-second",entity="new-delta-people";
const query={appId:"new-delta-app",userId:"new-delta-user",contractId:"new-delta-contract",appViewId:id,since:null as string|null,expected:null as string|null,page:1};
suite("last source reference concurrency and delete boundary",()=>{
 beforeAll(()=>{const u=new URL(process.env.DATABASE_URL!);if(u.hostname!=="127.0.0.1"||u.port!=="19432"||u.pathname!=="/catalog_delta_new"||u.searchParams.get("schema")!=="catalog_fixes_green")throw Error("ISOLATED_DATABASE_REQUIRED");});
 afterAll(()=>prisma.$disconnect());
 it("serializes two concurrent last-reference retirements without deleting history",async()=>{
  const source=await prisma.appView.findUniqueOrThrow({where:{id}});await prisma.appView.update({where:{id:other},data:{type:source.type,config:source.config!}});
  const before=await readAttendanceCatalog(query);if(!before.ok)throw Error(await before.response.text());const epoch=decodeCatalogRevision(before.data.revision)!.epoch;
  const history=await prisma.$queryRaw<Array<{n:bigint}>>`SELECT count(*) AS n FROM "AttendanceCatalogChange" WHERE "entityTypeId"=${entity}`;
  await Promise.all([id,other].map(appViewId=>prisma.appView.update({where:{id:appViewId},data:{type:"RECORDS",config:{entityTypeId:entity}}})));
  await prisma.appView.update({where:{id},data:{type:source.type,config:source.config!}});
  const after=await readAttendanceCatalog({...query,since:before.data.revision});if(!after.ok)throw Error(await after.response.text());expect(after.data.mode).toBe("full");expect(decodeCatalogRevision(after.data.revision)!.epoch).not.toBe(epoch);
  expect(await prisma.$queryRaw`SELECT count(*) AS n FROM "AttendanceCatalogChange" WHERE "entityTypeId"=${entity}`).toEqual(history);
 });
 it("deleting and recreating the same last view retires the cursor without resetting its sequence",async()=>{
  const source=await prisma.appView.findUniqueOrThrow({where:{id}});const before=await readAttendanceCatalog(query);if(!before.ok)throw Error(await before.response.text());const old=decodeCatalogRevision(before.data.revision)!;
  await prisma.appView.delete({where:{id}});await prisma.appView.create({data:{...source,config:source.config!}});await prisma.userAppViewAccess.create({data:{userId:query.userId,contractId:query.contractId,appViewId:id}});
  const after=await readAttendanceCatalog({...query,since:before.data.revision});if(!after.ok)throw Error(await after.response.text());expect(after.data.mode).toBe("full");const next=decodeCatalogRevision(after.data.revision)!;expect(next.epoch).not.toBe(old.epoch);expect(next.sequence).toBe(old.sequence);
 });
});
