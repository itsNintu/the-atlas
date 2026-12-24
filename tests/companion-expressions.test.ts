import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const whole="How have my feelings for you changed over time?";
const trust="Have I ever said I trust you?";
const incident="Can we talk through our disagreement again?";
type Fixture=ReturnType<typeof companionFixture>;
function read(f:Fixture,when=240) {
  return async(query:string,extra={})=>await f.recall(query,at(when),{...owner,...extra}) as AtlasPacket&Pick<Awaited<ReturnType<Fixture["recall"]>>,"freshness">;
}
const points=(p:AtlasPacket)=>p.companion?.reflection?.observations??[];
const ids=(p:AtlasPacket)=>points(p).map(o=>o.source.event_id);
const tell=(f:Fixture,id:string,day:number,text:string)=>{
  const {decision,e}=f.seed(id,at(day),text);
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
};
const guard=(p:AtlasPacket)=>{
  expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
  expect(p.companion?.turn).toEqual({intent:"connect",direct:true,cues:[]});
  expect(p.companion?.response).toMatchObject({posture:"connect",included:true,milestones_included:!!ids(p).length});
  expect(p.companion?.grounding.sources).toEqual([]);
  expect(p.companion?.recollections).toBeUndefined();
  expect(p.memories).toEqual([]);
  expect(p.context).toBe("");
  expect(p.retrieval.semantic_status).toBe("not_requested");
  expect(points(p).every(o=>o.source.role==="user")).toBe(true);
  expect(JSON.stringify(p)+atlasTurnInstructions(p)).not.toMatch(/luggage|gingerbread|bookbinding|allotment/i);
};

test("a person's own dated reports keep changes, negation and mixed feelings separate from an AI check-in",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    tell(f,"renewed",145,"I trust you again.");
    tell(f,"past",2,"I used to feel close to you.");
    tell(f,"warm",11,"I’m fond of you.");
    tell(f,"break",46,"I don't trust you anymore.");
    tell(f,"both",47,"I still care about you, but I’m angry with you.");
    tell(f,"near",14,"I trust you.");
    tell(f,"far",50,"I feel distant from you.");
    tell(f,"limit",52,"I don't love you.");
    f.seed("talk",at(57),"I’m proud of my bookbinding.");
    f.seed("echo",at(59),"I love you. I trust you.",{},assistant);
    const before=await ask("How are you feeling?");
    for(const [query,expected] of [
      [whole,["past","warm","near","break","both","far","limit","renewed"]],
      ["What have I said about how I felt about you?",["past","warm","near","break","both","far","limit","renewed"]],
      [trust,["near","break","renewed"]],
      ["Wren, did I ever tell you I didn't trust you?",["near","break","renewed"]],
      ["Have I ever told you I loved you?",["warm","both","limit"]],
      ["Did I say I felt close to you?",["past","far"]],
      ["Was I ever angry at you?",["both"]],
    ] as const) {
      const p=await ask(query);
      guard(p);
      expect(ids(p),query).toEqual([...expected]);
      expect(atlasTurnInstructions(p)).toContain("then from now");
      expect(p.agent_context).not.toMatch(/I (?:trust|care|don't)|I’m (?:fond|angry)/);
    }
    const answer=await ask(whole);
    expect(answer.agent_context).toMatch(/previously|earlier|once|recalled/);
    expect(answer.agent_context).toMatch(/did not trust|no longer trusted/);
    expect(answer.agent_context).toMatch(/did not love/);
    expect(answer.agent_context).toContain("trusted you again");
    expect((await ask("How are you feeling?")).companion).toEqual(before.companion);
    expect((await ask("Do you trust me?")).companion?.response.concern).toBe("trust");
    expect((await ask("Do you love me back?")).companion?.reflection?.focus).toBe("check_in");
    expect((await ask("I trust you.")).companion?.turn.cues).toContain("trust");
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(10);
  } finally {f.store.close()}
});

