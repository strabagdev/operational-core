import type { EntityField, FieldOption } from "@prisma/client";
import { expect, it } from "vitest";
import { compareIntegerReplacementReview, integerReplacementReview } from "./integer-field-replacement-review";

const date = new Date("2026-12-05T00:00:00Z");
const source: EntityField & {options: FieldOption[]} = {
  id:"source",entityTypeId:"entity",key:"previous",name:"Previous",description:null,type:"TEXT",required:true,
  isUnique:false,searchable:false,multiple:false,sortOrder:1,config:{display:{showInClient:true},validation:{required:true}},
  isActive:true,createdAt:date,updatedAt:date,options:[],
};
const fields=[source,{...source,id:"target",key:"quantity",name:"Initial",type:"INTEGER" as const,required:false,sortOrder:2}];
const selection={contractId:"contract",entityTypeId:"entity",sourceFieldId:"source",canonicalFieldId:"target"};
it("accepts an identical definition and ignores JSON property ordering, not values",()=>{
  const expected=integerReplacementReview("contract","entity",fields);
  const reordered=structuredClone(fields);reordered[0].config={validation:{required:true},display:{showInClient:true}};
  expect(compareIntegerReplacementReview(expected,selection,reordered)).toBeNull();
});
it.each(["source","target"])("detects every captured scalar and config change in %s",id=>{
  const expected=integerReplacementReview("contract","entity",fields);
  const changes={entityTypeId:"other",key:"changed",name:"Changed",description:"Changed",type:"DECIMAL",required:id==="source"?false:true,
    isUnique:true,searchable:true,multiple:true,sortOrder:7,config:{validation:{minimum:2}},isActive:false,createdAt:new Date("2026-12-06"),updatedAt:new Date("2026-12-06"),options:[{id:"option",label:"New",value:"new",sortOrder:1,isActive:true}]};
  for(const[key,value]of Object.entries(changes)){
    const current=structuredClone(fields);Object.assign(current.find(f=>f.id===id)!,{[key]:value});
    expect(compareIntegerReplacementReview(expected,selection,current),key).toMatchObject({code:"FIELD_DEFINITION_CHANGED"});
  }
});
it("explains changed properties on both fields without replacing the expectation",()=>{
  const expected=integerReplacementReview("contract","entity",fields),before=JSON.stringify(expected),current=structuredClone(fields);
  current[0].config={validation:{required:false}};current[1].name="Changed";
  const issue=compareIntegerReplacementReview(expected,selection,current)!;
  expect(issue.message).toContain("campo anterior");expect(issue.message).toContain("configuración");expect(issue.message).toContain("campo numérico");expect(issue.message).toContain("nombre");expect(JSON.stringify(expected)).toBe(before);
});
it("rejects missing, other-scope, missing-field and ambiguous reviews",()=>{
  const expected=integerReplacementReview("contract","entity",fields);
  expect(compareIntegerReplacementReview(undefined,selection,fields)).toMatchObject({code:"FIELD_DEFINITION_CHANGED"});
  expect(compareIntegerReplacementReview({...expected,contractId:"other"},selection,fields)).toMatchObject({code:"FIELD_DEFINITION_CHANGED"});
  expect(compareIntegerReplacementReview(expected,selection,fields.slice(1))?.message).toContain("ya no está disponible");
  expect(compareIntegerReplacementReview({...expected,fields:[...expected.fields,expected.fields[0]]},selection,fields)).toMatchObject({code:"INVALID_INTEGER_REPLACEMENT"});
  expect(compareIntegerReplacementReview(expected,{...selection,sourceFieldId:"foreign"},fields)).toMatchObject({code:"INVALID_INTEGER_REPLACEMENT"});
});
