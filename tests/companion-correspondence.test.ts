import {expect,test} from "bun:test";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch,supportScope,currentSupportConditions} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

function standing(subject:string) {
  return "When I ask for feedback on "+subject+", be gentle.";
}
const source={predicate:"support_preference"};
const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const draft='Here is my proposed reply to my manager. "Call me." Is that too much?';
const examples=[
  ["draft emails",["What do you think of my draft email?",draft,"How does my possible e-mail sound?","Please review my proposed reply.","How do my draft emails sound?", "What’s your take on my draft email?"],
    ["What do you think of my email?","Please review my reply.","Can you review my draft text?","How does my draft essay sound?"]],
  ["messages",[draft,"What do you think of my e-mail?","Please review my message.","How does my draft text sound?"],
    ["How does my draft essay sound?"]],
  ["texts",["Can you review my draft text?","Please review my text."],
    ["What do you think of my e-mail?","What do you think of my reply?"]],
  ["responses",["How does my proposed response sound?",draft],["What do you think of my message?","How does my proposed email sound?"]],
  ["draft replies",[draft,"Please review my draft response."],["Please review my response.","How does my draft message sound?"]],
] as const;
const unrelated=[
  "What do you think of my email account?", "Please review my email attachment.",
  "What do you think of my reply button?", "How does my message board look?",
  "What do you think about my text size?", "How does my text to speech sound?", "How does my email to forward look?", "What do you think about my draft text for the play?",
  "What do you think about my email address?", "How does her draft email sound?",
  "What do you think of my friend's draft reply?", "I read my draft email. What do you think of my poem?",
  "Could you send my proposed reply?",'Here is my draft email. "How does it sound?"',
  'Here is my draft email to my manager. "No." Please translate it.',
  'I quoted my boss. "Here is my draft email." Is that too much?',
];
for(const [subject,yes,no] of examples) {
  test("a feedback preference for "+subject+" checks the whole title and the owner",()=>{
    const rule=parseSupport(standing(subject))!;
    expect(rule?.trigger).toBe("feedback");
    for (const text of yes) {
      expect(supportMatch(rule,text,responseTurn(text)),text).toBe(3);
      expect(currentSupportConditions(text,"wren")?.map(supportScope),text).toContain(supportScope(rule));
    }
    for (const text of [...no,...unrelated]) {
      expect(supportMatch(rule,text,responseTurn(text)),text).toBe(0);
      expect(currentSupportConditions(text,"wren")?.map(supportScope),text).not.toContain(supportScope(rule));
    }
  });
}

for (const mode of ["episode","shared","omitted"] as const) {
  test("a draft withdrawal follows equivalent wording without crossing to a different medium ("+mode+")",async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    const read=async(text:string,extra={})=>
      (await f.state(text,at(10),{...owner,...extra})).response.preference?.source.event_id;
    try {
      f.seed("general",at(1),standing("messages"),source);
      f.seed("draft",at(2),standing("draft e-mails"),source);
      expect(await read(draft)).toBe("draft");
      expect(await read("What do you think about my email address?")).toBeUndefined();
      expect(await read(draft,{withhold_history:true})).toBeUndefined();
      expect(await read(draft,{unverified_speaker:true,conversation_scope:"thread"})).toBeUndefined();
      expect(await read(draft,{companion_details:false})).toBeUndefined();
      const stop="I withdraw my request for when I ask for feedback on proposed emails.";
      if (mode==="omitted") {
        f.event("retire",stop,at(3));
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("retire",at(3),stop,mode==="episode"?source:{
        kind:"assertion",subject:"Alex",predicate:"takes_back",object:"a request",scope:"business:alex"});
      const check=async()=>{
        expect(await read(draft)).toBeUndefined();
        expect(await read("Please review my draft email.")).toBeUndefined();
        expect(await read("What do you think of my draft text?")).toBe("general");
        expect(await read("Please review my email.")).toBe("general");
      };
      await check();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='retire'").content).toBeNull();
      await check();
      f.seed("renew",at(5),standing("draft email"),source);
      expect(await read(draft)).toBe("renew");
      f.remove("renew");
      await check();
      f.remove("retire");
      expect(await read(draft)).toBe("draft");
    } finally {f.store.close()}
  });
}