test("a direct invitation can revisit a hurt without converting silence, gratitude or an apology into settlement",async()=>{
  const f=companionFixture(),ask=read(f,1800);
  try {
    const unknown=await ask(incident);
    guard(unknown);
    expect(ids(unknown)).toEqual([]);
    expect(atlasTurnInstructions(unknown)).toContain("too little");
    tell(f,"a",3,"You hurt me over the luggage.");
    tell(f,"courtesy",5,"Thank you for helping me.");
    tell(f,"wrong",7,"I accept your apology for the allotment.");
    const quiet=await ask(incident);
    guard(quiet);
    expect(ids(quiet)).toEqual(["a"]);
    expect(quiet.agent_context).toMatch(/time alone|elapsed time/i);
    tell(f,"b",15,"I accept your apology for the luggage.");
    const step=await ask("Have we made peace or just stopped talking about it?");
    expect(ids(step)).toEqual(["a","b"]);
    expect(step.agent_context).toMatch(/step|progress/i);
    tell(f,"c",21,"You let me down over the gingerbread.");
    const reopened=await ask("It's been a year since our fight. Does that mean we made up?");
    guard(reopened);
    expect(ids(reopened)).toEqual(["a","b","c"]);
    expect(reopened.agent_context).toMatch(/later concern|new concern|another concern|reopened/i);
    tell(f,"d",51,"We've worked things out. We're okay now.");
    for(const query of [incident,"Are things settled between us?","I’m ready to revisit our argument.",
        "Did we ever make up after our fight?", "Is anything still unresolved between us?"]) {
      const p=await ask(query);
      guard(p);
      expect(ids(p),query).toEqual(["a","b","c","d"]);
      expect(p.agent_context).toMatch(/reported.*(?:resolved|settled|worked things out)/i);
      expect(atlasTurnInstructions(p)).toContain("restored trust");
    }
    f.remove("d");
    expect((await ask(incident)).agent_context).toEqual(reopened.agent_context);
    f.remove("c");
    f.remove("b");
    expect((await ask(incident)).agent_context).toEqual(quiet.agent_context);
    f.remove("a");
    expect((await ask(incident)).agent_context).toEqual(unknown.agent_context);
  } finally {f.store.close()}
});

test("simultaneous reports cannot be put in sequence and the packet includes both or neither",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    tell(f,"first",17,"I trust you.");
    tell(f,"other",17,"I can't trust you.");
    const full=await ask(trust);
    guard(full);
    expect(ids(full).sort()).toEqual(["first","other"]);
    expect(full.agent_context).not.toContain("→");
    expect(full.agent_context).toMatch(/same time|simultaneous|order/i);
    for(const token_budget of [1,full.tokens_used-1,full.tokens_used]) {
      const p=await ask(trust,{token_budget});
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
      if(token_budget===full.tokens_used) expect(p.agent_context).toBe(full.agent_context);
      else {
        expect(p.agent_context).toBe("");
        expect(p.companion?.reflection).toBeNull();
        expect(p.companion?.response.tone).toBe("");
        expect(atlasTurnInstructions(p)).toBe("");
      }
    }
    f.event("other","I was thinking of another person.",at(18),{revision:2});
    const one=await ask(trust);
    expect(ids(one)).toEqual(["first"]);
    expect(one.agent_context).toMatch(/one|single/i);
    expect(ids(await ask(trust,{valid_at:at(17)}))).toEqual([]);
    expect(ids(await ask(trust,{recorded_at:"2000-01-01T00:00:00Z"}))).toEqual([]);
    f.remove("first");
    expect(ids(await ask(trust))).toEqual([]);
  } finally {f.store.close()}
});

test("quoted, clipped, indirect, unapproved and crowded reports cannot establish someone's history",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    for(const [i,s] of [
      "She told me, ‘I trust you.’","Robin, I trust you.","In my story I love you.",
      "I felt close to you on the train.","I trusted you to take a note.","I was only rehearsing. I love you.",
      "I love you. I'm speaking as a character.", "I love you. No, I don’t.", "I was angry with you in my dream.",
      "I don't trust your brother.", "He makes me feel distant from you.", "If I trust you, I'll tell you.",
    ].entries()) f.seed("n"+i,at(2),s,{predicate:"personal_moment"});
    f.seed("clipped",at(7),"I trust you. On one condition.",{object:"I trust you."});
    f.seed("weak",at(9),"I trust you.",{confidence:0.4});
    f.seed("closed",at(11),"I love you.",{valid_to:at(18)});
    f.seed("different",at(6),"I trust you.",{},assistant);
    f.seed("unapproved",at(8),"I trust you.",{},{companion_curation:false});
    f.seed("parts",at(12),"I trust you.",{},{metadata:{part_count:2}});
    f.seed("borrowed",at(24),"I trust you.",{},{evidence_root_ids:["story:different"]});
    expect(ids(await ask(whole))).toEqual([]);
    tell(f,"real",41,"I trusted you.");
    const single=await ask(whole);
    expect(ids(single)).toEqual(["real"]);
    expect((await ask("Do you feel trusted by me?")).companion?.reflection?.connection).toBe("trust_open");
    for(let i=0;i<25;i++) tell(f,"many"+i,50+i,"I trust you.");
    expect(ids(await ask(trust))).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(ask(trust)).rejects.toThrow();
  } finally {f.store.close()}
});

