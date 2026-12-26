import { expect, test } from "bun:test";
import { atlasCompanion, atlasTurnInstructions, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { responseTurn } from "../src/companion-cues.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { currentSupportConditions, parseSupport, supportMatch, supportScope } from "../src/companion-support.ts";
import { hash } from "../src/store.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

// Authored support episodes. The worker deliberately omits the withdrawal.
const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const examples=[
  {
    source:"When I feel left out, please hear me out without offering advice.",
    style:"listen", occasion:"I feel left out", instruction:/No advice/,
    yes:["I feel left out.", "Wren, I'm feeling a little left out today.",
      "I feel left out. The rest of my class went skating together."],
    no:["I got left out.", "I was left out.", "I'm lonely.", "I'm being left out of the report.",
      "I feel left out of this translation.", "I feel left out. Actually, I don't.",
      "I'm glad I feel left out.", "My teammate feels left out.", "I get left out a lot."],
  },{
    source:"Please encourage me whenever I feel like giving up on learning Spanish.",
    style:"encourage", occasion:"I feel like giving up on learning Spanish", instruction:/encouragement/,
    yes:["I feel like giving up on learning Spanish.", "I really feel like giving up on learning Spanish now.",
      "I'm feeling like giving up on learning Spanish. I still can't read a menu without help."],
    no:["I'm learning Spanish.", "I'm discouraged.", "I gave up on learning Spanish.",
      "I used to feel like giving up on learning Spanish.", "I feel like giving up on teaching Spanish.",
      "I feel like giving up on learning Spanish history.", "I feel like giving up on learning Portuguese.",
      "I feel like giving up on learning Spanish. I changed my mind.", "My cousin feels like giving up on learning Spanish.",
      "I'm learning Spanish but someone else in my class feels like giving up."],
  },{
    source:"Whenever I come here upset about a fight with my sister, ask me before giving advice.",
    style:"ask_first", occasion:"I am upset about a fight with my sister", instruction:/Hold advice/,
    yes:["I'm upset about a fight with my sister.", "I feel upset about a fight with my sister over the washing up.",
      "I'm upset. My sister and I had a fight about the phone bill."],
    no:["I had a fight with my sister.", "My sister is upset about a fight with me.",
      "I'm upset about a fight with my sister's neighbor.", "I'm upset about a fight with my sister in law.",
      "I'm upset about a fight with my older sister.", "I'm upset about a fight with my brother.",
      "I'm upset about a disagreement with my sister.", "I was upset about a fight with my sister."],
  },{
    source:"Please skip jokes whenever I talk about my fear of heights.",
    style:"no_jokes", occasion:"I mention my fear of heights", instruction:/jokes and teasing/,
    yes:["My fear of heights is on my mind.", "My fear of heights is getting worse.",
      "I’m worried about my fear of heights.", "My fear of heights is on my mind again with the hike approaching."],
    no:["My brother has a fear of heights.", "My fear of heights is gone.", "My fear of heights was on my mind last year.",
      "My sister's fear of heights is on my mind.", "My fear of spiders is on my mind.",
      "A fear of heights is on my mind.", "My fear of heights is on my mind. Make me laugh."],
  },{
    source:"Avoid terms of endearment whenever we talk about my apartment search.",
    style:"no_pet_names", occasion:"I mention my apartment search", instruction:/without pet names/,
    yes:["My apartment search is going well.", "I keep thinking about my apartment search.", "My apartment search is going slowly. I've visited four places so far."],
    no:["My friend's apartment search is going slowly.", "My search for an apartment is over.",
      "My apartment search was going badly.", "My apartment search is going well. Call me honey.",
      "My apartment search website is going well.", "I'm helping my aunt with her apartment search."],
  },{
    source:"If I'm frustrated with a supplier, please listen first.",
    style:"listen", occasion:"I am frustrated with a supplier", instruction:/No advice/,
    yes:["I'm frustrated with a supplier.", "I'm frustrated with my supplier who keeps sending the wrong parts."],
    no:["Our supplier is frustrated with me.", "I'm frustrated with a supplier database.",
      "I'm frustrated with my supplier's employee.", "I was frustrated with a supplier."],
  },{
    source:"When I'm nervous about a recital, give me a pep talk.",
    style:"encourage", occasion:"I feel nervous about a recital", instruction:/encouragement/,
    yes:["I'm nervous about my recital tomorrow.", "I'm nervous about my recital for the local music society tomorrow."],
    no:["My student is nervous about her recital.", "I'm nervous about my recital recording.",
      "I'm nervous about my friend's recital.", "I was nervous about my recital."],
  },{
    source:"When I'm tired after school, please keep your answers brief.",
    style:"brief", occasion:"I feel tired after school", instruction:/one or two short sentences/,
    yes:["I'm tired after school.", "I feel tired after school. How do I warm up soup?"],
    no:["I feel tired after swimming. How does the school boiler work?", "I was tired after school.",
      "I'm tired at school.", "I'm tired before school.", "I'm tired after school practice.",
      "I'm tired after school. Please give me a detailed answer.", "My niece is tired after school."],
  },
] as const;

for(const {source,style,occasion,instruction,yes,no} of examples) {
  test("a personal circumstance needs the current owner and subject — "+occasion,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const rule=parseSupport(source,"wren")!;
      expect(rule?.style,source).toBe(style);
      const cancellation="I withdraw my request for when "+occasion+".";
      const stop=parseSupport(cancellation,"wren")!;
      expect(stop?.withdrawn,cancellation).toBeTrue();
      expect(supportScope(stop)).toBe(supportScope(rule));
      const {decision,e}=f.seed("support",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBeTrue();
      const read=(q:string,opt={})=>f.recall(q,at(8),{...owner,...opt});
      for (const q of [...yes,"Wren, "+yes[0]]) {
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"support",role:"user"}});
        expect(atlasTurnInstructions(p as AtlasPacket)).toMatch(instruction);
        expect(p.agent_context).not.toContain(source);
      }
      for(const q of [...no,"Rae, "+yes[0],"My friend said, “"+yes[0]+"”","Suppose "+yes[0],
        yes[0]+" Just listen.",yes[0]+(style==="brief"?" I want a detailed explanation.":" I want advice."),yes[0]+" Don't remember this.",
        yes[0]+" Actually, that's not true.",yes[0]+" I'm in immediate danger."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for(const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
          {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{token_budget:2}])
        expect((await read(yes[0],extra)).companion?.response.preference).toBeUndefined();
      f.event("stop",cancellation,at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      for (const q of yes) expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      f.remove("stop");
      expect((await read(yes[0])).companion?.response.preference?.style).toBe(style);
      f.remove("support");
      expect((await read(yes[0])).companion?.response.preference).toBeUndefined();
    } finally { f.store.close() }
  });
}

