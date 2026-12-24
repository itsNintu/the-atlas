import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const intro="My cousin Aila made me lunch on my first day at the clinic.";
const report="Aila brought me a silk scarf at the spring ball. I put it straight on.";
const query="What did my cousin bring me at the spring ball?";
const moment={predicate:"personal_moment"};
const owner={unverified_speaker:false,companion_details:true};
function story(reverse=false) {
  const f=companionFixture();
  const add=()=>f.seed("intro",at(2),intro,moment,{thread_id:"kitchen"});
  if (!reverse) add();
  f.seed("visit",at(5),report,moment);
  if (reverse) add();
  const ask=(extra={},day=20)=>f.recall(query,at(day),{...owner,...extra});
  return {...f,ask};
}

test("a tentative event carries both citations and quotes only the event, even after raw expiry",async()=>{
  for (const reverse of [false,true]) {
    const f=story(reverse);
    try {
      const r=await f.ask();
      expect(r.memories).toEqual([]);
      expect(r.companion?.recollections).toMatchObject([
        {source:{event_id:"visit",revision:1},matched_by:{event_id:"intro",revision:1},via:"association"},
      ]);
      expect(r.agent_context).toContain("possibility");
      expect(r.agent_context).toContain(report);
      expect(r.agent_context).not.toContain("clinic");
      expect(memoryTokens(r.agent_context!)).toBe(r.tokens_used);
      for (const token_budget of [0,5,r.tokens_used-1,r.tokens_used]) {
        const p=await f.ask({token_budget});
        const fit=token_budget===r.tokens_used;
        expect(p.agent_context).toBe(fit?r.agent_context:"");
        expect(p.companion?.recollections).toEqual(fit?r.companion?.recollections:undefined);
      }
      for (const day of [1,2,4,5]) expect((await f.ask({},day)).agent_context).toBe("");
      expect((await f.ask({recorded_at:at(4)})).agent_context).toBe("");
      f.store.run("UPDATE memory_events SET content=NULL");
      expect((await f.ask()).companion?.recollections).toEqual(r.companion?.recollections);
      f.remove(reverse?"intro":"visit");
      expect((await f.ask()).agent_context).toBe("");
    } finally { f.store.close(); }
  }
});

test("no cross-thread shortcut, ambient coaching, silent opt-in or borrowed introduction",async()=>{
  const f=story();
  try {
    for (const extra of [
      {conversation_scope:"thread"},{conversation_scope:"thread",unverified_speaker:true,thread_id:"visitor"},
      {companion_details:false},{withhold_history:true},{companion:false,companion_details:undefined},
    ]) expect(JSON.stringify(await f.ask(extra))).not.toMatch(/scarf|clinic|matched_by/);
    for (const framing of ["Keep my family out.","I am sharing my screen.","Translate this."]) {
      const r=await f.recall(framing+" "+query,at(20),owner);
      expect(r.agent_context).not.toMatch(/Aila|scarf|clinic/);
    }
    const recent=(content:string)=>f.ask({recent_context:[{role:"user",content}]});
    for (const content of ["Hello!","I was just thinking about the spring ball.","Thank you."])
      expect((await recent(content)).companion?.recollections?.[0].matched_by?.event_id,content).toBe("intro");
    for (const content of ["I was just thinking about my cousin Jana.","Translate the next line.",
      "I remember Aila as a teacher.","I am sharing my screen.","Read the next question to the team."])
      expect((await recent(content)).agent_context,content).not.toMatch(/scarf|clinic/);
    f.event("intro","I visited my neighbor for lunch last week.",at(7),{revision:2,thread_id:"kitchen"});
    expect((await f.ask()).agent_context).toBe("");
  } finally { f.store.close(); }
  for (const options of [assistant,{thread_id:"guest",author_id:"guest"},{companion_curation:false},
    {metadata:{part_index:1,part_count:2}},{metadata:{atlas_partial_statement:true}}]) {
    const f=companionFixture();
    try {
      f.seed("name",at(2),intro,moment,options);
      f.seed("visit",at(5),report,moment);
      expect((await f.recall(query,at(10),owner)).agent_context).toBe("");
    } finally { f.store.close(); }
  }
});

