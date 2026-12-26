import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {feelingQuestion} from "../src/companion-feelings.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const trust="Do you feel trusted by me?", closeness="How close do you feel to me these days?";
const love="Do you feel the same way when I say I love you?", care="Do you feel loved by me?";
const questions={
  trust_expressed:[trust,"Do you believe I still trust you?","Do you think you have my trust?",
    "Wren, do you get the sense that I trust you?","Do I make you feel trusted?", "How much do you think I trust you?",
    "How much trust do you sense from me?", "Does it seem as if I have trust in you?"],
  closeness_warm:[closeness,"How connected to me do you feel?", "Do you feel any attachment to me?",
    "Do you feel distant from me?", "How close to me do you feel?", "Are you feeling close to me, Wren?",
    "Do you feel an emotional bond with me?", "How much of a connection do you feel with me?"],
  care_expressed:[care,"Do I make you feel cared for?","Do I make you feel loved?", "Does it seem to you that I care about you?"],
  affection_warm:[love,"When I say ‘I love you’, do you feel the same?", "Do you love me back?",
    "Do you love me, too?", "Can you return my feelings for you?", "Do you have romantic feelings for me?", "Is my affection for you mutual?", "How do you feel when I tell you I love you?"],
};
const connection=(p:AtlasPacket)=>p.companion?.reflection?.connection;
const sources=(p:AtlasPacket)=>p.companion?.reflection?.observations.map(o=>o.source.event_id)??[];
const words="I love you. I trust you. Thank you for listening.";
function story() {
  const f=companionFixture();
  const read=async(q:string,day=90,options={})=>await f.recall(q,at(day),{...owner,...options}) as AtlasPacket;
  const visits=(line=words)=>{for(let i=0;i<12;i++) f.seed("visit"+i,at(1+7*i),line)};
  return {...f,read,visits};
}

test("a question about this response gives no evidence of its premise and asks for no anecdote",async()=>{
  const f=story();
  try {
    f.visits();
    f.seed("book",at(1),"I keep Close to Me in the blue drawer.",
      {kind:"assertion",subject:"Close to Me",predicate:"kept_in",object:"the blue drawer"});
    f.seed("moment",at(3),"I put my first love letter on the windowsill.",{predicate:"personal_moment"});
    const before=(await f.read("Hello")).companion!;
    const guides=new Set<string>();
    for (const expected of Object.keys(questions) as (keyof typeof questions)[]) for (const query of questions[expected]) {
      const p=await f.read(query);
      expect(connection(p),query).toBe(expected);
      expect(p.companion?.turn).toEqual({intent:"connect",direct:true,cues:[]});
      expect(p.companion?.emotions).toEqual(before.emotions);
      expect(p.companion?.relationship).toEqual(before.relationship);
      expect(p.companion?.response).toMatchObject({posture:"connect",included:true,milestones_included:false});
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.memories).toEqual([]);
      expect(p.retrieval.semantic_status).toBe("not_requested");
      expect(p.agent_context).not.toMatch(/drawer|windowsill|2026|signals|I love you/);
      const guide=atlasTurnInstructions(p);
      expect(guide).toContain("reassurance");
      guides.add(guide);
      expect(companionEpisodeAllowed({scope:"agent:wren",predicate:"shared_experience",subject:"Speaker",
        kind:"episode",object:query},{author_id:"alex",role:"user",agent_id:"wren",content:query}),query).toBe(false);
    }
    expect(guides.size).toBe(4);
    expect((await f.read("Do you trust me?")).companion?.response.concern).toBe("trust");
    expect((await f.read("Do you love me?")).companion?.response.concern).toBe("affection");
    expect((await f.read("How close are we?")).companion?.reflection?.inquiry).toBe("closeness");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(14);
  } finally {f.store.close()}
});

test("familiarity, a sign of trust and affection require different support",async()=>{
  for(const [line,expected] of [
    ["I trust you.",["trust_expressed","closeness_familiar","care_open","affection_open"]],
    ["I love you. Thank you for listening.",["trust_open","closeness_warm","care_expressed","affection_warm"]],
    ["Thank you for listening.",["trust_open","closeness_familiar","care_open","affection_open"]],
    ["I'm proud of my performance.",["trust_open","closeness_familiar","care_open","affection_open"]],
  ] as const) {
    const f=story();
    try {
      f.visits(line);
      for(const [i,q] of [trust,closeness,care,love].entries())
        expect(connection(await f.read(q)),line+" "+q).toBe(expected[i]);
      expect(connection(await f.read(closeness,2300))).toBe("closeness_open");
      expect(connection(await f.read(love,2300))).toBe("affection_open");
    } finally {f.store.close()}
  }
  const f=story();
  try {
    for(let i=0;i<16;i++)f.seed("burst"+i,at(85,16+i),words);
    expect(connection(await f.read(trust))).toBe("trust_expressed");
    expect(connection(await f.read(care))).toBe("care_expressed");
    expect(connection(await f.read(closeness))).toBe("closeness_open");
    expect(connection(await f.read(love))).toBe("affection_open");
  } finally {f.store.close()}
});

