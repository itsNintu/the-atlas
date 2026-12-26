import {expect,test} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {App} from "../src/app.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const question="What did I spend $14.50 on at the craft fair?";
const answer="I spent $14.50 on a copper vase at the craft fair.";
const controls=[
  "I spent $14 on a cup at the craft fair.",
  "I spent $14.05 on a card at the craft fair.",
  "I spent $14.51 on a lamp at the craft fair.",
  "I spent €14.50 on a puppet at the craft fair.",
  "I spent about $14.50 on a bowl at the craft fair.",
  "I paid $14.50 for entry to the craft fair.",
  "I paid $14.50 for a basket at the county fair. I left it at the craft fair.",
  "My friend spent $14.50 on a brooch at the craft fair.",
];

test("compare a whole monetary amount within one direct purchase",()=>{
  for (const text of [answer,
    "I spent $14.5 on a clock at the craft fair.",
    "I spent 14 dollars and 50 cents on ribbons at the craft fair.",
    "I paid 14.50 dollars for a small pitcher at the craft fair.",
    "I bought a picture for $14.50 at the craft fair.",
    "The potter sold me a kettle for $14.50 at the craft fair.",
  ]) expect(passageRelevant(question,text),text).toBe(true);
  for (const text of [...controls,
    "I bought a picture for $14.50 at the bookshop.",
    "I spent $14.50 on a watch.",
    "I bought a picture for $14.50.05 at the craft fair.",
    "I spent 14point5 dollars on a mug at the craft fair.",
    "I spent 14 dollars and 50 pence on ribbons at the craft fair.",
    "I spent $14.501 on a jar at the craft fair.",
    "I spent $14. 50 friends bought clocks at the craft fair.",
    "I spent $14.50 on a clock at the craft fair. I was wrong.",
    "I read the sign. “I spent $14.50 on a clock at the craft fair.”",
  ]) expect(passageRelevant(question,text),text).toBe(false);
});

for (const enabled of [false,true]) test("protected purchase recall keeps the raw question and citation, reader "+enabled,async()=>{
  const offered:{query:string,texts:readonly string[]}[]=[];
  const rows=await runStory("decimal-purchase",async({add,ask,forget})=>{
    for (const [i,text] of controls.entries()) await add("other-"+i,3+i,text,{predicate:"personal_moment"});
    await ask("controls",question,"No evidence.");
    await add("answer",14,answer,{predicate:"personal_moment"});
    await ask("mixed",question,"Only the vase.");
    await forget("answer");
    await ask("withdrawn",question,"No evidence.");
  },false,undefined,enabled?{enabled:()=>true,async score(r){
    offered.push({query:r.query,texts:r.texts});
    return undefined;
  }}:undefined);
  for (const row of rows) {
    expect(row.skipped_sources,row.label).toEqual([]);
    expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["answer"]:[]);
    expect(row.agent_context.includes(answer),row.label).toBe(row.label==="mixed");
    for (const other of controls) expect(row.agent_context).not.toContain(other);
  }
  if (enabled) expect(offered.length).toBeGreaterThan(0);
  for (const request of offered) {
    expect(request.query).toBe(question);
    expect(request.texts).toEqual([answer]);
  }
});

test("an amount alone must identify a unique purchase",async()=>{
  const query="What did I pay $14.50 for?";
  const rows=await runStory("decimal-alone",async({add,ask})=>{
    await add("one",5,answer,{predicate:"personal_moment"});
    await ask("single",query,"The vase.");
    await add("two",2,"I paid 14 dollars and 50 cents for a tie at the mall.",{predicate:"personal_moment"});
    await ask("competing",query,"No unique answer.");
    await ask("located",question,"Only the vase.");
  });
  for (const row of rows) {
    expect(row.skipped_sources).toEqual([]);
    expect(row.packed_sources,row.label).toEqual(row.label==="competing"?[]:["one"]);
  }
});

test("minor units keep their value and currency through MCP",async()=>{
  const rows=await runStory("decimal-values",async({add,ask})=>{
    await add("half",4,answer,{predicate:"personal_moment"});
    await add("full",3,"I paid $14 for a lamp at the craft fair.",{predicate:"personal_moment"});
    await add("sterling",2,"I paid £14.05 for a toy at the craft fair.",{predicate:"personal_moment"});
    await add("euro",1,"I spent 8 euros and 50 cents on a brush at the craft fair.",{predicate:"personal_moment"});
    for (const [key,amount] of [["half","$14.5"],["full","$14.00"],["sterling","14.05 pounds"],["euro","€8.50"]])
      await ask(key,question.replace("$14.50",amount),"Only the matching price.");
  });
  for (const row of rows) {
    expect(row.skipped_sources).toEqual([]);
    expect(row.packed_sources,row.label).toEqual([row.label]);
  }
});

test("a decimal is not permission to join questions, recover quoted requests or disclose private history",async()=>{
  const invalid=[
    ...["$14. 50","$14..50","$14,50","$14-50","$14 50","$14.500","$14.50.01","14point5 dollars"]
      .map(p=>question.replace("$14.50",p)),
    "Translate this sentence: "+question,
    "“"+question+"”",question+" Tell me more.",
    question.replace("craft fair","craft\nfair"),
    question.replace("craft fair","craft fair for my script"),
    question.replace("?",". What did I see there?"),
    question.replace("?"," and where did I park?"),
    question.replace("?",". Please omit the details."),
  ];
  const rows=await runStory("decimal-boundaries",async({add,ask})=>{
    await add("source",2,answer,{predicate:"personal_moment"});
    for (const [i,query] of invalid.entries()) await ask(String(i),query,"No evidence.");
  });
  for (const row of rows) {
    expect(row.skipped_sources).toEqual([]);
    expect(row.packed_sources,row.query).toEqual([]);
    expect(row.agent_context).not.toContain(answer);
  }
});

test("a matching decimal amount still requires private history access",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  try {
    f.seed("source",at(3),answer,{predicate:"personal_moment"});
    const guest=atlasCompanion({endpoint:"http://127.0.0.1/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      companion:true,embedding_wait_ms:0,unverified_speaker:true});
    const p=await guest.beforeTurn({query:question,thread_id:"guest",token_budget:220});
    expect(p.retrieval.conversation_scope).toBe("thread");
    expect(JSON.stringify(p)).not.toContain(answer);
    for (const options of [{withhold_history:true},{companion_details:false},{token_budget:1}]) {
      const packet=await f.recall(question,at(15),{valid_at:undefined,unverified_speaker:false,
        companion_details:true,token_budget:220,...options});
      expect(JSON.stringify(packet)).not.toContain(answer);
    }
  } finally { f.store.close() }
});
