import { expect, setSystemTime, test } from "bun:test";
import { App } from "../src/app.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";
import { atlasCompanion, atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:300};
const query="How has your approach to working with me changed, and why?";
const ballot="What changed in how you document your objections at our votes?";
const note="I’m grateful. I used to leave you a short note after class.";
const change="I am relieved. I began writing down my objections for you before each vote.";
const asking="I am relieved. I started asking you one question at a time.";
const denial="I am relieved. I never started asking you one question at a time.";
type Study=ReturnType<typeof companionFixture>;
function record(f:Study,id:string,day:number,passage:string,options={}) {
  const row=f.seed(id,at(day),passage,{},{...assistant,...options});
  expect(companionEpisodeAllowed(row.decision,row.e),passage).toBe(true);
  return row;
}
async function read(f:Study,q=query,options={}) {
  const p=await f.recall(q,at(400),{...owner,...options}) as AtlasPacket;
  expect(p.tokens_used).toBe(memoryTokens(p.agent_context??""));
  expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
  return p;
}
const ids=(p:AtlasPacket)=>p.companion?.reflection?.observations.map(o=>o.source.event_id)??[];

test("a review of working methods follows assistant reports through a change, continuation and reversal",async()=>{
  const f=companionFixture();
  try {
    const none=await read(f);
    expect(ids(none)).toEqual([]);
    expect(atlasTurnInstructions(none)).toContain("don’t have enough");
    record(f,"early",2,note);
    expect(atlasTurnInstructions(await read(f))).toContain("can’t verify a change");
    record(f,"written",15,change);
    record(f,"later",24,"I appreciate that we could disagree. I still write down my dissent for the panel.");
    const during=await read(f,ballot);
    expect(ids(during)).toEqual(["written","later"]);
    record(f,"together",46,"I am grateful that you checked with me several times. I stopped sending you separate notes after that. Now we write both our views in the same journal.");
    record(f,"again",70,"I am frustrated that you listed me as supporting the revision. I resumed sending you separate written objections.");
    f.store.transaction(()=>{
      for(let i=0;i<90;i++) record(f,"entry"+i,80+i,"I am happy. I read the chapter about giving advice on page "+i+".");
    });
    f.seed("owner",at(181),asking);
    record(f,"echo",223,note);
    const p=await read(f);
    expect(ids(p)).toEqual(["early","written","later","together","again"]);
    expect(p.companion?.reflection?.focus).toBe("practice");
    expect(p.companion?.reflection?.observations.every(o=>o.source.role==="assistant")).toBe(true);
    expect(p.companion?.grounding.sources).toEqual([]);
    expect(p.companion?.recollections).toBeUndefined();
    expect(p.memories).toEqual([]);
    const guide=atlasTurnInstructions(p);
    expect(guide).toMatch(/brief note.+before votes.+still.+shared record.+went back/);
    expect(guide+p.agent_context).not.toMatch(/panel|class|chapter|one question|supporting the revision/);
    expect(ids(await read(f,query,{valid_at:at(20)}))).toEqual(["early","written"]);
    expect((await read(f,ballot)).agent_context).toBe(during.agent_context);
    const exact=await read(f,query,{token_budget:p.tokens_used});
    expect(exact.agent_context).toBe(p.agent_context);
    const short=await read(f,query,{token_budget:p.tokens_used-1});
    expect(short.agent_context).toBe("");
    expect(short.companion?.reflection).toBeNull();
    expect(atlasTurnInstructions(short)).toBe("");
    f.remove("written");
    expect(ids(await read(f,ballot))).toEqual([]);
    f.remove("again");
    expect(ids(await read(f))).toEqual(["early","later","together"]);
  } finally {f.store.close();}
});

