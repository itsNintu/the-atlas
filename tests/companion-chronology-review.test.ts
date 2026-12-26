import {expect,test} from "bun:test";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request=(item:string)=>"Whenever I need help choosing "+item+", ask about my priorities.";
const cancel=(item:string)=>"I withdraw my request to ask what matters most when I need help choosing "+item+".";
const mixed=[
  "I'm torn between a dance workshop and an art workshop.",
  "I'm still torn between an art workshop and a dance workshop.",
  "I'm torn between a dance workshop and an art workshop in Leeds.",
  "I am choosing between a dance workshop and an art workshop.",
  "I'm trying to choose between an art workshop and a dance workshop.",
  "Should I take a dance workshop or an art workshop?",
  "Should I attend the art workshop in Paris or the dance workshop in Lyon?",
  "I'm choosing a workshop. It's either an art workshop or a dance workshop.",
  "I'm choosing a workshop. It's either an art workshop or a concert.",
  "I'm torn between two workshops. One is a dance workshop and the other is an art workshop.",
  "I am choosing a workshop. One is an art workshop. The other is a dance workshop.",
  "I can't decide on a workshop. It's either a dance workshop or an art workshop.",
  "I'm choosing a workshop. I'm torn between an art workshop and a dance workshop.",
];
const both="I'm torn between a weekend art workshop and a night art workshop.";
const outside=[
  "I am choosing between two dance workshops.",
  "Should I take a workshop at the art gallery or a workshop at the dance studio?",
  "I'm torn between two workshops. Both are in the art museum.",
  "I'm torn between two workshops. One is at the art workshop and the other is in town.",
];

for (const mode of ["private marker","older episode","shared paraphrase"]) {
  test("one workshop preserves a refusal in "+mode+" form without activating a preference",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(q:string,day=9)=>(await f.state(q,at(day),owner)).response.preference?.source.event_id;
      const check=async(queries:string[],want?:string)=>{
        for(const q of queries) expect(await read(q),q).toBe(want);
      };
      const stop=cancel("an art workshop");
      f.seed("usual",at(1),request("a workshop"),episode);
      f.seed("art",at(2),request("an art workshop"),episode);
      await check(mixed,"usual");
      await check([both],"art");
      if (mode==="private marker") {
        f.event("cancel",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else if (mode==="shared paraphrase") {
        f.seed("cancel",at(3),stop,{kind:"assertion",subject:"Alex",scope:"user:alex",predicate:"took_back",object:"a request"});
      } else {
        const {e}=f.seed("cancel",at(3),stop,episode);
        f.store.run("DELETE FROM memory_preference_sources WHERE event_pk=?",e.id);
      }
      expect(await read(mixed[1],2)).toBe("usual");
      await check(mixed);
      await check(outside,"usual");
      f.remove("art");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='cancel'").content).toBeNull();
      await check(mixed);
      await check(outside,"usual");
      // A renewal requires both alternatives to match the requested subject.
      f.seed("again",at(4),request("an art workshop"),episode);
      await check([both],"again");
      await check(mixed);
      f.seed("again",at(4),request("a music workshop"),episode,{revision:2});
      await check([both,...mixed]);
      f.remove("cancel");
      await check([both,...mixed],"usual");
    } finally {f.store.close()}
  });
}

test("a shorter second label inherits the item without borrowing an accessory or changing its colour",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
    const mixed="Should I buy a blue bike or a red one?";
    const basket="Should I buy a gray bike or an orange one with a red basket?";
    f.seed("usual",at(1),request("a bike"),episode);
    f.seed("red",at(2),request("a red bike"),episode);
    expect(await read(mixed)).toBe("usual");
    expect(await read("Which red bike should I buy?")).toBe("red");
    f.event("cancel",cancel("a red bike"),at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(mixed)).toBeUndefined();
    expect(await read(basket)).toBe("usual");
    f.remove("cancel");
    expect(await read(mixed)).toBe("usual");
  } finally {f.store.close()}
});

for (const [general,refused,detail,clear] of [
  ["a gift","a wedding gift","a wedding gift or a birthday present","a birthday gift or a holiday gift"],
  ["a trip","a day trip","a day trip or a weekend trip","a weekend trip or an overnight trip"],
  ["a workshop","a morning art workshop","a morning art workshop or an evening art workshop","a morning dance workshop or an evening art workshop"],
]) {
  test("a detail naming "+refused+" can limit the broader question",async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(options:string)=>(await f.state("I'm choosing "+general+". It's either "+options+".",at(8),owner)).response.preference?.source.event_id;
      f.seed("usual",at(1),request(general),episode);
      f.seed("narrow",at(2),request(refused),episode);
      expect(await read(detail)).toBe("usual");
      f.event("cancel",cancel(refused),at(3));
      expect(await f.worker.runOnce()).toBeTrue();
      expect(await read(detail)).toBeUndefined();
      expect(await read(clear)).toBe("usual");
      f.remove("cancel");
      expect(await read(detail)).toBe("usual");
    } finally {f.store.close()}
  });
}

test("a counted choice can name its options without turning them into a shared subject",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(detail:string)=>(await f.state("I'm torn between two options. "+detail,at(9),owner)).response.preference?.source.event_id;
    const names="One is an art workshop. The other is a concert.";
    f.seed("usual",at(1),"Whenever I need help choosing, ask about my priorities.",episode);
    f.seed("art",at(2),request("an art workshop"),episode);
    expect(await read(names)).toBe("usual");
    f.event("cancel",cancel("an art workshop"),at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    expect(await read(names)).toBeUndefined();
    expect(await read("One is a book about art workshops. The other is a concert.")).toBe("usual");
    expect(await read("One is at the art workshop and the other is in town.")).toBe("usual");
    expect(await read("One is a dance workshop. The other is a concert.")).toBe("usual");
  } finally {f.store.close()}
});
