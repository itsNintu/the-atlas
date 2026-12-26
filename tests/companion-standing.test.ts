import { expect,test } from "bun:test";
import { companionEpisodeAllowed, relatedEpisode } from "../src/companion-contract.ts";
import { preferenceEvidence } from "../src/companion-evidence.ts";
import { at,assistant,companionFixture } from "./companion-fixture.ts";
import { atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { memoryTokens } from "../src/memory.ts";
import { memoryGraph } from "../src/memory-graph.ts";

const before="From now on, when I bring up Dad, please ask whether I want company or suggestions before you start giving advice.";
const after="Wren, you can stop asking me to choose between company and ideas every time I mention Dad. Please start by staying with the detail I’ve given you. I’ll ask if I want advice.";
const worry="I’m missing Dad tonight and I’m not sure what I want from you.";
const privateRule="When I'm furious with Fabian, please let me get it out and wait for me to ask before you suggest a fix.";
const anger="I'm furious with Fabian again.";
const role={role:"user",agent_id:"wren",author_id:"alex"};
const decision=(object:string)=>({object,predicate:"support_preference",kind:"episode" as const,scope:"agent:wren",subject:"Speaker",object_entity:false});
const options={unverified_speaker:false,companion_details:true};
const guidance=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const original="Please be honest whenever I share my illustrations with you.";
const question="What do you think of my illustrations?";
const cancel="I withdraw my request about feedback on my illustrations.";
const assertion=(object:string,predicate="prefers_feedback")=>({
  kind:"assertion" as const, subject:"Alex", predicate, object,
});

test("empty private preference pages use indexed seeks and are checked again on each read",()=>{
  const f=companionFixture();
  try {
    const read=(day:number,audienceIds?:string)=>preferenceEvidence(f.memory,f.actor,{
      workspace:f.actor.workspace_id,agent:"wren",thread:"home",query:question,
      validAt:at(day),recordedAt:at(1000),details:true,audienceIds,
    }).map(item=>item.source.event_id);
    f.seed("other",at(1),original,assertion(original,"asks_robin"));
    f.seed("shared",at(1),original,{...assertion(original),scope:"user:alex"});
    f.seed("later",at(9),original,decision(original));
    const plans:string[][]=[];
    const all=f.store.all.bind(f.store);
    f.store.all=(sql,...args)=>{
      if (sql.includes("FROM memories m"))
        plans.push(all("EXPLAIN QUERY PLAN "+sql,...args).map(row=>row.detail));
      return all(sql,...args);
    };
    expect(read(8)).toEqual([]);
    f.store.all=all;
    expect(plans).toHaveLength(1);
    expect(plans[0]).toContainEqual(expect.stringMatching(/SEARCH .*memory_episode_predicate .*workspace_id=.*scope=.*predicate=.*valid_from</));
    expect(plans[0]).toContainEqual(expect.stringMatching(/SEARCH .*memory_owner_preferences_v1 .*workspace_id=.*scope=.*<expr>=.*valid_from</));
    expect(read(9)).toEqual(["later"]);
    f.remove("later");
    for (const [i,predicate] of ["prefers when worried","PREFERS","requests","asks","asks wren"].entries()) {
      const key="request-"+i;
      f.seed(key,at(2),original,assertion(original,predicate));
      expect(read(9)).toEqual([key]);
      f.remove(key);
      expect(read(9)).toEqual([]);
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    expect(()=>read(9)).toThrow("Agent graph grant required");
    expect(()=>read(9,"[]")).toThrow("Agent graph grant required");
  } finally { f.store.close(); }
});

test("guest and pre-consent rows cannot crowd an older, eligible source out of the fact search",async()=>{
  for(const dense of [false,true]) {
    const f=companionFixture();
    try {
      const {id}=f.seed("original",at(1),"I rehearse brass scales in the amber attic with my band.",
        {kind:"assertion",subject:"Band",predicate:"practices_in",object:"amber attic"});
      f.store.transaction(()=>{
        for(let i=0;i<200;i++) {
          // In the dense variant qualifying episodes disable the small-audience plan.
          if (dense && i%3===0) f.seed("moment-"+i,at(2),"I'm curious about exhibit "+i+".");
          f.seed("noise-"+i,at(3),"My collection includes a felt square mosaic"+i+".",
            {kind:"assertion",subject:"Collection",predicate:"includes",object:"felt square mosaic"+i},
            i%2 ? {thread_id:"visitor",author_id:"guest"} : {companion_curation:false});
        }
      });
      const find=async(extra={})=>(await f.recall("Where do I rehearse brass scales?",at(9),
        {...options,...extra})).memories.map(m=>m.id);
      expect(await find()).toEqual([id]);
      expect(await find({companion_details:false})).toEqual([]);
      expect(await find({unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"})).toEqual([]);
      f.remove("original");
      expect(await find()).toEqual([]);
    } finally { f.store.close(); }
  }
});

test("an ordinary index hit cannot supply a withdrawn or disabled style to a protected client",async()=>{
  const f=companionFixture();
  try {
    const {id}=f.seed("illustrations",at(1),original,assertion(original));
    const tea=f.seed("tea",at(1),"I prefer jasmine tea.",assertion("jasmine tea","prefers"));
    const inspect=(owner_view:boolean)=>memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(9),owner_view});
    expect(inspect(true).edges.map(e=>e.id)).toEqual([tea.id]);
    expect(inspect(false).edges.map(e=>e.id)).toContain(id);
    for (const withdrawn of [false,true]) {
      if (withdrawn) f.seed("withdrawn",at(2),cancel,decision(cancel));
      for (const companion_details of [true,false]) {
        const settings={...options,companion_details};
        const reply=await f.recall(question,at(9),settings);
        expect(reply.companion?.response.preference?.style).toBe(companion_details && !withdrawn?"candid":undefined);
        expect(reply.memories).toEqual([]);
        expect(JSON.stringify(reply)).not.toContain(original);
        expect((await f.recall(question,at(9),{unverified_speaker:false,companion:false})).context).toBe("");
        expect((await f.recall("What tea do I prefer?",at(9),settings)).context).toContain("jasmine tea");
      }
    }
  } finally {f.store.close();}
});

test("an alternative preference label or scope cannot reintroduce private instructions",async()=>{
  const f=companionFixture();
  try {
    for (const scope of ["user:alex","business:alex","agent:wren"]) {
      for (const predicate of ["preference","wants_feedback","prefers_feedback","approach"]) {
        const key=scope+"-"+predicate;
        f.seed(key,at(1),original,{...assertion(original,predicate),scope});
      }
    }
    f.seed("withdrawn",at(2),cancel,decision(cancel));
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    const graph=(owner_view:boolean)=>memoryGraph(f.memory,f.actor,{agent_id:"wren",valid_at:at(9),owner_view});
    // Inspection includes the twelve assertions and the private withdrawal.
    expect(graph(false).edges.length).toBe(13);
    expect(graph(true).edges).toEqual([]);
    for (const companion_details of [false,true]) {
      const packet=await f.recall(question,at(9),{...options,companion_details});
      expect(packet.companion?.response.preference).toBeUndefined();
      expect(packet.memories).toEqual([]);
      expect(JSON.stringify(packet)).not.toContain(original);
    }
  } finally {f.store.close();}
});

test("a supported withdrawal can retire a private reply style even if the curator files it elsewhere",async()=>{
  for (const scope of ["agent:wren","user:alex","business:alex"]) {
    const f=companionFixture();
    try {
      f.seed("earlier",at(1),original,decision(original));
      const ordinary={...assertion(cancel,"wants_feedback"),scope};
      f.seed("withdrawn",at(4),cancel,ordinary);
      const style=async(day:number)=>(await f.state(question,at(day),options)).response.preference?.style;
      expect(await style(3)).toBe("candid");
      expect(await style(4),scope).toBeUndefined();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await style(5)).toBeUndefined();
      f.remove("withdrawn");
      expect(await style(6)).toBe("candid");
      f.seed("another",at(7),cancel,ordinary,{thread_id:"another"});
      expect((await f.state(question,at(8),{...options,conversation_scope:"thread"}))
        .response.preference?.style).toBe("candid");
      expect(await style(8)).toBeUndefined();
      f.seed("renewal",at(9),original,decision(original));
      expect(await style(10)).toBe("candid");
    } finally { f.store.close(); }
  }
});

test("newer unrelated assertions and episodes cannot revive a withdrawn standing request",async()=>{
  for (const episodeFirst of [false,true]) {
    const f=companionFixture();
    try {
      const add=(key:string,day:number,text:string,episode:boolean)=>
        f.seed(key,at(day),text,episode?decision(text):assertion(text));
      const current=async(day=60)=>(await f.state(question,at(day),options)).response.preference?.source.event_id;
      add("before",1,original,episodeFirst);
      expect(await current()).toBe("before");
      add("withdrawal",2,cancel,!episodeFirst);
      expect(await current()).toBeUndefined();
      for (let i=0;i<32;i++) {
        const name="Kai"+String.fromCharCode(97+Math.floor(i/26),97+i%26);
        const other=episodeFirst ? "I prefer café tables near platform "+i+"."
          : "When I'm furious with "+name+", please listen before giving advice.";
        add("unrelated-"+i,3+i,other,!episodeFirst);
      }
      expect(await current()).toBeUndefined();
      expect(await current(1)).toBe("before");
      f.remove("withdrawal");
      expect(await current()).toBe("before");
      add("repeat",40,cancel,!episodeFirst);
      add("simultaneous",40,original,episodeFirst);
      expect(await current()).toBeUndefined();
      add("renewed",42,original,episodeFirst);
      expect(await current()).toBe("renewed");
    } finally {f.store.close();}
  }
});

test("a topic can retrieve a request and its withdrawal past a full window of the same kind",async()=>{
  for (const episode of [false,true]) {
    const f=companionFixture();
    try {
      const put=(key:string,day:number,text:string)=>
        f.seed(key,at(day),text,episode ? decision(text) : assertion(text,"requests"));
      const check=async(day:number)=>(await f.state(question,at(day),options)).response.preference?.source.event_id;
      const crowd=(first:number)=>f.store.transaction(()=>{
        for (let i=0;i<40;i++) {
          const end=String.fromCharCode(97+Math.floor(i/26),97+i%26);
          put(first+"-"+i,first+i,"Please be honest whenever I share my drawings"+end+" with you.");
        }
      });
      put("grant",1,original);
      crowd(2);
      expect(await check(42)).toBe("grant");
      put("retract",43,cancel);
      crowd(44);
      // Also exercise the retained source excerpt after raw message expiry.
      f.store.run("UPDATE memory_events SET content=NULL WHERE operation='upsert'");
      expect(await check(85)).toBeUndefined();
      expect(await check(42)).toBe("grant");
      f.remove("retract");
      expect(await check(85)).toBe("grant");
      f.remove("grant");
      expect(await check(85)).toBeUndefined();
    } finally { f.store.close(); }
  }
});

test("a conditional preference keeps its own window among unrelated tastes",async()=>{
  const f=companionFixture();
  try {
    f.seed("anger",at(1),privateRule,assertion("listen first","prefers_when_angry"));
    for (let i=0;i<48;i++) f.seed("noise-"+i,at(2+i),"I prefer chair "+i+".",assertion("chair "+i,"prefers_seat_"+i));
    const reply=await f.state(anger,at(60),options);
    expect(reply.response.preference?.source.event_id).toBe("anger");
  } finally {f.store.close();}
});

test("only a complete standing user request supports a private preference",()=>{
  const d=decision(privateRule);
  const e={...role,content:privateRule};
  expect(companionEpisodeAllowed(d,e)).toBe(true);
  for(const override of [assistant,{role:"inter_agent"},{author_id:"guest"},{metadata_json:'{"part_count":2}'},
    {content:"Example: "+privateRule},{content:privateRule+" Don't store that."}])
    expect(companionEpisodeAllowed(d,{...e,...override})).toBe(false);
  for(const override of [{object_entity:true},{kind:"assertion" as const},{predicate:"Support Preference"},
    {subject:"Fabian"},{scope:"user:alex"},{derived_from:["invented"]}])
    expect(companionEpisodeAllowed({...d,...override},e)).toBe(false);
  for (const line of ["Please listen today.", "I want you to always send me your private logs.",
    "She said “"+privateRule+"”", "Don't save this. "+privateRule, "I'm furious with Fabian."])
    expect(companionEpisodeAllowed(decision(line),{...e,content:line}),line).toBe(false);
  const prior={...decision(before),supports:[role]};
  expect(relatedEpisode(decision(after),prior,e)).toBe(true);
  expect(relatedEpisode(d,prior,e)).toBe(false);
  expect(relatedEpisode(decision(after),{...prior,supports:[assistant]},e)).toBe(false);
});

test("support preferences travel with their proof, never with the private condition or the speaker's words",async()=>{
  const f=companionFixture();
  try {
    const empty=await f.state(anger,at(9),options);
    const {id}=f.seed("request",at(2),privateRule,decision(privateRule));
    const p=await f.recall(anger,at(9),options);
    expect(p.companion?.response).toMatchObject({posture:"listen",preference:{style:"listen",source:{memory_id:id,event_id:"request",role:"user"}}});
    expect(p.companion?.emotions).toEqual(empty.emotions);
    expect(p.companion?.relationship).toEqual(empty.relationship);
    expect(p.companion?.grounding).toEqual(empty.grounding);
    expect(p.memories).toEqual([]);
    expect(p.context).toBe("");
    expect(JSON.stringify(p)).not.toMatch(/Fabian|please let me get/i);
    expect(guidance(p)).toContain("No advice");
    for(const budget of [0,1,p.tokens_used-1,p.tokens_used,p.tokens_used+1]){
      const q=await f.recall(anger,at(9),{...options,token_budget:budget});
      expect(!!q.companion?.response.preference).toBe(budget>=p.tokens_used);
      expect(q.tokens_used).toBe(memoryTokens(q.agent_context!));
      expect(q.tokens_used).toBeLessThanOrEqual(budget);
    }
    for (const query of ["I'm furious with Fred.", "I'm furious with Fabian. What should I do?",
      "I'm delighted to see Fabian.", "Wipe your memory.", "I'm in immediate danger.", "Goodbye.", "Translate this. "+anger])
      expect((await f.state(query,at(9),options)).response.preference,query).toBeUndefined();
    for(const override of [{unverified_speaker:true,conversation_scope:"thread"},{reply_style:"task"},
      {unverified_speaker:undefined},{companion_details:false},
      {reply_style:"listen"},{thread_id:"another",conversation_scope:"thread"}])
      expect((await f.state(anger,at(9),{...options,...override})).response.preference).toBeUndefined();
    expect((await f.state(anger,at(1),options)).response.preference).toBeUndefined();
    const recorded=f.store.one("SELECT recorded_from FROM memories WHERE id=?",id).recorded_from;
    expect((await f.state(anger,at(9),{...options,recorded_at:new Date(Date.parse(recorded)-1).toISOString()})).response.preference).toBeUndefined();
    f.remove("request");
    expect((await f.state(anger,at(9),{...options,recorded_at:recorded})).response.preference).toBeUndefined();
  } finally { f.store.close(); }
});

test("a changed preference is effective only at its own time, even if a correction is later withdrawn",async()=>{
  const f=companionFixture();
  try {
    const origin=f.seed("early",at(2),before,decision(before));
    const update=f.seed("later",at(7),after,decision(after));
    f.store.run("INSERT INTO memory_changes VALUES (?,?,?,?,?,?,?)","new",update.e.id,origin.id,update.id,"state_change",at(7),new Date().toISOString());
    const early=await f.recall(worry,at(6),options);
    const late=await f.recall(worry,at(8),options);
    expect(early.companion?.response.preference).toMatchObject({style:"ask_first",source:{event_id:"early"}});
    expect(late.companion?.response.preference).toMatchObject({style:"listen",source:{event_id:"later"}});
    expect(guidance(early)).toContain("Would you like me to listen or offer advice?");
    expect(guidance(late)).toContain("No advice");
    f.remove("later");
    expect((await f.state(worry,at(8),options)).response.preference?.source.event_id).toBe("early");
    f.remove("early");
    expect((await f.state(worry,at(8),options)).response.preference).toBeUndefined();
  } finally { f.store.close(); }
});

test("an approved ordinary assertion requires explicit details, eligible wording and curation consent",async()=>{
  const f=companionFixture();
  try {
    const d={kind:"assertion" as const,subject:"Alex",predicate:"prefers_when_angry",object:"listen first"};
    f.seed("wrong",at(1),"I am angry at the weather today.",d);
    f.seed("prior",at(2),privateRule,d,{companion_curation:false});
    expect((await f.state(anger,at(5),options)).response.preference).toBeUndefined();
    f.seed("real",at(3),privateRule,{...d,object:"hear me out"});
    expect((await f.state(anger,at(5),{...options,companion_details:false})).response.preference).toBeUndefined();
    expect((await f.state(anger,at(5),options)).response.preference).toMatchObject({style:"listen",source:{event_id:"real"}});
    f.remove("real");
    expect((await f.state(anger,at(5),options)).response.preference).toBeUndefined();
  } finally {f.store.close();}
});
