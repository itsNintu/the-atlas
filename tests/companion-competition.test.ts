import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const general="Whenever I share good news, keep it understated.";
const competition="Please keep things low-key when I win a competition.";
const tournament="When I tell you I've won a tournament, keep it understated.";
const contest="Whenever I win a contest, please cheer me on.";
const wins=[
  ["I won my first painting competition!",competition],
  ["Guess what? I've just won the chess tournament!",tournament],
  ["I won the local spelling contest today!",contest],
] as const;

test("a competition includes a contest or tournament, while a narrower request keeps the kind of event",()=>{
  for (const [,source] of wins) {
    const rule=parseSupport(source,"wren");
    expect(rule,source).toBeDefined();
    for (const [q,target] of wins) {
      const applies=source===competition || source===target;
      expect(supportMatch(rule!,q,responseTurn(q),[],"wren"),q).toBe(applies?3:0);
      expect(currentSupportConditions(q,"wren")?.map(supportScope).includes(supportScope(rule!)),q).toBe(applies);
    }
  }
  for (const subject of ["we win a competition","I nearly win a competition","I hope to win a competition",
      "I win my first contest","I win a chess tournament","I win a contest for my friend",
      "I win the tournament tomorrow","I enter a contest","I win a place in a contest"]) {
    expect(parseSupport("When "+subject+", please cheer me on."),subject).toBeUndefined();
  }
});

test("an excited opening requires one complete result with a current owner and a surviving source",async()=>{
  const f=companionFixture();
  try {
    const {decision,e}=f.seed("wins",at(2),competition,episode);
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBe(false);
    const read=(q:string,extra={})=>f.recall(q,at(5),{...owner,...extra});
    const announcement=wins[1][0];
    for (const q of [...wins.map(([q])=>q),"I won the badminton tournament! I'm thrilled!",
      "Guess what, I finally won a baking contest!", "I won another competition.",
      "I won the talent contest at the school fair!", "Guess what! I won my first tennis tournament."]) {
      const p=await read(q);
      expect(p.companion?.response.preference,q).toMatchObject({style:"restrained",source:{event_id:"wins",role:"user"}});
      const guide=atlasTurnInstructions(p as AtlasPacket);
      expect(guide).toContain("understated");
      expect(guide+p.agent_context).not.toContain(competition);
    }
    for (const q of ["I finished my tennis tournament.","I came second in the contest.","I won a medal at the tournament.",
        "I won my first match at the tournament.","I won a ticket to the competition.","I won the tournament entry fee.",
        "I won my race.","I won a round of the contest.","I won a prize in the competition.",
        "Guess what? I almost won the tournament.", "Guess what? We won a tournament!",
        "Guess what? My partner won the competition!", "I hear I won the contest.", "I'll win the competition.",
        "I won a contest when I was little.","I won the competition last year.","I won the chess tournament?",
        "Guess what? I won the tournament?", "Did you hear? I won the tournament!",
        "I won the tournament if the result holds.", "I said, “"+announcement+"”", "Translate this. "+announcement,
        announcement+" Please cheer for me this time!",announcement+" They disqualified me.",
        announcement+" I'm actually really upset.",announcement+" Can you help me write a speech?"]) {
      const p=await read(q);
      expect(p.companion?.response.preference,q).toBeUndefined();
      expect(p.agent_context,q).not.toContain("Standing preference");
    }
    for (const extra of [{withhold_history:true},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
      {reply_style:"task"},{token_budget:1},{valid_at:at(1)},{recorded_at:"2000-01-01T00:00:00.000Z"},
      {recent_context:[{role:"user",content:"We are practicing a scene."}]},
      {recent_context:[{role:"assistant",content:"Translate the next sentence."}]}])
      expect((await read(announcement,extra)).agent_context??"",JSON.stringify(extra)).not.toContain("Standing preference");
    f.remove("wins");
    expect((await read(announcement)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close();}
});

test("a current limit or qualifier on a competition win also rules out a broad quiet response",()=>{
  const rule=parseSupport(general)!;
  for (const q of ["I won the contest last year.", "I won the competition entry fee.", "I won the tournament, but I was disqualified.",
    "Guess what, I won a tournament! Make a big fuss today!", "Guess what! I won a contest last year!",
    "Guess what! I won a tournament! It never happened.",
    "I won the competition. Make a big fuss today!", "Guess what? I won the competition! For once I'd like a big cheer."])
    expect(supportMatch(rule,q,responseTurn(q)),q).toBe(0);
});

test("a tournament withdrawal can limit the same response for competition wins and broader good news",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]};}});
  try {
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    const query=wins[1][0];
    f.seed("all",at(1),general,episode);
    f.seed("competitions",at(2),competition,episode);
    f.seed("tournaments",at(3),tournament,episode);
    expect(await read(query)).toBe("tournaments");
    f.event("cheer","I withdraw my request for a cheer when I win a tournament.",at(4));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(query)).toBe("tournaments");
    f.event("quiet","I withdraw my request for a quiet response when I win a tournament.",at(5));
    expect(await read(query)).toBe("tournaments");
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(query)).toBeUndefined();
    f.remove("tournaments");
    f.store.run("UPDATE memory_events SET accepted_at='2001-03-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='quiet'").content).toBeNull();
    expect(await read(query)).toBeUndefined();
    expect(await read("I won the tournament!")).toBeUndefined();
    expect(await read(wins[2][0])).toBe("competitions");
    expect(await read("I won a medal!")).toBe("all");
    f.remove("competitions");
    expect(await read(query)).toBeUndefined();
    f.remove("quiet");
    expect(await read(query)).toBe("all");
  } finally {f.store.close();}
});

