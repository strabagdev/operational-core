import {describe,it,expect} from "vitest";
import {legacyFactConflictRequiresUpgrade,type OperationReceipt} from "./operation-integrity";
const receipt:OperationReceipt={version:1,clientRequestId:"synthetic",semantics:"FACT",kind:"CREATE",outcome:"CONFLICT",policyKey:"synthetic"};
describe("legacy FACT transport after receipt commit",()=>{
 it("requires upgrade for owned FACT conflicts and their immutable replay",()=>{const r={result:"CONFLICT",operationReceipt:receipt};expect(legacyFactConflictRequiresUpgrade({},r)).toBe(true);expect(legacyFactConflictRequiresUpgrade({},structuredClone(r))).toBe(true)});
 it("keeps modern negotiated FACT conflicts intact",()=>expect(legacyFactConflictRequiresUpgrade({independentOperation:{version:1,kind:"CREATE",policyKey:"synthetic"}},{result:"CONFLICT",operationReceipt:receipt})).toBe(false));
 it("preserves accepted legacy deliveries",()=>expect(legacyFactConflictRequiresUpgrade({},{result:"CREATED",operationReceipt:{...receipt,outcome:"ACCEPTED"}})).toBe(false));
 it("preserves ordinary STATE conflict and success semantics",()=>{expect(legacyFactConflictRequiresUpgrade({},{result:"CONFLICT"})).toBe(false);expect(legacyFactConflictRequiresUpgrade({},{result:"UNCHANGED"})).toBe(false)});
});