test("changes of speaker, qualifications and personal goals cannot create a standing request",()=>{
  for(const {source} of examples) for(const s of ["My tutor says "+source,"“"+source+"”",source+" Not this week.",
    "Today only, "+source,source+" Except at the library.",source+" Never save this."])
    expect(parseSupport(s,"wren"),s).toBeUndefined();
  for(const s of [
    "When we feel left out, please just listen.", "Whenever I'm left out, just listen.",
    "Whenever I feel left out of the class photograph, please listen.", "Before I feel left out, listen to me.",
    "When I feel like giving up, please encourage me.", "When I give up on learning Spanish, please offer me a pep talk.",
    "If she feels like giving up on learning to ski, please encourage me.",
    "When I feel like giving up on learning French and Spanish, encourage me.",
    "When I feel like giving up on learning Spanish at school, please listen.",
    "Before I feel like giving up on learning Spanish, encourage me.",
    "Whenever we come here upset about our jobs, just listen.",
  ]) expect(parseSupport(s,"wren"),s).toBeUndefined();
});

const broadCases=[
  ["I'm nervous","I'm anxious about a concert","I feel nervous about my concert for the community center tomorrow.",
    "I'm nervous about a concert poster."],
  ["I'm angry","I'm frustrated with my manager","I'm frustrated with my manager who keeps rescheduling the meeting.",
    "I'm angry with my manager's sister."],
  ["I'm upset","I'm upset about an argument with my mother","I'm upset about an argument with my mother over the new fence.",
    "I'm upset about an argument with my mother's neighbor."],
  ["I'm tired","I'm tired after work","I'm tired after work.","I’m tired at work."],
];