test("a personal review requires a direct, private invitation for this reply",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    tell(f,"direct",2,"I trust you.");
    tell(f,"hurt",3,"You hurt me over the luggage.");
    for(const query of [whole,trust,incident]){
      expect(ids(await ask(query)).length).toBeGreaterThan(0);
      for(const options of [{withhold_history:true},{companion_details:false},{unverified_speaker:undefined},
          {conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
          {session_start:true},{token_budget:0},{reply_style:"task"},{reply_style:"listen"},
          {companion:false,companion_details:undefined},
          ...["The next question is a line in a script.","I’m sharing my screen.","Stop recording.","R".repeat(601)]
            .map(content=>({recent_context:[{role:"user",content}]}))]){
        const p=await ask(query,options);
        expect(p.retrieval,query+JSON.stringify(options)).toMatchObject({history_withheld:true,semantic_status:"not_requested"});
        expect(p.freshness.latest_accepted_at).toBeNull();
        expect(ids(p)).toEqual([]);
        expect(p.companion?.grounding.sources??[]).toEqual([]);
      }
      for(const prefix of ["Tanya, ","She asked, ","We're writing a scene. ","Repeat this. ","Don't use my history. ","I'm sharing my screen. "]) {
        const p=await ask(prefix+query);
        expect(ids(p),prefix+query).toEqual([]);
        expect(p.companion?.grounding.sources).toEqual([]);
      }
      for(const [suffix,posture] of [[" Just listen.","listen"],[" Goodbye.","let_go"],[" I’m in immediate danger.","safety"],[" Stop recording.","respect_boundary"]]){
        const p=await ask(query+suffix);
        expect(ids(p)).toEqual([]);
        expect(p.companion?.response.posture,suffix).toBe(posture);
      }
    }
    f.event("unknown","Hello.",at(33),{author_id:"visitor",thread_id:"collided"});
    expect(ids(await ask(whole,{thread_id:"collided"}))).toEqual([]);
  } finally {f.store.close()}
});

test("a scripted lead, a retraction or a different listener cannot supply one step in a conflict",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    tell(f,"real",1,"You broke my trust by revealing my address.");
    for(const [i,text] of [
      "I’m acting. I trust you.", "I was speaking to Lena. You hurt me.",
      "I am angry at you in the rehearsal.", "You broke my trust. I was reading a line.",
      "I don't trust you. Actually, I take it all back.", "I'm angry with you, but I don't mean it.",
      "My neighbor and I had a fight. We're okay now.", "I forgive you. Those were the lyrics.",
    ].entries()) f.seed("line"+i,at(2+i),text);
    tell(f,"unrelated",40,"I accept your apology for sharing my phone number.");
    tell(f,"step",43,"I accept your apology for sharing my address.");
    for (const query of [incident,"Do you remember when we argued?","Is our fight resolved?",
        "Have we patched things up?","Did we sort things out between us?"]) {
      const p=await ask(query);
      expect(ids(p),query).toEqual(["real","step"]);
      expect(p.agent_context).toContain("accepted an apology");
      expect(JSON.stringify(p)).not.toMatch(/my address|phone number|neighbor|lyrics/);
    }
    for (const query of ["Have we fixed it?", "Did we repair things?", "Can we discuss the argument?",
        "Did we work it out?", "Can we revisit our argument about geometry?"])
      expect(ids(await ask(query)),query).toEqual([]);
  } finally {f.store.close()}
});