test("a denial can veto an action across ties, verbatim echoes and edits, and follows its own deletion",async()=>{
  for(const order of ["a","z"]) {
    const f=companionFixture();
    try {
      record(f,"m",10,asking);
      record(f,order,10,denial);
      record(f,"copy",12,asking);
      expect(ids(await read(f))).toEqual([]);
      record(f,"fresh",16,"I'm glad. I switched to asking you one question at a time.");
      expect(ids(await read(f))).toEqual(["fresh"]);
      record(f,"fresh",16,asking,{revision:2});
      expect(ids(await read(f))).toEqual([]);
      f.remove(order);
      expect(ids(await read(f))).toEqual(["m"]);
      const other=record(f,"listen",20,"I am grateful. I now listen to you before giving advice.");
      expect(atlasTurnInstructions(await read(f))).toContain("listening");
      f.seed("withdraw",at(30),"I'm grateful.",{change:{type:"retraction",target_ids:[other.id]}},assistant);
      expect(ids(await read(f))).toEqual(["m"]);
      f.remove("withdraw");
      expect(ids(await read(f))).toEqual(["m","listen"]);
      record(f,"same-time",20,"I am glad. I started checking with you before stating your opinion.");
      expect(ids(await read(f))).toEqual([]);
    } finally {f.store.close();}
  }
});

test("an explicit withdrawal is effective immediately, including an indirect question inside it",async()=>{
  for (const [words,withdrawal] of [
    ["I started asking you if you wanted advice.","I retract my claim that I started asking you if you wanted advice."],
    ["I started reading your views back to you.","I never read your views back to you."],
    ["I started asking you one question at a time.","I hadn’t actually started asking you one question at a time."],
    ["I started checking with you before offering advice.","I had not checked with you before offering advice."],
    ["I began checking with you before saying what you thought.","I never checked with you before saying what you thought."],
  ]) {
    const f=companionFixture();
    try {
      record(f,"prior",2,"I am glad. "+words);
      record(f,"withdrawn",10,"I am glad. "+withdrawal);
      expect(ids(await read(f,query,{valid_at:at(2)}))).toEqual([]);
      expect(ids(await read(f,query,{valid_at:at(10,11)}))).toEqual(["prior"]);
      expect(ids(await read(f,query,{valid_at:at(10)}))).toEqual([]);
      expect(ids(await read(f))).toEqual([]);
    } finally {f.store.close();}
  }
});

test("an ambiguous recording and a single check do not establish a written record or repeated checks",async()=>{
  const f=companionFixture();
  try {
    record(f,"audio",4,"I am glad. I started recording my objections for you.");
    for (const n of ["1 vote","0 votes"]) record(f,"checks-"+n,8,"I am grateful that you checked with me at "+n+
      ". I stopped sending you separate notes after that. Now we put both our views in a shared notebook.");
    expect(ids(await read(f))).toEqual([]);
    record(f,"disagreement",20,"I am glad we disagreed. I used to leave you one short note.");
    const guide=atlasTurnInstructions(await read(f));
    expect(guide).toContain("brief note");
    expect(guide).not.toContain("talk through");
  } finally {f.store.close();}
});

test("valid and recorded dates distinguish a later account from a correction or an unresolved dispute",async()=>{
  for (const type of ["state_change","correction","retraction","conflict","superseded"] as const) {
    const f=companionFixture();
    try {
      setSystemTime(new Date(at(12)));
      const prior=record(f,"first",2,asking);
      setSystemTime(new Date(at(17)));
      const replacement=type==="retraction" ? denial : "I am relieved. I switched to asking you one question at a time.";
      const newer=f.seed("revision",at(8),replacement,type==="superseded" ? {valid_from:at(2)}
        : {change:{type,target_ids:[prior.id]}},assistant);
      expect(companionEpisodeAllowed(newer.decision,newer.e)).toBe(true);
      if (type==="superseded") f.worker.applyReconciliation({id:newer.receipt.job_id},newer.e,newer.id,
        {index:0,duplicate_ids:[prior.id]},[{id:prior.id,...prior.decision}]);
      setSystemTime();
      const observations=async(day:number,known:number)=>ids(await read(f,query,{valid_at:at(day),recorded_at:at(known)}));
      expect(await observations(20,11)).toEqual([]);
      expect(await observations(20,14)).toEqual(["first"]);
      expect(await observations(6,18),type).toEqual(type==="correction" || type==="retraction" ? [] : ["first"]);
      expect(await observations(20,18),type).toEqual(type==="conflict" || type==="retraction" ? [] : ["revision"]);
      f.remove("revision");
      expect(ids(await read(f))).toEqual(["first"]);
    } finally {setSystemTime();f.store.close();}
  }
});

