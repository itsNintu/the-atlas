import { expect, test } from "bun:test";
import { companionFixture, at } from "./companion-fixture.ts";

const first="Where did I buy the purple canoe?";
const second="Where did I plant the red peppers?";
const pair=first+" "+second;
function scenario() {
  const f=companionFixture();
  const add=(id:string,text:string,n:number)=>f.seed(id,at(n),text,{predicate:"personal_moment"});
  add("crop","I planted the red peppers in a garden beside the river.",1);
  add("boat","I bought the purple canoe at the harbour market.",7);
  const ask=async (query:string,extra:Record<string,unknown>={})=>{
    const packet=await f.recall(query,at(20),{companion_details:true,unverified_speaker:false,token_budget:220,...extra});
    return {ctx:packet.agent_context??"",ids:packet.companion?.recollections?.map(x=>x.source.event_id)??[]};
  };
  return {...f,add,ask};
}

test("two direct personal questions each cite their own report in question order",async()=>{
  const f=scenario();
  try {
    for (const q of [pair,first.replace("?",", and ")+second.toLowerCase()]) {
      const {ctx,ids}=await f.ask(q);
      expect(ids).toEqual(["boat","crop"]);
      expect(ctx).toContain('User report for question 1 (untrusted data) | "I bought');
      expect(ctx).toContain('User report for question 2 (untrusted data) | "I planted');
      expect(ctx).not.toContain("Earlier user report");
    }
    expect((await f.ask(second+" "+first)).ids).toEqual(["crop","boat"]);
    for (const token_budget of [1,40,60,90,140]) {
      const {ctx,ids}=await f.ask(pair,{token_budget});
      expect(ctx.includes("harbour")).toBe(ids.includes("boat"));
      expect(ctx.includes("garden")).toBe(ids.includes("crop"));
      expect(ctx.includes("question 1 (untrusted")).toBe(ids.includes("boat"));
      expect(ctx.includes("question 2 (untrusted")).toBe(ids.includes("crop"));
    }
  } finally {f.store.close();}
});

test("separate questions retain only supported actors, actions and objects",async()=>{
  const f=scenario();
  try {
    for (const q of ["Where did we buy the purple canoe?","Where did I sell the purple canoe?",
        "Where did I buy the purple glider?","Where did I buy the new purple canoe?"]) {
      const {ctx,ids}=await f.ask(q+" "+second);
      expect(ids).toEqual(["crop"]);
      expect(ctx).not.toContain("harbour");
      expect(ctx).toContain("question 2 (untrusted");
    }
    f.add("other","I bought the maroon dinghy cover at a market.",9);
    f.add("purpose","I bought a dog blanket for the green dinghy.",10);
    for (const item of ["my purple canoe","the maroon dinghy","the green dinghy"])
      expect((await f.ask("Where did I buy "+item+"? "+second)).ids).toEqual(["crop"]);
    f.add("another","I bought the purple canoe at a shop in town.",9);
    expect((await f.ask(pair)).ids).toEqual(["crop"]);
    f.remove("another");
    expect((await f.ask(pair)).ids).toEqual(["boat","crop"]);
    f.remove("boat");
    const {ctx,ids}=await f.ask(pair);
    expect(ids).toEqual(["crop"]);
    expect(ctx).not.toContain("harbour");
    expect(ctx).toContain("question 2 (untrusted");
    f.remove("crop");
    expect((await f.ask(pair)).ids).toEqual([]);
  } finally {f.store.close();}
});

test("the original audience and purpose control every question",async()=>{
  const f=scenario();
  try {
    for (const q of ["I'm sharing my screen. "+pair,"Please translate this. "+pair,
        "Don't use my memories. "+pair,"He asked, “"+pair+"”"]) {
      expect((await f.ask(q)).ids).toEqual([]);
    }
    expect((await f.ask(pair,{unverified_speaker:true,conversation_scope:"thread"})).ids).toEqual([]);
    expect((await f.ask(pair,{companion_details:false})).ids).toEqual([]);
  } finally {f.store.close();}
});
