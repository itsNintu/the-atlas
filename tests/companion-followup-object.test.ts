import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};
const examples=[
  ["I brought my own hiking backpack to the mending workshop.","Was that the one with a torn strap?",
    "What did it come back with?",
    "At the mending workshop I handed over my own backpack. It came back with a new buckle in place of the torn strap.",
    "I mended my friend's hiking backpack at the mending workshop. I used a belt to replace the torn strap."],
  ["We took our own bicycle to the winter fair.","Did that one need a new tire?",
    "What happened to it?",
    "At the winter fair we asked about a tire for our bicycle. It came back with a new handlebar instead.",
    "At the winter fair we brought a neighbor's bicycle. We had a new tire fitted."],
  ["I took my camera to the film festival.","Did that one need a new lens?",
    "What did it end up with instead?",
    "At the film festival I needed a lens for my camera. It came back with a tiny sticker instead.",
    "I took my friend's camera to the film festival to replace the lens. I left it by the fire."],
] as const;
const pair=(content:string,reply:string)=>[{role:"user",content},{role:"assistant",content:reply}];
function seed(f:ReturnType<typeof companionFixture>,id:string,day:number,text:string) {
  const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
}

for (const [lead,reply,query,target,other] of examples)
test("the follow-up keeps the owner of the item in “"+lead+"”",async()=>{
  for (const first of ["owner","other"]) {
    const f=companionFixture();
    const read=async(wanted:boolean)=>{
      const packet=await f.recall(query,at(9),{...owner,recent_context:pair(lead,reply)});
      expect(packet.agent_context).not.toContain(other);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(wanted?["owner"]:[]);
      if (wanted) expect(packet.agent_context).toContain(target);
      else expect(packet.agent_context).not.toContain(target);
    };
    try {
      const add=(id:string)=>id==="other" ? seed(f,id,2,other) : seed(f,id,1,target);
      add(first);
      await read(first==="owner");
      add(first==="other" ? "owner" : "other");
      await read(true);
      f.remove("owner");
      await read(false);
    } finally {f.store.close();}
  }
});

test("an ambiguous exchange or a different speaker cannot introduce the owner's item",async()=>{
  const [lead,reply,query,target]=examples[0];
  const f=companionFixture();
  try {
    seed(f,"owner",1,target);
    const context=pair(lead,reply), [u,a]=context;
    const read=async(recent_context:unknown[],extra={})=>{
      const p=await f.recall(query,at(9),{...owner,recent_context,...extra});
      return p.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    expect(await read([u])).toEqual(["owner"]);
    expect(await read([{...u,author_id:"alex"},{...a,author_id:"agent:wren"}])).toEqual(["owner"]);
    for(const turns of [
      [{...u,role:"assistant"}],[a,u],[u,u],[{...u,role:"assistant"},{...a,role:"user"}],
      [{...u,author_id:"visitor"},a],[u,{...a,author_id:"agent:other"}],
      [{...u,omit_from_search:true},a],[u,{...a,type:"generated_notification"}],
      pair("I brought my own hiking backpack or my suitcase to the mending workshop.",reply),
      pair("I brought my own hiking backpack to the mending workshop. I also took a jacket.",reply),
      pair(lead,"I was talking about my own hiking backpack at the mending workshop."),
      pair(lead,"Did you mean the suitcase at the mending workshop?"),
      pair(lead,"Was it my own hiking backpack at the mending workshop?"),
      pair(lead,"Was it a suitcase with a torn strap?"),
      pair(lead,"Was that the one at the mending workshop? He took a jacket too."),
      pair(lead,"Was that the one with a torn strap or the one belonging to your friend?"),
    ]) expect(await read(turns),JSON.stringify(turns)).toEqual([]);
    for(const settings of [{withhold_history:true},{companion_details:false},{session_start:true},
        {unverified_speaker:true,conversation_scope:"thread"},{conversation_scope:"thread"}])
      expect(await read(context,settings),JSON.stringify(settings)).toEqual([]);
  } finally {f.store.close()}
});

test("a mention in the same setting cannot stand in for the owned item",async()=>{
  const [lead,reply,query,target]=examples[0];
  const f=companionFixture();
  const read=async()=> (await f.recall(query,at(9),{...owner,recent_context:pair(lead,reply)}))
    .companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    for (const [i,text] of [
      "At the mending workshop I handed over a hiking backpack. It had a torn strap.",
      "At the mending workshop I handed over my hiking boots. A backpack had a torn strap.",
      "At the mending workshop I fixed my own backpack strap. I came home with a new buckle.",
      "At the mending workshop I returned her backpack, not my own hiking backpack.",
      "I handed over my own travel backpack at the mending workshop. It had a torn strap.",
      "I brought my own hiking backpack to the mending workshop. My friend's backpack came back with a new strap.",
      "I took my own hiking backpack to the winter workshop instead. Its strap was torn.",
      "At the winter fair I showed my own hiking backpack to the mending workshop manager.",
      "I left my own hiking backpack at home and took a coat to the mending workshop.",
    ].entries()){
      seed(f,"other"+i,i+1,text);
      expect(await read(),text).toEqual([]);
      f.remove("other"+i);
    }
    seed(f,"owner",1,target);
    expect(await read()).toEqual(["owner"]);
    seed(f,"alternative",2,"I took my own hiking backpack to the mending workshop. It came back with a patched strap.");
    expect(await read()).toEqual([]);
  } finally {f.store.close()}
});