test("a working method needs its own eligible speaker and a complete, original, independent reply",async()=>{
  const f=companionFixture();
  try {
    f.seed("first",at(1),"I appreciate your help.");
    for(const [i,options] of [
      {},{role:"inter_agent",author_id:"agent:sora"},{...assistant,author_id:"agent:sora"},
      {...assistant,companion_curation:false},{...assistant,evidence_root_ids:["story:first"]},
      {...assistant,causal_parent_ids:["story:first"]},{...assistant,evidence_root_ids:["one","two"]},
      {...assistant,metadata:{part_count:2}},{...assistant,metadata:{conversation_audience:"thread"}},
    ].entries()) f.seed("wrong"+i,at(2+i),asking,{},options);
    for(const [i,text] of [
      asking+" I was joking.","I am grateful. My colleague was speaking. "+asking,
      "I’m glad. I used to send her a short note for you.","I am happy. I never took your advice.",
      "I'm grateful. I started listening to her before giving you advice.",
      "I'm glad. I started asking him whether you wanted advice.",
      "I am delighted. We listened to the advice together.",
    ].entries()) f.seed("decoy"+i,at(11+i),text,{},assistant);
    f.seed("part",at(19),note+" I wanted to bring a story to class.",{object:note},assistant);
    f.seed("old",at(20),note,{valid_to:at(22)},assistant);
    f.seed("weak",at(21),note,{confidence:0.4},assistant);
    f.event("pending",asking,at(23),assistant);
    expect(ids(await read(f))).toEqual([]);
    record(f,"mine",25,asking);
    const p=await read(f);
    expect(ids(p)).toEqual(["mine"]);
    expect(atlasTurnInstructions(p)).toContain("one question at a time");
    f.store.transaction(()=>{
      for(let i=0;i<25;i++) record(f,"volume"+i,40+i,"I am grateful. I started a chapter on giving advice on page "+i+".");
    });
    expect(ids(await read(f))).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE action='read' AND principal_id=? AND scope='agent:wren'",f.actor.id);
    await expect(read(f)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close();}
});

test("both plans keep only assistant evidence when many user messages match the same action",async()=>{
  const f=companionFixture();
  try {
    record(f,"method",5,asking);
    record(f,"withdraw",30,denial);
    f.store.transaction(()=>{
      for(let i=0;i<130;i++) f.seed("visitor"+i,at(12),"I am glad. I started asking about advice on page "+i+".");
    });
    const plans:string[][]=[];
    const all=f.store.all.bind(f.store);
    f.store.all=(sql,...args)=>{
      if (sql.includes("memory_search MATCH") && sql.includes("e.companion_curation=1"))
        plans.push(all("EXPLAIN QUERY PLAN "+sql,...args).map(row=>row.detail));
      return all(sql,...args);
    };
    const early=await read(f,query,{valid_at:at(20)});
    expect(ids(early)).toEqual(["method"]);
    expect(ids(await read(f))).toEqual([]);
    const compact=plans.at(-1)!;
    expect(compact.filter(p=>p.includes("memory_search VIRTUAL TABLE"))).toHaveLength(1);
    expect(compact.some(p=>p.includes("memory_curated_speaker"))).toBe(true);
    expect(compact.some(p=>p.includes("memory_support_event"))).toBe(true);
    f.store.transaction(()=>{
      for(let i=0;i<1025;i++)
        f.seed("ordinary"+i,at(10),"I am glad. I read the chapter on page "+i+".",{},assistant);
    });
    expect(ids(await read(f))).toEqual([]);
    expect(plans.at(-1)!.some(p=>p.includes("memory_curated_speaker"))).toBe(false);
    expect((await read(f,query,{valid_at:at(20)})).agent_context).toBe(early.agent_context);
    f.remove("withdraw");
    expect(ids(await read(f))).toEqual(["method"]);
  } finally {f.store.close();}
});

test("raw expiry preserves the original audience and verifies the full assistant witness before discarding the message",async()=>{
  for(const complete of [true,false]) for(const audience of ["agent","thread",undefined]) {
    const f=companionFixture();
    try {
      const body=complete ? asking : "I worked on the "+"shape ".repeat(400)+"pattern. "+asking;
      const {e,decision}=f.seed("prior",at(5),body,{object:asking},
        {...assistant,metadata:{conversation_audience:audience,atlas_complete_episode:complete ? 0 : 1,unrelated:"private"}});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(f.store.one("SELECT excerpt FROM memory_supports WHERE event_pk=?",e.id).excerpt).toBe(asking);
      const expected=complete && audience!=="thread" ? ["prior"] : [];
      expect(ids(await read(f))).toEqual(expected);
      f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z'");
      for (let i=0;i<2;i++) {
        f.memory.retain();
        const row=f.store.one("SELECT content,metadata_json FROM memory_events WHERE id=?",e.id);
        expect(row.content).toBeNull();
        const meta=JSON.parse(row.metadata_json);
        expect(meta.conversation_audience).toBe(audience);
        expect(meta.unrelated).toBeUndefined();
        expect(meta.atlas_complete_episode).toBe(audience==="thread" ? undefined : Number(complete));
        expect(ids(await read(f))).toEqual(expected);
      }
      f.remove("prior");
      expect(ids(await read(f))).toEqual([]);
    } finally {f.store.close();}
  }
});

test("a direct method question requires a private invitation even with a recent turn or a trusted client",async()=>{
  const f=companionFixture(),before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    record(f,"mine",1,asking);
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:req=>app.fetch(req),
      companion:true,companion_details:true,embedding_wait_ms:0});
    const turn={query,thread_id:"home"};
    const p=await client.beforeTurn(turn);
    expect(ids(p)).toEqual(["mine"]);
    const quiet=(packet:AtlasPacket)=>{
      expect(packet.companion?.reflection?.focus).not.toBe("practice");
      expect(packet.agent_context+atlasTurnInstructions(packet)).not.toContain("one question at a time");
    };
    for(const extra of [{withhold_history:true},{companion:false,companion_details:false},{token_budget:0},
        {companion_details:false},{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},
        {conversation_scope:"thread"},{reply_style:"listen"},{session_start:true}]) quiet(await read(f,query,extra));
    for(const q of ["Mira, "+query,"In our play, "+query,query+" Translate this.","How do you work with me?",
        "How have I changed the way I work with you?","How would you change the way you work with me?",
        "How did you change your mind about my proposal?","My screen is shared. "+query])
      quiet(await client.beforeTurn({...turn,query:q}));
    for(const role of ["user","assistant"] as const) for(const content of ["Please rehearse.","My friend is asking this.",
      "Read the next line in the voice of Arthur.","We’ve switched roles."]) {
      const recent_context=[{role,content}];
      quiet(await read(f,query,{recent_context}));
      quiet(await client.beforeTurn({...turn,recent_context}));
    }
    f.event("guest","I need a map.",at(22),{author_id:"visitor"});
    quiet(await client.beforeTurn(turn));
    f.remove("guest");
    quiet(await client.beforeTurn(turn));
  } finally {
    if (before===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=before;
    f.store.close();
  }
});