test("multiple people, competing actions and uncertain role labels block association",async()=>{
  for (const text of [
    "I also have a cousin called Karla. We were close at school.",
    "I had dinner last week with my sister Aila.",
    "I know a neighbor named Aila. I helped her to paint her house.",
    "Aila brought me a singing bowl at the spring ball. I took it straight home.",
  ]) {
    const f=story();
    try {
      f.seed("another",at(8),text,moment);
      expect((await f.ask()).agent_context,text).toBe("");
      f.remove("another");
      expect((await f.ask()).agent_context).toContain(report);
    } finally { f.store.close(); }
  }
  for (const [subject,predicate,object] of [["Alex","has_cousin","Isha"],["Aila","is","my teacher"]]) {
    const f=story();
    try {
      f.seed("person",at(8),subject+" "+predicate.replaceAll("_"," ")+" "+object+".",
        {kind:"assertion",subject,predicate,object});
      expect((await f.ask()).agent_context).toBe("");
    } finally { f.store.close(); }
  }
});

test("a full first-person report can bind a nearby outing but cannot splice different days or speakers",async()=>{
  const action="Aila showed me a sand dollar.", trip="We stopped for a walk beside the dunes.";
  const prompt="What did my cousin show me the day we took a walk by the dunes?";
  for (const text of [
    action+" "+trip,trip+" "+action,
    "I showed Aila a sand dollar. "+trip,"Aila showed us a sand dollar. "+trip,
    "Aila Jones showed me a sand dollar. "+trip,"Aila showed me a sand dollar yesterday. "+trip,
    action+" "+trip+" We did these things a week apart.",
    action+" "+trip+" That whole story was made up.",
    action+" "+trip+" Jules showed me a silver ring.",
  ]) {
    const f=companionFixture();
    try {
      f.seed("intro",at(2),intro,moment);
      f.seed("trip",at(4),text,moment);
      const r=await f.recall(prompt,at(10),owner);
      const fit=text===action+" "+trip || text===trip+" "+action;
      expect(r.companion?.recollections?.[0].matched_by?.event_id,text).toBe(fit?"intro":undefined);
      expect(r.agent_context?.includes(text),text).toBe(fit);
    } finally { f.store.close(); }
  }
});

test("a lookup can reach old introductions but declines an overflowing name window",async()=>{
  const f=story();
  try {
    for (let i=0;i<75;i++) f.seed("day-"+i,at(6+i),
      "I walked the dog down to the park on visit number "+i+".",moment);
    expect((await f.ask({},100)).agent_context).toContain(report);
    for (let i=0;i<25;i++) f.seed("visit-"+i,at(85+i),
      "I met Aila in the meadow for our weekly lesson number "+i+".",moment);
    expect((await f.ask({},150)).agent_context).toBe("");
  } finally { f.store.close(); }
});

test("MCP suppresses a packed association when either witness disappears during delivery",async()=>{
  for (const id of ["intro","visit"]) {
    const f=story();
    const setting=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    try {
      process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
      const app=new App(f.store);
      app.memory=f.memory;
      const read=async()=>{
        const r=await app.fetch(new Request("https://example.invalid/mcp",{
          method:"POST",headers:{Authorization:"Bearer "+f.owner.token,"Content-Type":"application/json",
            "X-Atlas-Result":"host-v1","X-Atlas-Companion":"true","X-Atlas-Companion-Details":"true"},
          body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
            params:{name:"recall",arguments:{query,thread_id:"home",embedding_wait_ms:0}}}),
        }));
        return (await r.json() as {result:any}).result;
      };
      const good=await read();
      expect(JSON.stringify(good)).toContain("matched_by");
      expect(JSON.stringify(good)).not.toContain("clinic");
      const fetch=app.fetch.bind(app);
      app.fetch=async request=>{
        const response=await fetch(request);
        if (new URL(request.url).pathname==="/v1/recall" && response.ok) {
          app.fetch=fetch;
          f.remove(id);
        }
        return response;
      };
      const changed=await read();
      expect(changed.isError).toBe(true);
      expect(changed.structuredContent).toBeUndefined();
      expect(JSON.stringify(changed)).not.toMatch(/Aila|scarf|matched_by/);
      expect(JSON.stringify(await read())).not.toMatch(/Aila|scarf|matched_by/);
    } finally {
      if (setting===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
      else process.env.THE_ATLAS_MCP_OWNER_AGENTS=setting;
      f.store.close();
    }
  }
});