test("a conflicting tournament request cannot be settled by a one-turn instruction or an older broad style",async()=>{
  const f=companionFixture();
  try {
    const query=wins[1][0];
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    f.seed("broad",at(1),general,episode);
    f.seed("quiet",at(2),tournament,episode);
    f.seed("loud",at(3),"When I win a tournament, cheer me on.",episode);
    expect(await read(query)).toBeUndefined();
    expect(await read(query+" Give me a big cheer today!")).toBeUndefined();
    expect(await read(query)).toBeUndefined();
    expect(await read("I won a medal at the tournament.")).toBe("broad");
    f.remove("loud");
    expect(await read(query)).toBe("quiet");
  } finally {f.store.close();}
});

test("rehearsing a win cannot activate a celebration or a question about the achievement",async()=>{
  for (const action of ["cheer me on","ask me what I'm most proud of","keep it low-key"]) {
    const f=companionFixture();
    try {
      f.seed("preference",at(1),"When I share good news, "+action+".",episode);
      for (const q of ["I won the tournament.",wins[1][0]]) {
        const read=async(recent_context?:unknown[])=>(await f.state(q,at(4),{...owner,recent_context})).response.preference;
        expect((await read())?.source.event_id).toBe("preference");
        expect(await read([{role:"user",content:"Let's run through the script."}])).toBeUndefined();
        expect(await read([{role:"assistant",content:"Repeat after me."}])).toBeUndefined();
      }
    } finally {f.store.close();}
  }
});

for (const [standing,removed,report,other] of [
  ["I share good news about a tournament","I win a competition","I won the tournament!","I won a medal at the tournament!"],
  ["I win a competition","I share good news about a tournament","I won the tournament!","I won the contest!"],
  ["I win a competition","I share good news about a tournament","I won my first chess tournament!","I won the painting contest!"],
  ["I win a competition","I share good news about a contest","I won a regional talent contest!","I won the chess tournament!"],
  ["I win a tournament","I share good news about a chess tournament","I won a chess tournament!","I won a tennis tournament!"],
  ["I win a competition","I share good news about a chess tournament","I won my first chess tournament!","I won my first tennis tournament!"],
  ["I win a tournament","I share good news about a chess tournament","I won the regional chess tournament!","I won the regional tournament!"],
  ["I win a competition","I share good news about my first chess tournament","I won my first chess tournament!","I won the regional chess tournament!"],
  ["I share good news","I share good news about a table tennis tournament","I won my very first state table tennis tournament!","I won my first state tennis tournament!"],
  ["I win a competition","I share good news about a painting contest","I won the annual painting contest at the school fair!","I won the annual painting competition!"],
  ["I share good news about a painting contest","I win a contest","I won the painting contest!","Good news from the painting contest!"],
] as const) {
  test("“"+report+"” respects a withdrawal for “"+removed+"” overlapping “"+standing+"”",async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]};}});
    try {
      const request="When "+standing+", keep things understated.";
      const stop="I withdraw my request for a quiet response when "+removed+".";
      const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
      const ask=async(expected?:string)=>{
        for (const q of [report,"Guess what? "+report]) expect(await read(q),q).toBe(expected);
        expect(await read(other),other).toBe("request");
      };
      f.seed("request",at(1),request,episode);
      await ask("request");
      f.event("other-action","I withdraw my request for a cheer when "+removed+".",at(2));
      expect(await f.worker.runOnce()).toBe(true);
      const cancel=f.event("stop",stop,at(3));
      await ask("request");
      expect(await f.worker.runOnce()).toBe(true);
      await ask();
      f.memory.reprocess(f.actor,"wren",cancel.job_id!,1,"review");
      await ask();
      expect(await f.worker.runOnce()).toBe(true);
      f.store.run("UPDATE memory_events SET accepted_at='2001-03-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      await ask();
      f.remove("stop");
      await ask("request");
    } finally {f.store.close();}
  });
}