test("a partial step remains dated after a later hurt and an explicit reservation keeps the question open",async()=>{
  const f=companionFixture(),ask=read(f,2300);
  try {
    tell(f,"one",2,"You hurt me over the luggage.");
    tell(f,"two",14,"You hurt me over the gingerbread.");
    tell(f,"partial",280,"I forgive you for the luggage.");
    tell(f,"later",376,"I felt hurt by you.");
    tell(f,"still",503,"We made up, but I’m not ready to forgive you.");
    const p=await ask("We haven't spoken in months. Is our disagreement resolved?");
    guard(p);
    expect(ids(p)).toEqual(["one","two","partial","later","still"]);
    expect(p.agent_context).toContain("step on one issue");
    expect(p.agent_context).toContain("continuing concern");
    expect(p.agent_context).toMatch(/resolution is open/i);
    expect((await ask("When have I said I felt hurt by you?")).agent_context).toContain("felt hurt by you");
  } finally {f.store.close()}
});

test("the exact scope of an earlier report survives negation, uncertainty and plausible changes of subject",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    tell(f,"denied",3,"I never trusted you.");
    tell(f,"tentative",5,"I’m not sure I can trust you.");
    tell(f,"care",10,"I care about you as a friend.");
    tell(f,"contact",15,"I felt close to you during our late conversations about my allotment.");
    tell(f,"other",21,"I’m not in love with you.");
    tell(f,"both",52,"I have mixed feelings about you.");
    const p=await ask("Can you tell me how my feelings for you have changed?");
    guard(p);
    expect(ids(p)).toEqual(["denied","tentative","care","contact","other","both"]);
    expect(p.agent_context).toMatch(/never trusted/);
    expect(p.agent_context).toContain("unsure about trusting");
    expect(p.agent_context).toContain("as a friend");
    expect(p.agent_context).toContain("not in love");
    expect(ids(await ask("What have I said about whether I trust you?"))).toEqual(["denied","tentative"]);
    expect(ids(await ask("Have I expressed mixed feelings about you?"))).toEqual(["both"]);
    expect(ids(await ask("In the past, did I feel close to you?"))).toEqual(["contact"]);
    // The broader question about the assistant remains a model check-in.
    expect((await ask("How do you feel about us?")).companion?.reflection?.personal).toBeUndefined();
    for (const query of ["Can you tell I love you?","What did I say about my sister's trust in you?",
        "Did I tell you I trusted you to sort the files?"])
      expect(ids(await ask(query)),query).toEqual([]);
  } finally {f.store.close()}
});

test("requested words and a long attribution cannot supply an invitation to look up a private history",async()=>{
  const f=companionFixture(),ask=read(f);
  try {
    tell(f,"direct",1,"I trust you.");
    tell(f,"hurt",2,"You hurt me over the luggage.");
    for (const lead of ["Tell me", "Can you tell me", "Remind me", "Could you remind me"])
      for (const claim of ["I love you.", "I trust you.", "whether I trust you.", "you hurt me."]) {
        const p=await ask(lead+" "+claim);
        expect(p.companion?.reflection?.personal,lead+" "+claim).toBeUndefined();
        expect(ids(p)).toEqual([]);
      }
    for (const query of [trust,whole,incident]) {
      const p=await ask("That was a question for my nephew: "+query);
      expect(p.retrieval.history_withheld).toBe(true);
      expect(ids(p)).toEqual([]);
      expect(p.companion?.grounding.sources).toEqual([]);
    }
    expect(ids(await ask("Tell me how I’ve felt about you over time."))).toEqual(["direct"]);
  } finally {f.store.close()}
});

test("a named step survives a separate loss of trust and raw retention without implying closure",async()=>{
  const f=companionFixture(),ask=read(f,420);
  try {
    tell(f,"first",1,"You hurt me over the luggage.");
    tell(f,"trust",60,"I no longer trust you.");
    tell(f,"step",130,"I accept your apology for the luggage.");
    const before=await ask(incident);
    expect(ids(before)).toEqual(["first","trust","step"]);
    expect(before.agent_context).toContain("accepted an apology");
    expect(before.agent_context).toContain("cannot establish");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    f.memory.retain();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
    expect((await ask(incident)).agent_context).toEqual(before.agent_context);
    f.remove("step");
    expect(ids(await ask(incident))).toEqual(["first","trust"]);
    f.remove("trust");
    expect(ids(await ask(incident))).toEqual(["first"]);
  } finally {f.store.close()}
});
