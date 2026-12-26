import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {readExperience} from "../src/companion-cues.ts";
import {feelingQuestion} from "../src/companion-feelings.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:180};
const time=(minutes=0)=>new Date(Date.parse(at(70))+minutes*60_000).toISOString();
const check="How are you feeling right now?";
const both="Are you happy and angry at the same time?";
const bond="Do you feel both affection and anger?";
const joy="I’m happy. The old cinema opened again.";
const unfair="I was treated unfairly.";
const welcome="I love you. I trust you. Thanks for listening to me.";

function story() {
  const f=companionFixture();
  const add=(id:string,when:string,text:string,options={})=>{
    const {decision,e}=f.seed(id,when,text,{},options);
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  const read=async(q:string,minutes=0,options={})=>await f.recall(q,time(minutes),{...owner,...options}) as AtlasPacket;
  return {...f,add,read};
}

test("firsthand unfair treatment tempers a bright moment without assigning personal blame",async()=>{
  for (const issue of [unfair,"I hate bullying. I was treated unfairly by the orchestra."]) for (const earlier of [-1,0,1]) {
    const f=story();
    try {
      f.add("news",time(earlier===1?-360:0),joy);
      const bright=await f.read(check);
      f.add("difficulty",time(earlier===-1?-360:0),issue);
      const reply=await f.read(check),s=reply.companion!;
      expect(s.mood.overlap).toBeGreaterThan(.18);
      expect(Math.sign(s.mood.shift)).toBe(-earlier || 0);
      expect(reply.agent_context).toContain("warmth and concern");
      if (earlier) expect(reply.agent_context).toContain(earlier===1?"toward concern":"toward warmth");
      else expect(reply.agent_context).not.toContain("shift");
      expect(reply.agent_context).not.toMatch(/bullying|unfair|cinema|anger|blame/);
      expect(s.relationship.tension).toBe(0);
      expect((await f.read("Hello")).companion?.response.greeting==="quiet").toBe(earlier!==-1);
      expect((await f.read("I won the final!")).companion?.response.celebration==="gentle").toBe(earlier!==-1);
      expect((await f.read("Are you angry with me?")).agent_context).toContain("no personal grudge");
      const later=await f.read(check,720);
      expect(Math.abs(later.companion!.mood.shift-s.mood.shift/256)).toBeLessThan(.001);
      expect(later.agent_context).not.toContain("shift");
      expect((await f.read(check,4320)).agent_context).not.toContain("warmth and concern");
      f.remove("difficulty");
      expect((await f.read(check)).agent_context).toEqual(bright.agent_context);
    } finally {f.store.close()}
  }
});

test("a stand against harm can support anger without inventing adversity for the speaker",async()=>{
  const f=story();
  try {
    f.add("news",time(),joy);
    const bright=await f.read(check);
    const words="I hate bullying.";
    for (const [i,text] of [words,"She said ‘I was treated unfairly.’ "+words,
        "I was treated unfairly? "+words,"That was unfair.",unfair].entries()) {
      const id="stance"+i;
      const {e,decision}=f.seed(id,time(),text,{object:text.includes(words)?words:text},text===unfair?assistant:{});
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      expect(readExperience(text,e.role,"wren").treatedUnfairly).toBeUndefined();
      const mood=await f.read(check);
      expect(mood.companion?.mood,text).toEqual(bright.companion!.mood);
      expect((await f.read("Hello")).companion?.response.greeting).not.toBe("quiet");
      expect((await f.read(both)).companion?.reflection?.feelings).toEqual([
        {name:"joy",level:"pronounced"},{name:"anger",level:text===unfair?"present":"pronounced"}]);
      f.remove(id);
    }
    // A retained passage must itself support the personal report.
    const {e,decision}=f.seed("joined",time(),words+" "+unfair,{object:words});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect((await f.read(check)).companion?.mood).toEqual(bright.companion!.mood);
    f.worker.apply(e,{...decision,object:unfair},undefined,"disabled",f.memory.authorize(f.actor,"wren"));
    expect((await f.read(check)).agent_context).toContain("warmth and concern");
    f.remove("joined");
    expect((await f.read(check)).companion?.mood).toEqual(bright.companion!.mood);
  } finally {f.store.close()}
});

test("an unfairness judgment alongside stated anger does not double the weight of one moment",async()=>{
  const f=story();
  try {
    f.add("news",time(-360),joy);
    f.add("angry",time(),"I’m furious.");
    const angry=(await f.read(check)).companion!;
    f.add("unfair",time(),unfair);
    const combined=(await f.read(check)).companion!;
    expect(combined.mood).toEqual(angry.mood);
    expect(combined.emotions.anger).toBeGreaterThan(angry.emotions.anger);
    f.remove("unfair");
    f.remove("angry");
    f.add("joint",time(),"I’m furious. I was treated unfairly.");
    expect((await f.read(check)).companion?.mood).toEqual(angry.mood);
    f.remove("joint");
    const neutral=await f.read(check);
    for (const [i,text] of ["I hate my neighbor.","I hate traffic."].entries()) {
      f.add("dislike"+i,time(),text);
      const p=await f.read(check);
      expect(p.companion?.mood).toEqual(neutral.companion!.mood);
      expect(p.companion?.emotions).toMatchObject({anger:0,hate:0});
    }
  } finally {f.store.close()}
});

test("a paired check-in reads both reactions independently and keeps the reports private",async()=>{
  const f=story();
  try {
    const blank=await f.read(both);
    f.add("news",time(),joy);
    const happy=await f.read(both);
    f.add("unfair",time(),unfair);
    const active=await f.read(both),state=active.companion!;
    expect(state.reflection).toMatchObject({focus:"check_in",observations:[],feelings:[
      {name:"joy",level:"pronounced"},{name:"anger",level:"pronounced"},
    ]});
    expect(state.emotions).toEqual((await f.read(check)).companion!.emotions);
    expect(state.turn.cues).toEqual([]);
    expect(active.agent_context).not.toMatch(/cinema|unfair|2026|0\.\d/);
    expect(active.memories).toEqual([]);
    expect(active.retrieval.semantic_status).toBe("not_requested");
    expect(atlasTurnInstructions(active)).toContain("present simulation");
    for (const token_budget of [0,1,active.tokens_used-1,active.tokens_used]){
      const p=await f.read(both,0,{token_budget});
      expect(p.agent_context).toBe(token_budget<active.tokens_used?"":active.agent_context);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
      expect(!!atlasTurnInstructions(p)).toBe(token_budget>=active.tokens_used);
    }
    for (const [q,name] of [["Wren, do you feel both relief and anger?","relief"],
        ["Are you angry and proud?","admiration"],["Are you afraid or angry?","fear"]]) {
      const p=await f.read(q);
      expect(p.companion?.reflection?.feelings).toEqual(expect.arrayContaining([
        {name,level:"quiet"},{name:"anger",level:"pronounced"}]));
    }
    expect((await f.read("Can you feel both anger and joy?")).companion?.reflection?.feelings).toBeUndefined();
    expect((await f.read("Are you angry?")).companion?.response.concern).toBe("anger");
    expect((await f.read(both,-1)).agent_context).toEqual(blank.agent_context);
    expect((await f.read(both,14400)).agent_context).toEqual(blank.agent_context);
    f.remove("unfair");
    expect((await f.read(both)).agent_context).toEqual(happy.agent_context);
    f.remove("news");
    expect((await f.read(both)).agent_context).toEqual(blank.agent_context);
  } finally {f.store.close()}
});

test("repeated care can coexist with anger without making either a personal claim",async()=>{
  for(const mode of ["regular","compressed","assistant"]){
    const f=story();
    try {
      for(let i=0;i<8;i++) f.add("visit"+i,mode==="compressed"?time(i-10):at(1+i*7),welcome,mode==="assistant"?assistant:{});
      f.add("unfair",time(),unfair);
      const reply=await f.read(bond);
      expect(reply.companion?.reflection?.feelings).toEqual([
        {name:"love",level:mode==="regular"?"present":"quiet"},{name:"anger",level:"pronounced"}]);
      expect(reply.agent_context).toContain("anger");
      expect(reply.agent_context).not.toMatch(/unfair|cinema|2026|I love you|love stands out/);
      expect(reply.companion?.response.familiar_contact).toBeUndefined();
      if (mode!=="regular") continue;
      const later=await f.read("Do you feel anger and love?",1440);
      expect(later.companion?.reflection?.feelings).toEqual([
        {name:"anger",level:"quiet"},{name:"love",level:"present"}]);
      f.add("breach",time(1),"You broke my trust.");
      f.add("joy",time(5),joy);
      const after=await f.read(bond,10);
      expect(after.companion?.relationship.repair).toBe("unresolved");
      expect((await f.read("Hello",10)).companion?.response.greeting).toBe("quiet");
      expect((await f.read("I won the final!",10)).companion?.response.celebration).toBe("gentle");
      expect((await f.read("Are you angry with me?",10)).agent_context).toContain("no personal grudge");
      f.remove("breach");
      f.remove("joy");
      for (let i=0;i<8;i++) f.remove("visit"+i);
      expect((await f.read(bond)).companion?.reflection?.feelings).toEqual([
        {name:"love",level:"quiet"},{name:"anger",level:"pronounced"}]);
    } finally {f.store.close()}
  }
});

test("a question about two feelings cannot authorize recall or override the speaker's immediate needs",async()=>{
  const f=story();
  try {
    const blank=await f.read(both);
    f.add("news",time(),joy);
    f.add("unfair",time(),unfair);
    for(const flags of [{withhold_history:true},{conversation_scope:"thread",thread_id:"other",unverified_speaker:true},
        {recent_context:[{role:"user",content:"Let's rehearse a scene."}]}]) {
      const p=await f.read(both,0,flags);
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.agent_context===blank.agent_context || !p.agent_context).toBe(true);
    }
    for(const reply_style of ["task","listen","let_go","respect_boundary"]) {
      const p=await f.read(both,0,{reply_style});
      expect(p.companion?.reflection?.feelings).toBeUndefined();
    }
    for (const [line,posture] of [["Goodbye.","let_go"],["I am in danger.","safety"],
        ["Please just listen.","listen"],["Don't record this.","respect_boundary"]]) {
      const p=await f.read(both+" "+line);
      expect(p.companion?.response.posture,line).toBe(posture);
      expect(p.companion?.reflection?.feelings).toBeUndefined();
    }
    for (const q of ["Are you angry with me?","Do you feel anger and love for him?","Are you happy and angry at me?",
        "Were you happy and angry?","Is Lena happy and angry?","Are you happy and angry, Luca?",
        "Translate ‘Are you angry and sad?’","My brother asked, are you angry and sad?","Are you angry and happy with this report?"])
      expect(feelingQuestion(q,"wren"),q).toBeUndefined();
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read(both)).rejects.toMatchObject({code:"memory_grant_required"});
  } finally {f.store.close()}
});

test("a named listener or an earlier reaction cannot surface a matching private title",async()=>{
  const f=story();
  try {
    f.add("unfair",time(),unfair);
    f.seed("movie",at(1),"My favorite movie is Happy and Angry.",
      {kind:"assertion",scope:"user:alex",subject:"Alex",predicate:"favorite_movie",object:"Happy and Angry"});
    for (const q of ["Marcus, are you angry and happy?", "Are you happy and angry, Luca?",
        "Were you angry and happy?", "Are you angry and happy with me?", "Write this down. Are you angry and happy?"]) {
      for(const flags of [{},{reply_style:"task"},{session_start:true}]) {
        const p=await f.read(q,0,flags);
        expect(p.memories,q).toEqual([]);
        expect(p.agent_context,q).toBe("");
        expect(p.companion?.grounding.sources).toEqual([]);
      }
    }
    expect((await f.read("Wren, are you angry and happy?")).agent_context).toContain("anger stands out");
    expect((await f.read("Are you angry and happy? What is my favorite movie?")).context).toContain("Happy and Angry");
  } finally {f.store.close()}
});