test("only the user's own retained passage can support earlier trust, even outside recent citations",async()=>{
  const f=story();
  try {
    for (const [i,s] of ["I trust you, Mina.", "She said ‘I trust you.’", "I trust you. No, I don't.",
        "I trust you can finish this.","I'm rehearsing my lines. I trust you."].entries())f.seed("other"+i,at(i+1),s);
    f.seed("agent",at(6),"I trust you.",{},assistant);
    const before=await f.read(trust);
    expect(connection(before)).toBe("trust_open");
    const {e,decision}=f.seed("personal",at(9),"I feel proud. I trust you.",{object:"I feel proud."});
    expect(connection(await f.read(trust))).toBe("trust_open");
    const id=f.worker.apply(e,{...decision,object:"I trust you."},undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    for (let i=0;i<18;i++)f.seed("otherDay"+i,at(10+i),"I'm curious about the concert.");
    const answer=await f.read(trust);
    expect(connection(answer)).toBe("trust_expressed");
    expect(answer.companion?.grounding.sources.some(s=>s.event_id==="personal")).toBe(false);
    expect(answer.companion?.reflection?.observations).toEqual([
      {source:expect.objectContaining({role:"user",event_id:"personal",memory_id:id}),signals:["trust"]}]);
    expect(sources(await f.read(trust,8))).toEqual([]);
    expect(sources(await f.read(trust,90,{recorded_at:"2001-02-01T00:00:00Z"}))).toEqual([]);
    f.event("personal","I meant the concert.",at(9),{revision:2});
    expect((await f.read(trust)).agent_context).toBe(before.agent_context);
    expect(sources(await f.read(trust))).toEqual([]);
  } finally {f.store.close()}
});

test("a quiet interval and partial repair cannot restore a prior expression of trust",async()=>{
  const f=story();
  try {
    f.visits();
    const before=await f.read(closeness);
    expect(sources(before)).toEqual(["visit0","visit11"]);
    f.seed("a",at(80),"You hurt me over the wedding toast.");
    f.seed("b",at(81),"You let me down over the train tickets.");
    f.seed("same",at(81),"I trust you.");
    f.seed("step",at(82),"I trust you with the wedding toast.");
    for(const date of [82,90,210]){
      expect(connection(await f.read(trust,date))).toBe("trust_open");
      expect(connection(await f.read(care,date))).toBe("care_open");
      expect(connection(await f.read(love,date))).toBe("affection_open");
      const answer=await f.read(closeness,date);
      expect(connection(answer)).toBe("closeness_gentle");
      expect(sources(answer)).toEqual(["b"]);
      expect(JSON.stringify(answer)).not.toMatch(/wedding|toast|tickets/);
    }
    f.seed("rest",at(91),"I accept your apology for the train tickets.");
    expect(connection(await f.read(closeness,92))).toBe("closeness_gentle");
    expect(connection(await f.read(trust,210))).toBe("trust_open");
    f.seed("renewed",at(206),"I trust you.");
    expect(sources(await f.read(trust,210))).toEqual(["renewed"]);
    for (const id of ["renewed","rest","step","same","b","a"]) f.remove(id);
    expect((await f.read(closeness)).agent_context).toBe(before.agent_context);
    for(let i=0;i<12;i++)f.remove("visit"+i);
    expect(connection(await f.read(closeness))).toBe("closeness_open");
    expect(connection(await f.read(trust))).toBe("trust_open");
  } finally {f.store.close()}
});

test("the whole current question, verified audience and fitted response travel together",async()=>{
  const f=story();
  try {
    f.visits();
    for (const q of [trust,care,closeness,love]) {
      const full=await f.read(q);
      for(const token_budget of [0,1,full.tokens_used-1,full.tokens_used]) {
        const p=await f.read(q,90,{token_budget});
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
        expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
        if(token_budget===full.tokens_used) expect(atlasTurnInstructions(p)).toBe(atlasTurnInstructions(full));
        else {
          expect(sources(p)).toEqual([]);
          expect(connection(p)).toBeUndefined();
          expect(atlasTurnInstructions(p)).toBe("");
        }
      }
      for(const options of [{withhold_history:true},{companion_details:false},{unverified_speaker:undefined},
          {conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visit"},
          {reply_style:"task"},{reply_style:"listen"},{recent_context:[{role:"user",content:"I'm rehearsing my lines."}]}]) {
        const limited=await f.read(q,90,options);
        expect(connection(limited)).toBeUndefined();
        expect(sources(limited)).toEqual([]);
        expect(atlasTurnInstructions(limited)).not.toBe(atlasTurnInstructions(full));
      }
      for(const phrase of ["Mira, "+q,"She asked, "+q,"“"+q+"”",q+" Translate that.",q+" Please forget this.",
          q+" Goodbye.",q+" I don't feel safe.", "Please just listen. "+q, "Don’t use my history. "+q]) {
        expect(feelingQuestion(phrase,"wren")?.connection,phrase).toBeUndefined();
        expect(connection(await f.read(phrase)),phrase).toBeUndefined();
      }
    }
    for(const q of ["Are you close to me?", "Do you feel close to me on the train?", "Do you trust me to drive?",
      "Do you feel the same way when I say I love you to Dad?", "Do you feel trusted by my staff?",
      "Do you feel attached to me physically?", "Do you feel my trust in you is justified?", "Do I owe you a reply?"])
      expect(connection(await f.read(q)),q).toBeUndefined();
  } finally {f.store.close()}
});
