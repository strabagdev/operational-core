import {expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({findMany:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{apiIdempotencyKey:{findMany:mocks.findMany}}}));
import {attendanceCreationCommands} from "./attendance-creation-command";
const scope={appId:"app",contractId:"contract",appViewId:"view",targetEntityTypeId:"events",date:"2026-12-15"};
const row=(key="B")=>({entityRecordId:"remote",clientRequestId:key,responseBody:{appView:{id:"view"},result:{result:"CREATED",recordId:"remote",subjectRecordId:"person"}}});
it("scopes read provenance to completed idempotency for the authorized app, contract, view, entity and returned IDs",async()=>{
 mocks.findMany.mockResolvedValue([row()]);
 expect((await attendanceCreationCommands(scope,["remote"])).get("remote")).toEqual({version:1,clientRequestId:"B",recordId:"remote",subjectRecordId:"person",contractId:"contract",appViewId:"view",targetEntityTypeId:"events",date:scope.date});
 expect(mocks.findMany).toHaveBeenCalledWith({where:{externalAppId:"app",contractId:"contract",entityTypeId:"events",operation:{in:["workflow:state-update:contract:view","workflow:state-update-resolution:contract:view"]},entityRecordId:{in:["remote"]},completedAt:{not:null}},select:{entityRecordId:true,clientRequestId:true,responseBody:true}});
});
it("never guesses creation identity from an update, malformed response or ambiguous creation",async()=>{
 for(const rows of [[{...row(),responseBody:{appView:{id:"view"},result:{result:"UPDATED",recordId:"remote",subjectRecordId:"person"}}}],
  [{...row(),responseBody:{appView:{id:"other"},result:row().responseBody.result}}], [row(),row("other")]]) {
  mocks.findMany.mockResolvedValue(rows);expect((await attendanceCreationCommands(scope,["remote"])).size).toBe(0);
 }
 mocks.findMany.mockClear();expect((await attendanceCreationCommands({...scope,appId:undefined},["remote"])).size).toBe(0);expect(mocks.findMany).not.toHaveBeenCalled();
});
