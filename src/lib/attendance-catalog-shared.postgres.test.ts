import {beforeAll,afterAll,describe,expect,it} from "vitest";
import {prisma} from "./prisma";
import {readAttendanceCatalog} from "./attendance-catalog";
const suite=process.env.CATALOG_SHARED_PG==="1"?describe.sequential:describe.skip;
const input={appId:"catalog-r-app",userId:"catalog-r-user",contractId:"catalog-r-contract",appViewId:"catalog-r-direct-view",since:null as string|null,expected:null as string|null,page:1};
const other={...input,appViewId:"catalog-r-physical-view"};
suite("shared source contract on isolated existing synthetic PostgreSQL",()=>{
 beforeAll(()=>{const url=new URL(process.env.DATABASE_URL!);if(url.hostname!=="127.0.0.1"||url.port!=="19432"||url.pathname!=="/catalog_delta_new")throw Error("ISOLATED_DATABASE_REQUIRED");});
 afterAll(async()=>{await prisma.$disconnect();});
 it("returns one canonical data revision for both separately authorized views",async()=>{
  const url=new URL(process.env.DATABASE_URL!);expect(url.hostname).toBe("127.0.0.1");expect(url.port).toBe("19432");expect(url.pathname).toBe("/catalog_delta_new");
  const [a,b]=await Promise.all([readAttendanceCatalog(input),readAttendanceCatalog(other)]);if(!a.ok||!b.ok)throw Error("Synthetic authorized fixtures missing");expect(a.data.mode).toBe("full");expect(b.data.mode).toBe("full");expect(a.data.revision).toBe(b.data.revision);expect(a.data.records).toEqual(b.data.records);expect(a.data.appViewId).not.toBe(b.data.appViewId);
  const unchanged=await readAttendanceCatalog({...other,since:a.data.revision});if(!unchanged.ok)throw Error("Synthetic authorized second view missing");expect(unchanged.data.mode).toBe("unchanged");expect(unchanged.data.records).toEqual([]);expect(unchanged.data.tombstones).toEqual([]);
 });
 it("does not turn the shared revision into a permission for another contract or identity",async()=>{
  expect((await readAttendanceCatalog({...input,contractId:"not-the-synthetic-contract"})).ok).toBe(false);
  expect((await readAttendanceCatalog({...input,userId:"not-the-synthetic-user"})).ok).toBe(false);
  expect((await readAttendanceCatalog({...input,appViewId:"not-an-assigned-view"})).ok).toBe(false);
 });
});
