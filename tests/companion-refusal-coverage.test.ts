import {expect,test} from "bun:test";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,scope:"business:alex",subject:"Alex",predicate:"takes_back",object:"an older request"};
const omitted={...offline,async curate(){return {decisions:[]}}};

// An owner can withdraw a more specific action and then remove the
// original request. The marker must still restrict the broader action.
const cheer="When I share good news, please cheer for me.";
const listen="When I'm upset, please listen first.";
const cases=[
  [cheer,"I share good news from work","please cheer for me","a cheer",
    "I got a promotion at work!","I got a promotion at the library!"],
  [cheer,"I share a small win at the sailing club","please cheer for me","a cheer",
    "Good news from the sailing club! I won the race.","Good news from the rowing club! I won the race."],
  [cheer,"I share good news about my shop","please cheer for me","a cheer",
    "A customer bought a print from my shop!","A customer bought a print from my store!"],
  [cheer,"I do well in front of a crowd","please cheer for me","a cheer",
    "I nailed my pitch in front of the whole audience!","I nailed my pitch at work!"],
  [cheer,"I mention my garden","please cheer for me","",
    "I am proud of the garden.","I am proud of the garden wall."],
  [listen,"I'm nervous about a concert","please listen first","listening",
    "I'm nervous about my concert.","I'm nervous about my interview."],
  [listen,"I'm nervous","please listen first","listening",
    "I'm nervous.","I'm sad."],
  [listen,"I'm grieving","please listen first","listening",
    "My father died yesterday.","I'm nervous."],
  ["When I'm grieving, please listen first.","I'm grieving for Dad","please listen first","listening",
    "My father died yesterday.","My mother died yesterday."],
  [listen,"I'm having a rough day","please listen first","listening",
    "I'm having a rough day.","I'm nervous."],
  [listen,"I mention Dad","please listen first","listening",
    "My father died yesterday.","My mother died yesterday."],
  [listen,"I'm angry with Pat","please listen first","listening",
    "I'm furious with Pat.","I'm furious with Pat's roommate."],
  [listen,"I'm sad about my classes","please listen first","listening",
    "I'm sad about my classes.","I'm sad about missing the train."],
  [listen,"I'm grieving for my father","please listen first","listening",
    "I'm grieving for Dad.","I'm grieving for my mother."],
  [listen,"I make a mistake at home","please listen first","listening",
    "I made a mistake at home today.","I made a mistake at work today."],
  [listen,"I'm upset at work","please listen first","listening",
    "I'm having a rough day at work.","I'm having a rough day at school."],
  ["Always listen first.","I mention Dad","please listen first","listening",
    "My father died yesterday.","My mother died yesterday."],
  ["Always listen first.","I mention my sister","please listen first","listening",
    "My sister and I had a fight. I'm upset.","My brother and I had a fight. I'm upset."],
  ["Always listen first.","I mention my commute","please listen first","listening",
    "I am venting about my commute.","I am venting about my rent."],
  [listen,"I mention my commute","please listen first","listening",
    "I feel excited and I dread the commute.","I feel excited and I dread the interview."],
  ["When I vent, please listen first.","I'm angry with Pat","please listen first","listening",
    "I'm angry with Pat.","I'm angry with Lee."],
  ["When I'm stuck, give me advice.","I'm stuck on household chores","give me advice","advice",
    "The laundry has a stain and I'm stuck.","I'm stuck on a puzzle."],
  ["When I'm stuck, give me advice.","I'm stuck on a riddle","give me advice","advice",
    "I'm stuck on a riddle about a bird.","I'm stuck on a riddle book."],
  ["When I'm stuck, give me advice.","I'm stuck on a puzzle","give me advice","advice",
    "I'm stuck on a logic puzzle.","I'm stuck on a crossword."],
  ["When I'm stuck on a puzzle, give me advice.","I'm stuck on a logic puzzle","give me advice","advice",
    "I'm stuck on a logic puzzle.","I'm stuck on a word puzzle."],
  ["When I need help with puzzles, give me a hint.","I need help with logic puzzles","give me a hint","a hint",
    "I need help with a logic puzzle.","I need help with a word puzzle."],
  ["When I need help, give me a hint.","I'm stuck on a puzzle","give me a hint","a hint",
    "I'm stuck on a puzzle. How do I solve it?","I'm stuck on a riddle. How do I solve it?"],
] as const;
for(const route of ["omitted","shared","episode"] as const) {
  for(const [broad,condition,action,label,query,other] of cases) {
    test("a specific refusal still limits the broader request after removal ("+route+") — "+condition+" — "+broad,async()=>{
      const f=companionFixture(":memory:",omitted);
      try {
        const source="Whenever "+condition+", "+action+".";
        const stop="I withdraw my request for "+(route==="shared" || !label?"":label+" ")+"when "+condition+".";
        const read=async(q=query as string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
        const rule=parseSupport(source,"wren")!;
        const withdrawn=parseSupport(stop,"wren")!;
        expect(withdrawn,stop).toMatchObject({withdrawn:true});
        expect(supportScope(withdrawn)).toBe(supportScope(rule));
        f.seed("wide",at(1),broad,episode);
        expect(await read()).toBe("wide");
        expect(await read(other)).toBe("wide");
        f.seed("specific",at(2),source,episode);
        expect(await read()).toBe("specific");
        expect(await read(other)).toBe("wide");
        if(route==="omitted"){
          f.event("stop",stop,at(3));
          expect(await f.worker.runOnce()).toBeTrue();
        } else f.seed("stop",at(3),stop,route==="shared"?shared:episode);
        expect(await read(),"while the specific request survives").toBeUndefined();
        f.remove("specific");
        expect(await read(),"after removing the specific request").toBeUndefined();
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        f.seed("repeat",at(4),broad,episode);
        expect(await read(),"after retention and a broad renewal").toBeUndefined();
        expect(await read(other)).toBe("repeat");
        f.seed("renew",at(5),source,episode);
        expect(await read()).toBe("renew");
        f.remove("renew");
        expect(await read()).toBeUndefined();
        f.remove("stop");
        expect(await read()).toBe("repeat");
      } finally {f.store.close()}
    });
  }
}

test("a named venue and its refusal agree on the whole occasion",()=>{
  const names=["dance club","sailing club","rowing club","tea shop","book shop","ceramics studio","climbing gym"];
  for (const place of names) for (const prefix of ["Good news from","A little win at","Small win at"]) {
    const q=prefix+" the "+place+" today. I finally won the prize!";
    const turn=responseTurn(q,undefined,"wren");
    const scopes=new Set(currentSupportConditions(q,"wren")?.map(supportScope));
    for(const target of names){
      const rule=parseSupport("When I share a win at the "+target+", please cheer for me.","wren")!;
      expect(supportMatch(rule,q,turn,[],"wren")>0,q+" -> "+target).toBe(place===target);
      expect(scopes.has(supportScope(rule)),q+" veto -> "+target).toBe(place===target);
    }
  }
});

test("a place mentioned in a different account cannot supply the setting for a win",async()=>{
  const f=companionFixture();
  try {
    f.seed("shop",at(1),"When I share good news from my tea shop, celebrate with me.",episode);
    const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.style;
    expect(await read("Good news from my tea shop! I won the award.")).toBe("celebrate");
    expect(await read("Small win at my tea shop today.")).toBe("celebrate");
    expect(await read("A little win from my tea shop!")).toBe("celebrate");
    expect(await read("A customer bought a print from my tea shop!")).toBe("celebrate");
    for(const q of ["Good news from my coffee shop! I won the award.","Good news from my shop! I won the award.",
      "Good news from the bakery. I visited my tea shop later.","Good news from my sister's tea shop.",
      "Good news, my brother won a prize at my tea shop.","A customer bought a print from my coffee shop!",
      "Small win at my tea shop?","A little win at his tea shop.","A little win at my tea shop. No cheering today.",
      "I won an award at the cafe. My tea shop is just down the road."])
      expect(await read(q),q).toBeUndefined();
  } finally {f.store.close()}
});

test("a wish, a question or someone else's location cannot establish a small win",()=>{
  const rule=parseSupport(cheer,"wren")!;
  for(const q of ["Small win at my tea shop would be nice.","A little win at his tea shop.",
    "A small win at my tea shop tomorrow.","A win at work?","Small win at my shop. No cheering today."])
    expect(supportMatch(rule,q,responseTurn(q,undefined,"wren"),[],"wren"),q).toBe(0);
});

test("a named place is relevant to a hard day only on a complete report from the owner",()=>{
  const rule=parseSupport("When I'm upset at work, please listen first.","wren")!;
  for(const [q,applies] of [
    ["I'm having a rough day at work.",true],["I had a bad day at work today.",true],
    ["My friend had a rough day at work.",false],["I'm having a rough day at school.",false],
    ["I had a bad day at work last Thursday.",false],["It was a hard day. My friend is at work.",false],
  ] as const) {
    expect(supportMatch(rule,q,responseTurn(q,undefined,"wren"),[],"wren")>0,q).toBe(applies);
    expect(currentSupportConditions(q,"wren")?.map(supportScope).includes(supportScope(rule)),q).toBe(applies);
  }
});

test("feedback on writing stays separate from groups, schedules and mixed requests",()=>{
  const rule=parseSupport("When I ask for feedback on my writing, be gentle.","wren")!;
  for(const [q,writing] of [
    ["Please review my writing.",true],["What do you think of my writing?",true],
    ["Please review my writing schedule.",false],["Please review my sketch and my writing.",false],
    ["What do you think of my writing group?",false],
  ] as const){
    expect(supportMatch(rule,q,responseTurn(q,undefined,"wren"),[],"wren")>0,q).toBe(writing);
    expect(currentSupportConditions(q,"wren")?.map(supportScope).includes(supportScope(rule)),q).toBe(writing);
  }
});

test("a direct sign-up question can identify both a project and its kind",()=>{
  const broad=parseSupport("Before I sign up for another project, question my assumptions.")!;
  const specific=parseSupport("Before I sign up for a choir project, question my assumptions.")!;
  for(const [q,choir] of [["Should I sign up for the choir project?",true],["Should I sign up for the drama project?",false]] as const) {
    const scopes=currentSupportConditions(q,"wren")?.map(supportScope);
    for(const rule of [broad,specific]) {
      const applies=rule===broad || choir;
      expect(supportMatch(rule,q,responseTurn(q,undefined,"wren"),[],"wren")>0,q).toBe(applies);
      expect(scopes?.includes(supportScope(rule)),q).toBe(applies);
    }
  }
});

test("a single immediate antecedent can limit a broader request after retention",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(...prior:string[])=>(await f.state("I'm angry with him.",at(9),{
      ...owner,recent_context:prior.map(content=>({role:"user",content})),
    })).response.preference?.source.event_id;
    f.seed("wide",at(1),"When I'm angry, please listen first.",episode);
    f.seed("specific",at(2),"When I'm angry with Jun, please listen first.",episode);
    const subject="I just spoke to Jun.";
    expect(await read(subject)).toBe("specific");
    f.event("stop","I withdraw my request for listening when I'm angry with Jun.",at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    f.remove("specific");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(await read(subject)).toBeUndefined();
    expect(await read()).toBe("wide");
    expect(await read(subject,"I met Pat.")).toBe("wide");
    expect(await read("I met Jun and Pat.")).toBe("wide");
    f.remove("stop");
    expect(await read(subject)).toBe("wide");
  } finally {f.store.close()}
});

