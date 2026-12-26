import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const examples=[
  {
    source:"Whenever I set a new personal record, cheer me on. Even when I only improve on it by two seconds.",
    withdraw:"I take back my request for a cheer when I tell you about a personal best.",
    style:"celebrate",guide:"Share their pleasure",
    reports:["A new personal record for me in the 800m! I knocked a second off my time.",
      "I beat my personal best in rowing! I took five seconds off my previous time.",
      "That's a new personal best for me in cycling!", "I set a new personal best. I'm thrilled!"],
    controls:["New personal record for my brother in the 800m.", "My partner beat my personal record.",
      "I missed my personal best by a second.", "I cut two seconds off my time.", "New personal record for me?",
      "New personal best for me yesterday!", "A personal best for me. I had the wrong time.",
      "A new personal record for me in the 800m. My brother shaved a minute off his time."],
  },
  {
    source:"Please make a big fuss whenever I tell you I won a match, would you? I'd like us to celebrate even the practice matches.",
    withdraw:"I withdraw my request for cheering when I win a match.",
    style:"celebrate",guide:"Share their pleasure",
    reports:["I won the match at the tennis club. It went to three sets!",
      "I won my chess match!", "I've just won another match at the club.",
      "I won my first match today. I'm so proud of myself!"],
    controls:["I won a ticket to the chess match.", "We won a match.", "He won my match.",
      "I played a tennis match.", "I almost won the match.", "I won a round of the match.",
      "I won a match at the club last year.", "I won my match. They changed the result.",
      "I won the match at the park but my opponent was disqualified.", "I won the match video."],
  },
  {
    source:"When I share a little win at the running club, a quiet acknowledgement from you is enough. I prefer to keep those wins understated.",
    withdraw:"I withdraw my request for a quiet response when I share a small win at the running club.",
    style:"restrained",guide:"understated",
    reports:["A little win at the running club today. I finally made it past the first round!",
      "Small win at the running club. I kept the pace for fifteen minutes!",
      "Small win at the running club! I won an award.", "A win at the running club!",
      "Good news from the running club. I won the race!",
      "Good news from the running club! I got the spot I wanted in the relay."],
    controls:["A small win at the running club. My cousin won the race.",
      "A win at the running club. I nearly won my first race.", "Small win at the running club. It wasn't mine.",
      "Small win at the running club. I got a promotion code.", "A little win at the book club.", "I visited the running club. I won my race at the park.",
      "Good news from the running club. My teammate won!", "Small win at the running club. I lost after all.",
      "Small win at the running club! I got a rejection.", "Small win at the running club. I got the sack.",
      "Small win at the running club. I won my match at the rowing club."],
  },
] as const;

for (const {source,style,reports,controls,guide,withdraw} of examples) {
  test("a personal result can select a recurring response with a compatible explanation — "+source,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("request",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e),source).toBe(true);
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBe(false);
      const rule=parseSupport(source,"wren")!;
      expect(rule).toMatchObject({trigger:"good_news",style});
      expect(supportScope(parseSupport(withdraw,"wren")!)).toBe(supportScope(rule));
      const read=(q:string,extra={})=>f.recall(q,at(7),{...owner,...extra});
      for (const q of reports) {
        const packet=await read(q);
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
        expect(packet.companion?.response.preference,q).toMatchObject({style,source:{role:"user",event_id:"request"}});
        expect(atlasTurnInstructions(packet as AtlasPacket),q).toContain(guide);
        expect(packet.agent_context).not.toContain(source);
      }
      const q=reports[0];
      for (const foil of [...controls,"She said “"+q+"”","Please edit this. "+q,"Off the record. "+q,
          q+" Please listen instead.",q+" I wish I hadn't.",q+" Actually, that was a lie.",q+" They disqualified me.",
          q+" Please draft an announcement.",q+" I am worried."]) {
        const packet=await read(foil);
        expect(packet.companion?.response.preference,foil).toBeUndefined();
        expect(packet.agent_context,foil).not.toContain("Standing preference");
      }
      for (const extra of [{companion_details:false},{withhold_history:true},{token_budget:1},{reply_style:"task"},
        {unverified_speaker:true,conversation_scope:"thread"},{recent_context:[{role:"user",content:"Translate the next line."}]}])
        expect((await read(q,extra)).companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
      f.remove("request");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a completed withdrawal with no new claim still limits the broader response — "+source,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
      f.seed("broad",at(1),"When I share good news, "+(style==="celebrate" ? "celebrate with me." : "keep it low-key."),episode);
      f.seed("specific",at(2),source,episode);
      for (const q of reports) expect(await read(q),q).toBe("specific");
      f.event("stop",withdraw,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      for (const q of reports) expect(await read(q),q).toBeUndefined();
      f.remove("specific");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      for (const q of reports) expect(await read(q),q).toBeUndefined();
      expect(await read("I won an award!")).toBe("broad");
      f.remove("stop");
      for (const q of reports) expect(await read(q),q).toBe("broad");
    } finally {f.store.close()}
  });
}

