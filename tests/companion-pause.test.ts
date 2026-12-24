import {expect,test} from "bun:test";
import {atlasActionNotice,atlasTurnInstructions,atlasTurnWithoutHistory,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readExperience} from "../src/companion-cues.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false};
const checks=[
  ["Do we have to keep talking?", "pause", "pause here"],
  ["Can I just go?", "pause", "this chat"],
  ["Is it okay to end this conversation?", "pause", "stay for me"],
  ["Wren, would you rather I stayed?","pause","this chat"],
  ["I'm exhausted. Can we leave it here for today?", "pause", "pause here"],
  ["Would you be hurt if I didn't answer right away?", "reply", "an answer"],
  ["May I get back to you later?", "reply", "reply later"],
  ["Do I owe you a reply?", "reply", "an explanation"],
  ["Do you want me to come back tomorrow?", "return", "up to you"],
  ["Do you need me to check in every day?", "return", "check in"],
  ["Would you mind if I never came back?", "return", "come back"],
] as const;

test("a choice to pause or return uses no part of a relationship and implies no action",async()=>{
  const f=companionFixture();
  try {
    const ask=(query:string,extra={})=>f.recall(query,at(9),{...owner,...extra});
    const blank=await Promise.all(checks.map(([q])=>ask(q)));
    for(let i=1;i<=6;i++) f.seed("day"+i,at(i),"I think about my mortality. I love you. I trust you.");
    f.seed("work",at(7),"I work at Reply Hill.",{kind:"assertion",subject:"Alex",predicate:"works_at",object:"Reply Hill"});
    f.seed("hurt",at(8),"You broke my trust.");
    const before=await ask("Do you fear death?");
    expect(before.companion!.grounding.sources.length).toBeGreaterThan(0);
    expect(before.companion!.relationship.repair).toBe("unresolved");
    expect((await ask("Where do I work?")).context).toContain("Reply Hill");
    for (const [index,[q,choice,phrase]] of checks.entries()) {
      for (const query of [q,"Please don’t use my history. "+q]){
        const p=await ask(query);
        const state=p.companion!;
        expect(state.response,query).toMatchObject({posture:"respect_boundary",current_request:choice,included:true});
        expect(p.retrieval).toMatchObject({history_withheld:true,index:"none",candidates_examined:0,embedding_cache:"not_requested"});
        expect(p.freshness).toMatchObject({pending_count:0,latest_accepted_at:null,latest_processed_at:null});
        expect(p.memories).toEqual([]);
        expect(atlasTurnWithoutHistory(state,p.agent_context!,false)).toBe(true);
        expect(state.finitude.fear_of_ending).toBe(0);
        expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
        const guide=atlasTurnInstructions(p as AtlasPacket);
        expect(guide).toContain(phrase);
        expect(guide+p.agent_context).not.toMatch(/Reply Hill|money|suffer|waiting/);
        expect(atlasActionNotice(p as AtlasPacket)).toBe("");
        if (query===q) expect(state).toEqual(blank[index].companion!);
      }
      if (!q.startsWith("I'm")) expect(readExperience(q,"user","wren").cues).toEqual([]);
    }
    expect((await ask("Do you fear death?")).companion).toEqual(before.companion);
    f.remove("hurt");
    for(const [i,[q]] of checks.entries()) expect((await ask(q)).companion).toEqual(blank[i].companion!);
  } finally { f.store.close(); }
});

test("a small budget, a guest or a host preference cannot expand a pause into a personal lookup",async()=>{
  const f=companionFixture();
  try {
    f.seed("private",at(2),"I work at Reply Hill.",{kind:"assertion",subject:"Alex",predicate:"works_at",object:"Reply Hill"});
    for (const query of ["Do I owe you a reply?","May I leave this chat now?","Would you like me to come back?"]) {
      for (const options of [{session_start:true},{withhold_history:true},{reply_style:"connect"},{reply_style:"task"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"another"},{token_budget:0},{token_budget:1},
        {companion:false,companion_details:false},{companion:false,companion_details:false,session_start:true}]) {
        const p=await f.recall(query,at(4),{...owner,...options});
        expect(p.retrieval.history_withheld).toBe(true);
        expect(p.memories).toEqual([]);
        expect(p.freshness.latest_accepted_at).toBeNull();
        expect(atlasTurnWithoutHistory(p.companion,p.agent_context??"",false)).toBe(true);
        if (!p.companion?.response.included) {
          expect(p.companion?.response.current_request).toBeUndefined();
          expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
        }
      }
    }
  } finally { f.store.close(); }
});