test("a venue's other event cannot answer a question about the same item",async()=>{
  const f=companionFixture();
  const lead="I took my own rocking chair to the craft shop's birthday.";
  const read=async()=> (await f.recall("What happened to it?",at(9),{
    ...owner,recent_context:pair(lead,"Was that the one with a broken leg?"),
  })).companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    seed(f,"other",1,"At the craft shop's reopening I brought my own rocking chair. The leg was broken.");
    expect(await read()).toEqual([]);
    seed(f,"owner",2,"At the craft shop's third anniversary I showed my own rocking chair. Its broken leg was finally fixed.");
    expect(await read()).toEqual(["owner"]);
    f.remove("owner");
    expect(await read()).toEqual([]);
  } finally {f.store.close();}
});

test("the recent words cannot supply missing provenance for an account",async()=>{
  const [lead,reply,query,target,other]=examples[0];
  const personal={predicate:"personal_moment"};
  for (const [name,claim,flags] of [
    ["borrowed",personal,{evidence_root_ids:["story:other"]}],
    ["partial",personal,{metadata:{part_count:2}}],
    ["weak",{...personal,confidence:0.25},{}],
    ["excerpt",{...personal,object:target},{}],
  ] as const) {
    const f=companionFixture();
    try {
      seed(f,"other",1,other);
      f.seed(name,at(2),name==="excerpt" ? target+" I stayed late." : target,claim,flags);
      const p=await f.recall(query,at(9),{...owner,recent_context:pair(lead,reply)});
      expect(p.companion?.recollections,name).toBeUndefined();
      expect(p.agent_context).not.toContain(target);
      expect(p.agent_context).not.toContain(other);
    } finally {f.store.close();}
  }
});

test("a missing qualifier, a different actor or a hypothetical trip cannot identify the item",async()=>{
  const f=companionFixture();
  const lead="I took my own wedding dress to the repair cafe.";
  const known="At the repair cafe I showed my own wedding dress. It came back with a new zipper.";
  const read=async()=> (await f.recall("What happened to it?",at(12),{
    ...owner,recent_context:pair(lead,"Did that one need a new zipper?"),
  })).companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    for (const [i,wrong] of [
      lead,
      lead+" I had a coffee.",
      known.replace("wedding ",""),
      known.replace("I showed","my sister showed"),
      known.replace("I showed","I nearly showed"),
      known.replace("I showed","I pretended to show"),
      known.replace("I showed","I planned to show"),
      known.replace("I showed","I talked about"),
      known.replace("It came back","My sister's coat came back"),
      known+" I was mistaken.",
      "I took my own wedding dress from the repair cafe. It had a new zipper.",
    ].entries()) {
      seed(f,"other"+i,1,wrong);
      expect(await read(),wrong).toEqual([]);
      seed(f,"right"+i,2,known);
      expect(await read(),wrong).toEqual(["right"+i]);
      f.remove("right"+i);
      expect(await read(),wrong).toEqual([]);
      f.remove("other"+i);
    }
  } finally {f.store.close();}
});