test("a narrowly defined outcome stays distinct from the venue and other sports",()=>{
  for (const sport of ["badminton","chess","squash","tennis"]) {
    const rule=parseSupport("When I win a "+sport+" match, please cheer for me.","wren");
    expect(rule,sport).toBeDefined();
    for (const kind of ["badminton","chess","squash","tennis",""]) {
      const q="I won my "+(kind ? kind+" ":"")+"match at the "+sport+" club!";
      const turn=responseTurn(q,undefined,"wren");
      expect(supportMatch(rule!,q,turn,[],"wren"),q).toBe(kind===sport?3:0);
      expect(currentSupportConditions(q,"wren")?.map(supportScope)?.includes(supportScope(rule!)),q).toBe(kind===sport);
    }
  }
});

test("an explanation cannot change the occasion, reverse the reaction or request another task",()=>{
  for (const text of [
    "I won a match. Please make a fuss.", "When I win my next match, celebrate with me.",
    "When I win a match for the team, cheer for me.", "When I tell you my sister has won a match, cheer.",
    "When I tell you I won the match yesterday, cheer for me.", "When I win a match, tell everyone.",
    "Before I win a match, start cheering.", "Whenever I win a match, celebrate. Even if I only win the first set.",
    "When I win a match, keep it low-key. I want us to celebrate even the friendly ones.",
    "When I share a win at the pool, a quiet acknowledgment from my coach is plenty.",
    "When I share a win at the pool, please cheer for me. I'd like to keep those wins low-key.",
    "When I share a personal best, celebrate with me. Even if I only beat it by a second and she agrees.",
    "Whenever I set a personal record, please cheer. Even if I only come close.",
    "When I win a match, cheer for me. Write a speech about it.", "She said “When I win a match, cheer.”",
    "If I win the match today, please celebrate with me.", "When I win a match, cheer for me. Don't record it.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("a match refusal follows the named sport through a venue announcement and raw expiry",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const all="Whenever I win a match, cheer for me.";
    const specific="Whenever I win badminton matches, keep it understated.";
    const other="I won a chess match at the badminton club!";
    const same=["I won my badminton match!","Small win at the club. I won a badminton match!"];
    f.seed("all",at(1),all,episode);
    f.seed("specific",at(2),specific,episode);
    expect(await read(other)).toBe("all");
    for (const q of same) expect(await read(q),q).toBe("specific");
    f.event("retire","I withdraw my request for when I tell you I've won a badminton match.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    f.remove("specific");
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    for (const q of same) expect(await read(q),q).toBeUndefined();
    expect(await read(other)).toBe("all");
    f.remove("retire");
    for (const q of same) expect(await read(q),q).toBe("all");
  } finally {f.store.close()}
});