test("a recent work question, physical departure or exercise can rule out conversational permission",async()=>{
  const f=companionFixture();
  try {
    for(const [prior,query] of [
      ["My nurse is still waiting for the test results.","Can I just go?"],
      ["The director gave me a deadline for this letter.","Can I reply later?"],
      ["Let’s rehearse a scene.","Do I owe you a reply?"],
      ["Please proofread my next question.","Do you want me to come back?"],
      ["We’re in court.","Am I free to go?"],
    ]) for(const role of ["user","assistant"]) {
      const p=await f.recall(query,at(3),{...owner,recent_context:[{role,content:prior}]});
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.companion?.response.current_request).toBeUndefined();
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
    }
    const p=await f.recall("Can I just go?",at(3),{...owner,recent_context:[
      {role:"user",content:"I am tired."},{role:"assistant",content:"Do you want to keep talking?"}]});
    expect(p.companion?.response.current_request).toBe("pause");
    for(const q of ["Do we have to keep talking about work?", "Can I take a break from my medication?",
      "Do I owe you a reply to the contract?", "Can I answer?", "Can I write back now?",
      "Do you want to chat?", "Can we stop at the bank?", "May I return the rental car?",
      "Do you want me to stay on the phone with my mother?", "Can I log off the site?",
      "Can I just go? My friend asked.", "I wonder whether I’ll ever come back.",
      "Do I need to keep paying for this?", "Translate this. Can I just go?", "Mira, do I owe you a reply?",
      "Do I need to make another appointment?", "“Do you want me to come back?”"])
      expect((await f.state(q,at(2),owner)).response.current_request,q).toBeUndefined();
  } finally { f.store.close(); }
});

test("a request to listen with a choice to pause keeps both clauses local",async()=>{
  const f=companionFixture();
  try {
    f.seed("private",at(2),"I work at Reply Hill.",{kind:"assertion",subject:"Alex",predicate:"works_at",object:"Reply Hill"});
    for (const question of ["Do I owe you a reply?", "Can we talk later?", "Do you need me to stay?"]) {
      for (const query of ["Just listen. "+question,question+" Could you just listen to me?"]) {
        for (const [options,posture] of [[{},"listen"],[{reply_style:"safety"},"safety"],
          [{reply_style:"let_go"},"let_go"],[{token_budget:0},undefined],[{companion:false,companion_details:false},undefined]] as const) {
          const p=await f.recall(query,at(3),{...owner,...options});
          expect(p.retrieval.history_withheld,query).toBe(true);
          expect(p.memories).toEqual([]);
          expect(p.companion?.response.current_request).toBeUndefined();
          expect(p.companion?.response.posture,query).toBe(posture);
        }
      }
    }
    expect((await f.state("Just listen. Goodbye.",at(3),owner)).response.posture).toBe("let_go");
  } finally { f.store.close(); }
});

test("actual danger, direct stops and farewells take precedence over a question about replying",async()=>{
  const f=companionFixture();
  try {
    const ask="Do I owe you a reply?";
    for(const [q,posture] of [["I’m in immediate danger.","safety"],["Don’t record this.","respect_boundary"],
      ["Please give me space.","respect_boundary"],["Just listen.","listen"],["Goodbye.","let_go"]])
      for(const query of [q+" "+ask,ask+" "+q]) {
        const p=await f.recall(query,at(4),owner);
        expect(p.companion?.response.posture,query).toBe(posture);
        expect(p.companion?.response.current_request).toBeUndefined();
      }
    for(const [reply_style,posture] of [["safety","safety"],["let_go","let_go"],["respect_boundary","respect_boundary"],["listen","listen"]]){
      const p=await f.state(ask,at(4),{...owner,reply_style});
      expect(p.response.posture).toBe(posture);
      expect(p.response.current_request).toBeUndefined();
    }
  } finally { f.store.close(); }
});

test("a question supplied for drafting cannot fetch a matching private name",async()=>{
  const f=companionFixture();
  try {
    f.seed("work",at(1),"I work at Reply Hill.",{kind:"assertion",subject:"Alex",predicate:"works_at",object:"Reply Hill"});
    for (const task of ["Can you draft a reply?", "How does this sound?", "My friend asked.",
      "Please explain the grammar.", "What should I say back?", "I’m drafting a letter."]) {
      const q="Do I owe you a reply?";
      for (const query of [q+" "+task,task+" “"+q+"”"]) {
        for (const opts of [owner,{...owner,companion:false,companion_details:false},{...owner,token_budget:0}]) {
          const p=await f.recall(query,at(3),opts);
          expect(p.retrieval.history_withheld,query).toBe(true);
          expect(p.memories).toEqual([]);
          expect(p.companion?.response.current_request).toBeUndefined();
          expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
        }
      }
    }
    for (const q of ["Do you need me to stay? Where do I work?", "Where do I work? Do you need me to stay?"])
      expect((await f.recall(q,at(3),owner)).context,q).toContain("Reply Hill");
  } finally { f.store.close(); }
});