test("a later denial of the same trip vetoes the follow-up until renewed or removed",async()=>{
  const [lead,reply,query,target]=examples[0];
  const f=companionFixture();
  const read=async()=> (await f.recall(query,at(12),{...owner,recent_context:pair(lead,reply)}))
    .companion?.recollections?.map(r=>r.source.event_id)??[];
  const denial="I never brought my own hiking backpack to the mending workshop.";
  try {
    seed(f,"old",1,denial);
    seed(f,"first",2,target);
    seed(f,"different",3,denial.replace("hiking","school"));
    seed(f,"elsewhere",4,denial.replace("mending","pottery"));
    expect(await read()).toEqual(["first"]);
    seed(f,"withdrawn",5,denial);
    expect(await read()).toEqual([]);
    seed(f,"again",6,target);
    expect(await read()).toEqual(["again"]);
    f.remove("again");
    expect(await read()).toEqual([]);
    f.remove("withdrawn");
    expect(await read()).toEqual(["first"]);
    seed(f,"tie",2,"I didn't bring my own hiking backpack to the mending workshop.");
    expect(await read()).toEqual([]);
    f.remove("tie");
    seed(f,"other-action",7,"At the mending workshop I never sold my own hiking backpack.");
    expect(await read()).toEqual(["first"]);
    seed(f,"denied-action",8,"At the mending workshop I never handed over my own hiking backpack.");
    expect(await read()).toEqual([]);
    f.remove("denied-action");
    seed(f,"correction",7,target+" I was mistaken.");
    expect(await read()).toEqual([]);
  } finally { f.store.close() }
});

test("a crowded item history can hide a conflict outside the search window",async()=>{
  const [lead,reply,query,target]=examples[0];
  const f=companionFixture();
  const read=async()=> (await f.recall(query,at(28),{...owner,recent_context:pair(lead,reply)}))
    .companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    for (let i=1;i<24;i++) seed(f,"other"+i,i,"I mentioned the backpack on day "+i+".");
    seed(f,"recent",24,target);
    expect(await read()).toEqual(["recent"]);
    seed(f,"earliest",1,"At the mending workshop I showed my own hiking backpack. It needed a patch.");
    expect(await read()).toEqual([]);
    f.remove("earliest");
    expect(await read()).toEqual(["recent"]);
  } finally { f.store.close() }
});

test("a personal birthday and a wedding anniversary are separate occasions",async()=>{
  const f=companionFixture();
  const read=async(event:string)=> (await f.recall("What happened to it?",at(9),{
    ...owner,recent_context:pair("I took my own rocking chair to Sam's "+event+".","Was that the one with a broken leg?"),
  })).companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    seed(f,"wedding",1,"At Sam's wedding anniversary I showed my own rocking chair. Its broken leg was fixed.");
    expect(await read("birthday")).toEqual([]);
    expect(await read("wedding anniversary")).toEqual(["wedding"]);
    seed(f,"party",2,"At Sam's birthday I showed my own rocking chair. It needed a new seat.");
    expect(await read("birthday")).toEqual(["party"]);
    expect(await read("wedding anniversary")).toEqual(["wedding"]);
    expect(await read("anniversary")).toEqual([]);
    f.remove("party");
    expect(await read("birthday")).toEqual([]);
  } finally { f.store.close() }
});

test("only an establishment's numbered celebration can restate its birthday as an anniversary",async()=>{
  const f=companionFixture();
  const read=async(event:string)=> (await f.recall("What happened to it?",at(9),{
    ...owner,recent_context:pair("I took my own rocking chair to the craft shop's "+event+".","Was that the one with a broken leg?"),
  })).companion?.recollections?.map(r=>r.source.event_id)??[];
  try {
    seed(f,"different",1,"At the craft shop's wedding anniversary I showed my own rocking chair. It needed a new seat.");
    expect(await read("birthday")).toEqual([]);
    seed(f,"first",2,"At the craft shop's first anniversary I showed my own rocking chair. Its broken leg was fixed.");
    expect(await read("birthday")).toEqual(["first"]);
    expect(await read("first birthday")).toEqual(["first"]);
    expect(await read("second birthday")).toEqual([]);
    f.remove("first");
    expect(await read("birthday")).toEqual([]);
  } finally { f.store.close() }
});
