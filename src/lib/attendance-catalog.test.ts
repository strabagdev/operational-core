import {expect,it,vi} from "vitest";
vi.mock("./prisma",()=>({prisma:{},withPrismaReadSnapshot:vi.fn()}));
import {catalogMode,decodeCatalogRevision} from "./attendance-catalog";
const current={version:1 as const,scope:"scope",epoch:"epoch",sequence:"12"};
it("requires full initially, unchanged at same revision and delta only in same compatible scope",()=>{
 expect(catalogMode(null,current)).toBe("full");expect(catalogMode(current,current)).toBe("unchanged");expect(catalogMode({...current,sequence:"11"},current)).toBe("delta");
 for(const changed of [{...current,scope:"foreign"},{...current,epoch:"retired"},{...current,sequence:"13"}])expect(catalogMode(changed,current)).toBe("full");
});
it.each([null,"invalid",Buffer.from(JSON.stringify({...current,sequence:"-1"})).toString("base64url"),Buffer.from(JSON.stringify({...current,version:2})).toString("base64url")])("rejects malformed or unsupported revisions %s",value=>{expect(decodeCatalogRevision(value)).toBeNull();});
it("round trips the complete revision without truncating its sequence",()=>{expect(decodeCatalogRevision(Buffer.from(JSON.stringify(current)).toString("base64url"))).toEqual(current);});