const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"an earlier request",scope:"business:alex"};
for (const mode of ["omitted","shared","episode"] as const) for (const [broad,occasion,affected,other] of broadCases) {
  test("a retained withdrawal limits a broader request ("+mode+") — "+occasion,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const wide="When "+broad+", keep your replies brief.";
      const narrow="When "+occasion+", keep your replies brief.";
      const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
      f.seed("wide",at(1),wide,episode);
      f.seed("narrow",at(2),narrow,episode);
      expect(await read(affected)).toBe("narrow");
      expect(await read(other)).toBe("wide");
      f.remove("narrow");
      expect(await read(affected)).toBe("wide");
      const stop="I withdraw my request for when "+occasion+".";
      if(mode==="omitted") {
        f.event("stop",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("stop",at(3),stop,mode==="shared"?shared:episode);
      expect(await read(affected)).toBeUndefined();
      expect(await read(other)).toBe("wide");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      f.seed("repeat",at(4),wide,episode);
      expect(await read(affected)).toBeUndefined();
      expect(await read(other)).toBe("repeat");
      f.seed("renew",at(5),narrow,episode);
      expect(await read(affected)).toBe("renew");
      f.remove("renew");
      expect(await read(affected)).toBeUndefined();
      f.remove("stop");
      expect(await read(affected)).toBe("repeat");
    } finally { f.store.close() }
  });
}

for (const isPrivate of [true,false]) for (const action of [undefined,"brief"]) {
  test("a legacy fatigue marker survives a change of wording and raw expiry — "+(isPrivate?"private":"shared")+" "+(action??"whole"),async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const source="When I am tired after work, keep it short.";
      f.seed("target",at(1),source,episode);
      f.seed("other",at(2),"When I'm tired after school, keep it short.",episode);
      const read=async(place:string)=>(await f.state("I'm tired after "+place+".",at(8),owner)).response.preference?.source.event_id;
      expect(await read("work")).toBe("target");
      const stop="I take back my request for "+(action?"brief answers ":"")+"when I'm tired after work.";
      expect(parseSupport(stop)?.withdrawn).toBeTrue();
      if (isPrivate) {
        f.event("stop",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("stop",at(3),stop,shared);
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='stop'");
      // The earlier index had no record of "after" or "before".
      const parts=[...(isPrivate?["private"]:[]),id,JSON.stringify(["tired","work"]),...(action?[action]:[])];
      f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",hash(JSON.stringify(parts)),id);
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read("work")).toBeUndefined();
      expect(await read("school")).toBe("other");
      f.seed("restart",at(4),source,episode);
      expect(await read("work")).toBe("restart");
      f.remove("restart");
      expect(await read("work")).toBeUndefined();
      f.remove("stop");
      expect(await read("work")).toBe("target");
    } finally { f.store.close() }
  });
}

