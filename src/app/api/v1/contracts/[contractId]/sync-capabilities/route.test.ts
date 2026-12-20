import {beforeEach,it,expect,vi} from "vitest";
import {GET} from "./route";
const auth=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/api-auth",()=>({requireApiContractAccess:auth}));
beforeEach(()=>vi.clearAllMocks());
it("advertises additive guarantees only after scoped authorization with no-store",async()=>{
 auth.mockResolvedValue({ok:true,context:{contract:{id:"contract",organization:{id:"org"}},app:{id:"app"},user:{id:"user"}}});
 const request=new Request("http://synthetic.invalid/api/v1/contracts/contract/sync-capabilities");const response=await GET(request,{params:Promise.resolve({contractId:"contract"})});
 expect(auth).toHaveBeenCalledWith(request,"contract");expect(response.headers.get("Cache-Control")).toBe("no-store");
 expect(await response.json()).toMatchObject({ok:true,data:{version:1,scope:{contractId:"contract",applicationId:"app",organizationId:"org",userId:"user"},records:{create:"original-receipt-v1",legacyReplay:"identity-v1",patch:"original-receipt-v1",reconciliation:"revision-bound-v1"},stateUpdate:{atomicReceipt:true}}});
});
it.each([401,403,404,503])("does not advertise guarantees after authorization status %i",async status=>{
 auth.mockResolvedValue({ok:false,response:Response.json({ok:false,error:{code:"SYNTHETIC_DENIAL"}},{status})});
 const response=await GET(new Request("http://synthetic.invalid"),{params:Promise.resolve({contractId:"contract"})});expect(response.status).toBe(status);expect(response.headers.get("Cache-Control")).toBe("no-store");expect(await response.json()).not.toHaveProperty("data");
});
