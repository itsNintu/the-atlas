import {expect,test} from "bun:test";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"a request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const general="Whenever you explain things, use plain words.";
const learning="I'm having trouble understanding the concept of buoyancy. Can you explain it?";
const detail=" My lab starts tomorrow.";

const cases=[
  ["I ask how to repair my amplifier","How do I fix the dial on my amplifier? The cap is loose.",
    "I found my amplifier. How does a speaker work?"],
  ["you explain contrast settings","Can you explain the contrast setting on a printer? The screen isn't clear.",
    "I adjusted the contrast setting. What does the brightness setting on my monitor mean?"],
  ["you explain printer settings","What does the density setting on my printer mean? The screen is dim.",
    "I checked the printer settings. What does the contrast setting on my monitor mean?"],
  ["you explain high waves","Could you explain why we see high waves most days? The beach is nearby.",
    "I noticed high waves. Can you explain fog?"],
  ["you explain difficult concepts","Explain the difficult concept of buoyancy."+detail,
    "I read about difficult concepts. Can you explain buoyancy?"],
  ["you explain buoyancy",learning+detail,
    "I'm having trouble understanding the concept of buoyancy. Can you explain drag?"],
  ["I have trouble understanding new ideas",learning+detail,
    "I have an idea for the class. Can you explain fog?"],
  ["you explain astronomy","I have an astronomy question. What is a solar eclipse?"+detail,
    "My astronomy class starts tomorrow. What is a solar eclipse?"],
];
for(const [subject,current,other] of cases) for(const route of ["episode","shared","omitted"]) {
  test("a complete question with an extra detail still respects the withdrawal via "+route+" — "+subject,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
      const narrow=parseSupport("Whenever "+subject+", keep it brief.","wren")!;
      f.seed("wide",at(1),general,episode);
      expect(await read(current),current).toBe("wide");
      expect(await read(other),other).toBe("wide");
      expect(supportMatch(narrow,current,responseTurn(current),[],"wren"),current).toBe(0);
      expect(currentSupportConditions(current,"wren")?.map(supportScope),current).toContain(supportScope(narrow));
      const stop="I withdraw my request for plain words when "+subject+".";
      const receipt=route==="omitted" ? f.event("stop",stop,at(3)) :
        f.seed("stop",at(3),stop,route==="episode"?episode:shared).receipt;
      if (route==="omitted") expect(await f.worker.runOnce()).toBeTrue();
      expect(await read(current),current).toBeUndefined();
      expect(await read(other),other).toBe("wide");
      f.memory.reprocess(f.actor,"wren",receipt.job_id!,1,"review");
      expect(await read(current),current).toBeUndefined();
      expect(await f.worker.runOnce()).toBeTrue();
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      f.seed("again",at(5),general,episode);
      expect(await read(current),current).toBeUndefined();
      expect(await read(other),other).toBe("again");
      f.remove("stop");
      expect(await read(current),current).toBe("again");
    } finally {f.store.close()}
  });
}

test("a trailing detail can name another learner or leave a compatible response in place",async()=>{
  const f=companionFixture();
  try {
    const read=async(query:string,extra={})=>(await f.state(query,at(9),{...owner,...extra})).response.preference?.source.event_id;
    f.seed("wide",at(1),general,episode);
    f.seed("brief",at(2),"I withdraw my request for brief answers when you explain printer settings.",episode);
    const ask="What does the density setting on my printer mean?";
    expect(await read(ask+" The screen is dim.")).toBe("wide");
    for(const statement of ["My friend wants to know.","I'm asking for my brother.","My teacher has a question.",
        "Question from my friend.","This question is from my classmate.","I have a question for my sister."]) {
      expect(await read(ask+" "+statement),statement).toBeUndefined();
      expect(await read(ask+" The screen is dim.",{recent_context:[{role:"user",content:statement}]}),statement).toBeUndefined();
    }
  } finally {f.store.close()}
});

test("a new question replaces an earlier one for both a retained veto and a direct refusal",async()=>{
  for (const first of ["How do I fix my amplifier?",learning,"Can you explain printer settings?"]) {
    const f=companionFixture(":memory:",omitted);
    try {
      const subject=first===learning ? "you explain buoyancy" :
        first.startsWith("How") ? "I ask how to repair my amplifier" : "you explain printer settings";
      f.seed("all",at(1),general,episode);
      const stop="I withdraw my request for plain words when "+subject+".";
      const query=first+" What is an eclipse?"+detail;
      const rule=parseSupport(stop,"wren")!;
      const current=currentSupportConditions(query,"wren")?.map(supportScope);
      expect(current,query).not.toContain(supportScope(rule));
      const read=async()=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
      f.event("private",stop,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read(),query).toBe("all");
      f.seed("direct",at(3),stop,episode);
      expect(await read(),query).toBe("all");
    } finally {f.store.close()}
  }
});

for (const route of ["episode","omitted"]) test("one direct follow-up about the same question preserves the withdrawal via "+route,async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(query:string)=>(await f.state(query,at(9),owner)).response.preference?.source.event_id;
    const ask="What does the contrast setting on my printer mean? ";
    const same=["Can you explain it?","Could you walk me through it in more detail?","What does that mean?",
      "Can you break it down?","How does this work?"].map(follow=>ask+follow);
    const other=[ask+"Can you explain the contrast setting on my monitor?",
      ask+"I checked out a book about stars. Can you explain it?"];
    f.seed("wide",at(1),general,episode);
    for (const query of [...same,...other]) expect(await read(query),query).toBe("wide");
    const stop="I withdraw my request for plain words when you explain printer settings.";
    if (route==="episode") f.seed("stop",at(2),stop,episode);
    else {
      f.event("stop",stop,at(2));
      expect(await f.worker.runOnce()).toBeTrue();
    }
    for (const query of same) expect(await read(query),query).toBeUndefined();
    for (const query of other) expect(await read(query),query).toBe("wide");
  } finally {f.store.close()}
});
