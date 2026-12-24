import {expect,test} from "bun:test";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport} from "../src/companion-support.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const request={predicate:"support_preference"};
const when="When I feel down, please ";
const low="I’m discouraged after the audition. I missed the high note twice.";

test("a disclosure can call for different responses, and an immediate request still wins",async()=>{
  for (const [act,style] of [["listen first","listen"],["offer practical advice","advise"],["ask before giving advice","ask_first"]] as const) {
    const f=companionFixture();
    try {
      f.seed("first",at(1),when+act+".",request);
      const read=(q:string,extra={})=>f.state(q,at(8),{...owner,...extra});
      for (const q of [low,"I'm feeling a little low.","I feel discouraged by the slow progress."]) {
        const s=await read(q);
        expect(s.response,q).toMatchObject({posture:style,preference:{style,source:{event_id:"first"}}});
        expect(s.turn.cues).toContain("sadness");
      }
      for (const q of ["Can I get one tip?","What is one thing I could try?","Tell me one thing to try.","I do want advice today."]) {
        const s=await read(low+" "+q);
        expect(s.turn.intent,q).toBe("advice");
        expect(s.response.posture).toBe("advise");
        expect(s.response.preference).toBeUndefined();
      }
      const pause=await read(low+" I only want you to listen.");
      expect(pause.response.posture).toBe("listen");
      expect(pause.response.preference).toBeUndefined();
      const choose=await read("The second.",{recent_context:[{role:"user",content:"I feel discouraged."},
        {role:"assistant",content:"Would you prefer suggestions or company?"}]});
      expect(choose.response).toMatchObject({posture:"listen",support_choice:"company"});
      expect(choose.response.preference).toBeUndefined();
      expect((await read(low)).response.preference?.style).toBe(style);
      expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
    } finally {f.store.close();}
  }
});

test("a question, a location, a correction or another person's words cannot activate support",async()=>{
  const f=companionFixture();
  try {
    f.seed("first",at(1),when+"listen first.",request);
    const active=async(q:string,extra={})=>(await f.state(q,at(8),{...owner,...extra})).response.preference;
    for(const q of [
      "I’m down for dinner.","I’m low on fuel.","I’m down by the pier.","I'm discouraged from touching the glass.",
      "I’m not discouraged.","If I’m discouraged, will you know?","I feel discouraged?","He feels discouraged.",
      "I feel discouraged. Actually, I'm fine.","I feel discouraged. That was her line.",
      "I'm discouraged. I wonder how I take my tea.","I feel discouraged. I forget what my painting was called.",
      "Terry wrote, “I'm discouraged.”","Morgan, I feel discouraged.","We’re rehearsing. I feel discouraged.",
    ]) expect(await active(q),q).toBeUndefined();
    for (const content of ["Edit my next line.","My screen is shared.","We’re in a rehearsal."])
      expect(await active(low,{recent_context:[{role:"user",content}]}),content).toBeUndefined();
    f.remove("first");
    f.seed("specific",at(2),"When I feel down about Kim, please listen first.",request);
    expect((await active("I’m discouraged about Kim."))?.source.event_id).toBe("specific");
    for(const q of ["I’m discouraged about Kim’s brother.","I'm discouraged by Sal. I ran into Kim.","I'm discouraged about Sal and Kim."])
      expect(await active(q),q).toBeUndefined();
    expect(parseSupport("I feel discouraged. Could I have a tip today?")).toBeUndefined();
    for(const q of ["She asked, “Can I get one tip?”","I don’t want a tip.","What’s one thing I can try? That was her question."])
      expect(responseTurn(q).intent,q).not.toBe("advice");
  }finally{f.store.close();}
});

test("a short question retrieves only a current, directly stated request for the same feeling",async()=>{
  const f=companionFixture();
  try {
    const ask="What do I usually want when overwhelmed?";
    const read=(q=ask,extra={})=>f.recall(q,at(8),{...owner,...extra});
    f.seed("old",at(1),"When I’m overwhelmed, please just listen.",request);
    f.seed("note",at(2),"I felt overwhelmed at the puppet show.",{predicate:"personal_moment"});
    f.seed("poem",at(3),"My poem is called Overwhelmed.",{kind:"assertion",subject:"Alex",predicate:"poem",object:"Overwhelmed"});
    for(const q of [ask,"When I feel overwhelmed, what do I want from you?",
      "Do you remember what I prefer when I’m feeling overwhelmed?","What kind of support do I want when I’m overwhelmed?"]) {
      const p=await read(q);
      expect(p.companion?.recollections,q).toMatchObject([{via:"preference",source:{event_id:"old",role:"user"}}]);
      expect(p.companion?.response.posture).toBe("recollect");
      expect(p.companion?.response.preference).toBeUndefined();
      expect(p.companion?.turn.cues).toEqual([]);
      expect(p.agent_context).toContain("You asked me to just listen.");
      expect(p.agent_context).not.toMatch(/puppet|poem|overwhelmed/i);
      expect(p.memories).toEqual([]);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
    }
    for(const q of ["What do I want when panicky?","What does she want when overwhelmed?",
      "What do I prefer when he’s overwhelmed?","What do I want when I’m overwhelmed at work?"])
      expect((await read(q)).companion?.recollections?.some(r=>r.via==="preference")).not.toBe(true);
    for(const extra of [{token_budget:1},{withhold_history:true},{reply_style:"task"},{companion_details:false},
      {conversation_scope:"thread"},{recent_context:[{role:"assistant",content:"Translate the next question."}]}])
      expect((await read(ask,extra)).agent_context).toBe("");
    f.seed("other",at(4),"When I feel overwhelmed, please give me advice.",request);
    expect((await read()).agent_context).toBe("");
    f.remove("other");
    f.seed("old",at(5),"When I feel overwhelmed, please offer practical advice.",{...request,valid_to:at(9)},{revision:2});
    expect((await read()).agent_context).toContain("You asked me for practical advice.");
    expect((await f.recall(ask,at(10),owner)).agent_context).toBe("");
    f.remove("old",3);
    expect((await read()).agent_context).toBe("");
  }finally{f.store.close();}
});