test("a protected host gets only the applicable style, without private topic wording",async()=>{
  const f=companionFixture();
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const app=new App(f.store);
    app.memory=f.memory;
    const open=(unverified_speaker=false)=>atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      unverified_speaker,companion:true,companion_details:true,embedding_wait_ms:0,fetch:req=>app.fetch(req)});
    const client=open(),guest=open(true);
    await client.verifyAgent("wren",f.actor.workspace_id);
    for (const [i,{source}] of examples.entries()) f.seed("request"+i,at(i+1),source,episode);
    for (const [i,{source,yes,style,instruction}] of examples.entries()) {
      const turn={thread_id:"new-thread",query:yes.at(-1)!,token_budget:220};
      const packet=await client.beforeTurn(turn);
      expect(packet.companion?.response.preference,source).toMatchObject({style,source:{role:"user",event_id:"request"+i}});
      expect(atlasTurnInstructions(packet)).toMatch(instruction);
      expect(packet.agent_context+atlasTurnInstructions(packet)).not.toContain(source);
      for (const held of [await client.beforeTurn({...turn,withhold_history:true}),
        await guest.beforeTurn(turn),await client.beforeTurn({...turn,reply_style:"task"})])
        expect(held.companion?.response.preference).toBeUndefined();
    }
  } finally {
    if(previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("a second person, a borrowed line or a later correction cannot supply the owner's subject",()=>{
  const examples=[
    ["When I'm anxious about a concert, be gentle.", [
      "I'm nervous. My brother has a concert today.", "I was nervous about the concert. I'm anxious today too.",
      "I'm nervous next to the concert hall.", "My aunt thinks I'm nervous about the concert."]],
    ["When I talk about my fear of heights, skip jokes.",[
      "My brother has a fear of heights. I'm sad.", "My sister has a fear of heights. I feel for her.",
      "I'm stressed. My colleague has a fear of heights.", "My fear of heights is on my mind?"]],
    ["When we discuss my home search, avoid pet names.",[
      "My sister started a home search. I’m worried.", "I feel bad. My brother is on a home search."]],
    ["When I feel left out, please listen.", [
      "I feel left out. My friend wanted me to write this.", "I feel left out. I invented this.",
      "I feel left out. I wanted to see my records.", "I feel left out. I changed my mind."]],
    ["When I feel like giving up on learning guitar, encourage me.", [
      "I feel like giving up on learning guitar. I've decided to stop.",
      "I feel like giving up on learning guitar. I exaggerated this."]],
    ["When I feel tired after work, please be brief.",[
      "I get tired after work.", "Wren, I get tired after work.", "I feel tired after work?", "I feel tired after work. I’m fine now.",
      "I feel tired after work. Give me the long answer.", "I feel tired after work. I'm not tired now."]],
  ] as const;
  for(const [source,queries] of examples) {
    const rule=parseSupport(source,"wren")!;
    expect(rule,source).toBeDefined();
    for(const q of queries) expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
  }
});

test("a present disclosure needs no fact search, and a question needs the original matching request",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=(query:string)=>f.recall(query,at(8),owner);
    for(const i of [0,1,3,4]) {
      const {yes,occasion,style}=examples[i];
      const source=i===0 ? "When I feel left out, please just listen." : examples[i].source;
      f.seed("request"+i,at(1),source,episode);
      f.seed("other"+i,at(2),yes[0],{kind:"assertion",subject:"Alex",predicate:"said",object:yes[0],scope:"user:alex"});
      for(const line of [yes[0],yes.at(-1)!]) {
        const packet=await read(line);
        expect(packet.companion?.response.preference?.style).toBe(style);
        expect(packet.memories).toEqual([]);
        expect(packet.retrieval.semantic_status).toBe("not_requested");
      }
      if (i>1) continue;
      const question="What did I ask you to do when "+occasion+"?";
      const report=await read(question);
      expect(report.companion?.response.preference).toBeUndefined();
      expect(report.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"request"+i}}]);
      const different=i===0 ? "I'm lonely" : "I feel like giving up on learning Portuguese";
      expect((await read(question.replace(occasion,different))).companion?.recollections).toBeUndefined();
      f.event("stop"+i,"I withdraw my request for when "+occasion+".",at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      expect((await read(question)).companion?.recollections).toBeUndefined();
    }
  } finally {f.store.close()}
});
