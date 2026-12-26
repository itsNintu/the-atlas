import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {parseSupport,supportScope} from "../src/companion-support.ts";
import {possibleWithdrawal} from "../src/memory-schema.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const direct={predicate:"support_preference"};
const owner={unverified_speaker:false,companion_details:true};
const listen="When I'm nervous, listen first.";
const history="I asked you to listen first when I'm nervous.";
const change=history+" Please drop that rule.";

test("a direct cancellation can identify the earlier request in the preceding sentence",()=>{
  const f=companionFixture();
  try {
    for (const [request,withdrawal] of [
      [listen,change],
      [listen,history+" I withdraw that request."],
      [listen,"I asked you to listen first when I felt nervous. Please drop that rule."],
      [listen,"I asked you to listen first whenever I got nervous. I withdraw that request."],
      ["Whenever I share good news, cheer me on.","I asked you to cheer me on whenever I shared good news. Please stop doing that."],
      ["When I vent, just listen.","I used to ask you to just listen when I vented. I no longer want that."],
      [listen,history+" I'm taking that request back."],
      [listen,"I once asked you to listen first whenever I was nervous. Please stop doing that."],
      ["When I vent, give me advice.","I asked you for advice when I vent. I no longer want that."],
      ["When I feel anxious, give me advice.","I used to ask for suggestions when I was anxious. That's no longer what I want."],
      ["When I'm stuck on a riddle, give me a hint.","I used to ask you for hints whenever I got stuck on riddles. Please drop it."],
      ["Whenever I share good news, cheer me on.","I told you to cheer me on whenever I share good news. I don't want you to do that anymore."],
      ["When I’m tired, be brief.","I asked you to keep your replies short when I'm tired. I don't want that to be our default anymore."],
      ["When I’m tired, be brief.","I used to ask you for short answers when I felt tired. I don't want that as a rule anymore."],
      [listen,"I asked you to listen first when I was nervous. I no longer want it as my default."],
      [listen,"I asked you to listen first whenever I felt nervous. I do not want it to be a routine any more."],
      ["Whenever you review my designs, be direct.","I asked you to be honest whenever you review my designs. I'm withdrawing that request."],
    ]) {
      const before=parseSupport(request)!;
      expect(before,request).toBeDefined();
      for (const text of [withdrawal,withdrawal.toUpperCase(),withdrawal.replaceAll(" ","  "),
        withdrawal.replaceAll(" ","\u00a0"),withdrawal.replaceAll(". ",";"),withdrawal.replace("I","Ｉ")]) {
        const undo=parseSupport(text);
        expect(undo,text).toMatchObject({withdrawn:true,revised:true,withdraws:before.style});
        expect(undo!.style,text).toBeUndefined();
        expect(supportScope(undo!),text).toBe(supportScope(before));
        expect(f.store.one(`SELECT ${possibleWithdrawal("content")} AS ok FROM (SELECT ? AS content)`,text).ok,text).toBe(1);
      }
    }
  } finally {f.store.close()}
});

test("neither a past request nor an ambiguous correction can withdraw a standing rule",()=>{
  for(const text of [
    history,"Please stop doing that.","I withdraw that request.","I asked you for help. Please drop it.",
    "I asked you to listen first. Please drop that rule.",
    "I asked my sister to listen first when I'm nervous. Please drop that rule.",
    "I asked you to listen to my sister when I'm nervous. Please drop that rule.",
    "I asked you to listen to music when I'm nervous. Please drop that rule.",
    "I asked you to listen when my brother is nervous. I withdraw that request.",
    "I asked you to listen when I was nervous before my recital. Please stop doing that.",
    "I asked you to listen first and cheer me up when I'm nervous. Please stop doing that.",
    "I asked you to listen first when I'm nervous or sad. Please stop doing that.",
    "She said "+change, "“"+change+"”", "Translate this. "+change,
    history+" I take that back.",history+" I withdrew that request.",history+" Should I withdraw that request?",
    history+" I still want that.",history+" I don't want that today.",history+" Please stop doing that for now.",
    history+" I don't want that as a rule for my brother.",
    history+" I don't want that as a rule this week.",
    history+" I don't want it as a rule of thumb.",history+" Would I want that as a default?",
    history+" I don't want that as a rule anymore. Wait, I still do.",
    history+" Please stop doing that if I'm late.",history+" Please stop doing that?",
    history+" Please drop the other rule.",history+" I withdraw my request for hints.",
    change+" Just kidding.",change+" Keep it private.",change+" But not when we're alone.",
  ]) expect(parseSupport(text),text).toBeUndefined();
});

for(const route of ["omitted","episode","shared"] as const)
for(const end of ["Please stop doing that.", "I don't want it as a default anymore."]) {
  test("two sentences can retire just the stated action through "+route+" evidence — "+end,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const read=(query:string,day=8)=>f.recall(query,at(day),owner);
      const style=async(query="I feel nervous.",day=8)=>(await read(query,day)).companion?.response.preference?.style;
      const report=async()=>(await read("How do I want you to respond when I'm nervous?")).agent_context;
      const undo="I used to ask you to listen first when I was nervous. "+end;
      f.seed("listen",at(1),listen,direct);
      f.seed("other",at(2),"When I am lonely, listen first.",direct);
      expect(await style()).toBe("listen");
      expect(await report()).toContain("listen first");
      if (route==="omitted") {
        f.event("cancel",undo,at(3));
        expect(await style()).toBe("listen");
        expect(await f.worker.runOnce()).toBe(true);
      } else {
        const claim=route==="episode"?direct:{kind:"assertion" as const,scope:"business:alex",subject:"Alex",
          predicate:"takes_back",object:"that request"};
        const {decision,e}=f.seed("cancel",at(3),undo,claim);
        if (route==="episode") {
          expect(companionEpisodeAllowed(decision,e)).toBe(true);
          for (const predicate of ["personal_moment","shared_experience"]) {
            for (const object of [undo,undo.split(". ")[0]+"."])
              expect(companionEpisodeAllowed({...decision,predicate,object},e)).toBe(false);
          }
        }
      }
      expect(await style(undefined,2)).toBe("listen");
      expect(await style()).toBeUndefined();
      expect(await report()).toBe("");
      expect(await style("I feel lonely.")).toBe("listen");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(await style()).toBeUndefined();
      expect(await report()).toBe("");
      f.remove("cancel");
      expect(await style()).toBe("listen");
      f.remove("listen");
      f.seed("different",at(1),"When I'm nervous, please give me advice.",direct);
      f.seed("same-change",at(3),undo,direct);
      expect(await style()).toBe("advise");
    } finally {f.store.close()}
  });
}