test("an overlapping occasion alone cannot settle a conflict or retire another action",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async()=>(await f.state("I'm nervous.",at(9),owner)).response.preference?.source.event_id;
    f.seed("listen",at(1),listen,episode);
    f.seed("advice",at(2),"When I'm nervous, give me advice.",episode);
    expect(await read()).toBeUndefined();
    f.remove("advice");
    expect(await read()).toBe("listen");
    f.event("stop","I withdraw my request for advice when I'm nervous.",at(3));
    await f.worker.runOnce();
    expect(await read()).toBe("listen");
  } finally {f.store.close()}
});

test("a crowded set of aliases withholds the preference before a later veto could be lost",async()=>{
  const f=companionFixture();
  try {
    const q="I'm worried about my volunteer computer project.";
    f.seed("wide",at(1),listen,episode);
    expect((await f.state("I'm worried about my laptop.",at(9),owner)).response.preference?.style).toBe("listen");
    expect(currentSupportConditions(q,"wren")).toBeUndefined();
    expect((await f.state(q,at(9),owner)).response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("only the named exercise can request a step, hint or solution",()=>{
  for(const action of ["give me advice","give me one small hint","give me the solution"]) {
    const rule=parseSupport("When I'm stuck on a riddle, "+action+".","wren")!;
    for(const [query,applies] of [
      ["I'm stuck on a riddle about a tiger.",true],["I'm stuck on a logic riddle.",true],
      ["I'm stuck on a riddle about my sister.",false],["I'm stuck on a riddle book.",false],
      ["I'm stuck on a friend's riddle.",false],["I'm stuck on a book of riddles.",false],
      ["I'm stuck. My friend has a riddle.",false],
    ] as const) {
      expect(supportMatch(rule,query,responseTurn(query),[],"wren")>0,query).toBe(applies);
      expect(currentSupportConditions(query,"wren")?.map(supportScope).includes(supportScope(rule)),query).toBe(applies);
    }
  }
});

test("a location, a different subject or a word inside a longer name cannot invite a topic question",()=>{
  const rule=parseSupport("Whenever I mention my garden, ask me a question.","wren")!;
  for(const [q,applies] of [
    ["I want to talk about my garden.",true],["I am proud of my garden today.",true],["I'm worried about the garden.",true],
    ["I'm worried about my garden gate.",false],["I am proud of my rooftop garden.",false],
    ["I lost my amber scarf at the garden with Hal. A child returned it in April.",false],
    ["I wanted a rooftop garden. I miss my aunt. I keep the spare keys inside the drum.",false],
    ["I'm glad she's no longer hurting. I wish she'd call to ask about the garden.",false],
  ] as const) {
    expect(supportMatch(rule,q,responseTurn(q),[],"wren")>0,q).toBe(applies);
    expect(currentSupportConditions(q,"wren")?.map(supportScope).includes(supportScope(rule)),q).toBe(applies);
  }
});