test("a refusal about competitions reaches named tournaments without broadening positive matches",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]};}});
  try {
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    const query="Guess what? I won my first chess tournament!";
    f.seed("news",at(1),"When I share good news about a competition, keep things understated.",episode);
    f.seed("sport",at(2),"When I share good news about a tournament, keep things understated.",episode);
    f.seed("field",at(3),"When I share good news about a chess tournament, keep things understated.",episode);
    expect(await read("I won a chess tournament!")).toBe("field");
    expect(await read(query)).toBeUndefined();
    f.seed("winner",at(4),tournament,episode);
    expect(await read(query)).toBe("winner");
    f.event("different","I withdraw my request for a quiet response when I share good news about a tennis tournament.",at(5));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(query)).toBe("winner");
    f.event("competitions","I withdraw my request for a quiet response when I share good news about a competition.",at(6));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(query)).toBeUndefined();
    expect(await read("I won a medal at the tournament!")).toBe("sport");
    f.remove("competitions");
    expect(await read(query)).toBe("winner");
  } finally {f.store.close();}
});

test("a private episode without a retained marker can still veto its named event",async()=>{
  const f=companionFixture();
  try {
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    const query="I won a chess tournament!";
    f.seed("all",at(1),competition,episode);
    f.seed("other",at(2),"I withdraw my request for a cheer when I share good news about a tournament.",episode);
    expect(await read(query)).toBe("all");
    f.seed("stop",at(3),"I withdraw my request for a quiet response when I share good news about a tournament.",episode);
    f.store.run("DELETE FROM memory_preference_sources WHERE event_pk IN (SELECT id FROM memory_events WHERE event_id='stop')");
    expect(await read(query)).toBeUndefined();
    expect(await read("Guess what? "+query)).toBeUndefined();
    expect(await read("I won the school spelling contest!")).toBe("all");
    f.remove("stop");
    expect(await read(query)).toBe("all");
  } finally {f.store.close();}
});

test("a private withdrawal keeps the whole activity and event kind across qualifiers",async()=>{
  const f=companionFixture();
  try {
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    const query="Guess what? I've just won my first local table tennis tournament!";
    f.seed("all",at(1),general,episode);
    f.seed("tennis",at(2),"I withdraw my request for a quiet response when I share good news about a tennis tournament.",episode);
    expect(await read(query)).toBe("all");
    f.seed("table",at(3),"I withdraw my request for a quiet response when I share good news about a table tennis tournament.",episode);
    f.store.run("DELETE FROM memory_preference_sources WHERE event_pk IN (SELECT id FROM memory_events WHERE event_id IN ('table','tennis'))");
    expect(await read(query)).toBeUndefined();
    for (const other of ["I won a table tennis contest!","I won the local tournament!",
        "I won a match at the local table tennis tournament!", "I won a medal at the tournament!"])
      expect(await read(other),other).toBe("all");
    f.remove("table");
    expect(await read(query)).toBe("all");
    expect(await read("I won my first local tennis tournament!")).toBeUndefined();
  } finally {f.store.close();}
});
