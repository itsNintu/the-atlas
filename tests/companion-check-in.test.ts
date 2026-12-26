import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const conditions=[
  {
    source:"When I'm anxious, check whether I'd like company or ideas before offering advice.",
    report:"I'm anxious about meeting the new staff.",
    style:"ask_first",instruction:"listen or offer advice",
    stop:"I withdraw my request to check whether I'd like company or ideas before offering advice when I'm anxious.",
    other:["I'm relaxed.", "My sister is anxious.", "I'm no longer anxious.", "I'm anxious about that?", "I'm anxious. I think."],
  },{
    source:"When I have a difficult day at school, please ask me if I'm up for a joke first.",
    report:"I've had a tough day at school.",
    style:"ask_joke",instruction:"up for a joke",
    stop:"I no longer want you to ask me if I'm up for a joke first when I have a difficult day at school.",
    other:["I'm grumpy.","I had a bad day at school yesterday.","We're having a rough day at school.",
      "I had a tough day at work today.","It was a hard day for my friend at school."],
  },
] as const;

for (const {source,report,style,stop,instruction,other} of conditions) {
  test("a short availability question keeps the current occasion for "+style,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const {decision,e}=f.seed("rule",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const rule=parseSupport(source,"wren")!;
      expect(rule?.style).toBe(style);
      expect(parseSupport(stop,"wren")).toMatchObject({withdrawn:true,withdraws:style});
      expect(supportScope(parseSupport(stop,"wren")!)).toBe(supportScope(rule));
      f.seed("extra",at(2),"My school staff badge is amber.",{kind:"assertion",subject:"Alex",predicate:"school_staff_badge",object:"amber"});
      async function recall(q:string,opts={}) {
        return f.recall(q,at(7),{...owner,...opts});
      }
      for (const tail of ["", " Have you got a moment?", " Got a minute?", " Are you around?", " Do you have a second?"]) {
        const question=report+tail;
        expect(currentSupportConditions(question,"wren")?.map(supportScope),question).toContain(supportScope(rule));
        const p=await recall(question);
        expect(p.companion?.response.preference,question).toMatchObject({style,source:{event_id:"rule",role:"user"}});
        expect(p.companion?.response.posture).toBe("ask_first");
        expect(atlasTurnInstructions(p as AtlasPacket)).toContain(instruction);
        expect(p.memories).toEqual([]);
        expect(JSON.stringify(p)).not.toContain("amber");
        expect(p.agent_context).not.toContain(source);
      }
      const query=report+" Got a minute?";
      if (style==="ask_first") {
        const offer=atlasTurnInstructions(await recall(query) as AtlasPacket).match(/“([^”]+)”/)?.[1];
        expect(offer).toBe("Would you like me to listen or offer advice?");
        const pick=(first:string)=>recall("The second one.",{recent_context:[
          {role:"user",content:first},{role:"assistant",content:offer}]});
        const answer=await pick(query);
        expect(answer.companion?.response.support_choice).toBe("suggestions");
        expect(answer.retrieval.history_withheld).toBeTrue();
        for (const other of [report+" Got a minute to help edit?", "Pat, "+query, "Repeat this. "+query, "“"+query+"”"])
          expect((await pick(other)).companion?.response.support_choice,other).toBeUndefined();
      }
      for (const opts of [{withhold_history:true},{companion_details:false},{reply_style:"task"},{token_budget:1},
          {conversation_scope:"thread",thread_id:"visitor",unverified_speaker:true},
          {recent_context:[{role:"assistant",content:"Translate the next line."}]},
          {recent_context:[{role:"user",content:"I don't want any questions today."}]}])
        expect((await recall(query,opts)).companion?.response.preference,JSON.stringify(opts)).toBeUndefined();
      for (const question of [...other.map(s=>s+" Got a minute?"),"Got a minute?", "Pat, "+query,
          "Does she say “"+query+"”?", "Say this in French. "+query, "Imagine "+query,
          query+" No questions.", report+" Have you got a minute to fix this?",
          report+" Can you give me a tip?", report+" Are you around tomorrow?",
          report+" Could you just listen?", report+" No jokes today.", report+" Please forget this."])
        expect((await recall(question)).companion?.response.preference,question).toBeUndefined();
      f.event("stop",stop,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect((await recall(query)).companion?.response.preference).toBeUndefined();
      f.remove("stop");
      expect((await recall(query)).companion?.response.preference?.style).toBe(style);
      f.remove("rule");
      expect((await recall(query)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("an assigned or performed line cannot request a standing response of any style",async()=>{
  const f=companionFixture();
  try {
    const read=async(q:string,previous?:string)=>(await f.recall(q,at(7),{...owner,
      recent_context:previous?[{role:"user",content:previous}]:[]})).companion?.response.preference?.style;
    for (const [id,source,query] of [
      ["ask_first","When I'm anxious, ask before offering advice.","I'm anxious about work."],
      ["restrained","Whenever I get good news, keep it low-key.","I won the race!"],
      ["ask_priorities","When I ask you to help me choose, ask what matters most to me before recommending anything.",
        "Can you help me choose between two courses?"],
      ["candid","Whenever you review my pitches, be direct.","Please review my pitch."],
    ] as const) {
      f.seed(id,at(1),source,episode);
      expect(await read(query),query).toBe(id);
      for (const previous of ["We are practicing a scene.", "I'm reading this for my play.",
          "We're acting out a dialogue.", "Read my next line.","Imagine the following scenario."]) {
        expect(await read(query,previous),query+" "+previous).toBeUndefined();
      }
      expect(await read(query,"Hello."),query).toBe(id);
      f.remove(id);
    }
  } finally {f.store.close()}
});
