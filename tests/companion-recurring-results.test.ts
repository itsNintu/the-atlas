import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const examples=[
  {
    source:"Every time I finish a blanket, please celebrate with me!",
    withdraw:"I take back my request for cheering when I tell you I've completed a blanket.",
    style:"celebrate",
    reports:["I put the final stitch in my knitted blanket. It's finished!",
      "I finished another blanket!", "I've completed my first blanket. I'm thrilled!", "I completed the blanket!"],
    controls:["I finished cutting the wool for my blanket.", "I completed the last row of my blanket.",
      "I finished my blanket pattern.", "I put the first stitch in my blanket.",
      "I put the last stitch in my sister's blanket.", "My neighbor finished my blanket.",
      "I finished my blanket yesterday.", "I finished my scarf!", "I'm about to finish my blanket.",
      "I put the last stitch in my blanket. The binding is still undone."],
  },
  {
    source:"Please don't make a fuss when I tell you I won a prize. A quiet acknowledgement is how I'd like you to respond every time.",
    withdraw:"I withdraw my request for a quiet response when I win a prize.",
    style:"restrained",
    reports:["I won a prize for my jam at the county fair!", "I finally won my first prize!",
      "I've won a prize for my painting.", "I won a prize at the festival!"],
    controls:["I won a prize application.", "I got a prize entry form.", "I was nominated for the prize.",
      "I won a medal for my painting.", "We won a prize.", "I awarded a prize.",
      "I gave my nephew a prize.", "My team won a prize!", "I won a prize for my neighbor.",
      "I won a prize for my sister's painting.", "I won a prize at work at the fair.",
      "I won a prize last week.", "I won a prize. They took it back."],
  },
  {
    source:"When I share good news about a race, please keep it low-key.",
    withdraw:"I withdraw my request for a quiet response when I share good news from a race.",
    style:"restrained",
    reports:["Good news from the race. I beat my previous best time by a second!",
      "Good news from the race! I beat my best time by a whole second.",
      "Good news from the race! I've just beaten my best time."],
    controls:["Good news from the race! My friend beat my best time.",
      "Good news from the race! I matched my best time.", "Good news from the race! I nearly beat my best time.",
      "Good news from the club! I beat my best time at the race.",
      "Good news from the race. I beat my best time last year.",
      "Good news from the race. I beat my best time by mistake.",
      "Good news from the pool. I won a prize! The race is tomorrow."],
  },
  {
    source:"Whenever I beat my own rowing record, give me a big cheer.",
    withdraw:"I withdraw my request for a cheer when I set a personal best in rowing.",
    style:"celebrate",
    reports:["New personal best in rowing! I rowed 500m three seconds faster than ever.",
      "I broke my own rowing record!", "I've just beaten my personal best in rowing.",
      "I rowed a mile a minute faster than ever before."],
    controls:["I beat my own running record.", "I broke our rowing record.", "I broke his rowing record.",
      "I matched my own rowing record.", "My teammate broke my rowing record.",
      "I rowed 500m two seconds faster than last week.", "I rowed her boat faster than ever.",
      "New personal best in rowing!", "New personal best in rowing! My dad rowed a mile faster than ever.",
      "New personal best in rowing! I ran a mile two seconds faster than ever.",
      "New personal best in running! I rowed 500m a minute faster than ever.",
      "I set my rowing record years ago.", "I almost broke my own rowing record."],
  },
] as const;

for (const {source,withdraw,style,reports,controls} of examples) {
  test("only the owner’s complete, current result can activate a recurring response — "+source,async()=>{
    const f=companionFixture();
    try {
      const read=(query:string,extra={})=>f.recall(query,at(8),{...owner,...extra});
      const rule=parseSupport(source,"wren");
      expect(rule).toMatchObject({trigger:"good_news",style});
      const stop=parseSupport(withdraw,"wren");
      expect(stop).toMatchObject({withdrawn:true,withdraws:style});
      expect(supportScope(stop!)).toBe(supportScope(rule!));
      const {decision,e}=f.seed("source",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBe(false);
      for (const q of reports) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"source",role:"user"}});
        expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule!));
        expect(atlasTurnInstructions(p as AtlasPacket)).toContain(style==="celebrate"?"Share their pleasure":"understated");
        expect(p.agent_context).not.toContain(source);
      }
      const current=reports[0];
      for (const q of [...controls, ...examples.filter(x=>x.source!==source).map(x=>x.reports[0]),
          "She said “"+current+"”","Please repeat this. "+current, current+" Please just listen.",
          current+" Actually, I made that up.",current+" I regret it.",current+" No cheering today."])
        expect((await read(q)).companion?.response.preference,q).toBeUndefined();
      for (const extra of [{companion_details:false},{withhold_history:true},{reply_style:"task"},
          {unverified_speaker:true,conversation_scope:"thread"},{recent_context:[{role:"assistant",content:"Repeat after me."}]}])
        expect((await read(current,extra)).companion?.response.preference).toBeUndefined();
      f.remove("source");
      expect((await read(current)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  test("a narrow withdrawal still limits the broad response after raw expiry — "+source,async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const read=async(q:string)=>(await f.state(q,at(9),owner)).response.preference?.source.event_id;
      const action=style==="celebrate"?"celebrate with me":"keep it understated";
      f.seed("broad",at(1),"When I share good news, "+action+".",episode);
      f.seed("specific",at(2),source,episode);
      for (const q of reports) expect(await read(q),q).toBe("specific");
      f.event("withdraw",withdraw,at(3));
      expect(await f.worker.runOnce()).toBe(true);
      for (const q of reports) expect(await read(q),q).toBeUndefined();
      f.remove("specific");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='withdraw'").content).toBeNull();
      for (const q of reports) expect(await read(q),q).toBeUndefined();
      expect(await read("I graduated!")).toBe("broad");
      f.remove("withdraw");
      for (const q of reports) expect(await read(q),q).toBe("broad");
    } finally {f.store.close()}
  });
}

test("only a complete, recurring personal condition may authorize the response",()=>{
  expect(parseSupport("When I show you my quilt, celebrate with me.")?.trigger).toBe("feedback");
  expect(parseSupport("When I share my swimming record, please be direct.")?.trigger).toBe("feedback");
  expect(parseSupport("When I tell you about my own cycling record, please listen.")?.trigger).toBe("topic");
  for (const source of [
    "Before I finish a scarf, always cheer.", "Whenever we finish a quilt, celebrate with me.",
    "When I finish this quilt, celebrate with me.", "When I finish a baby blanket, cheer for me.",
    "When I finish a dress for my daughter, please cheer.",
    "When I win a prize for my painting, please cheer.", "When my friend wins an award, please cheer.",
    "I won a prize. Keep it understated.", "Whenever I nearly win a prize, cheer.",
    "When I win a trophy, keep it quiet. A big cheer is how I want you to respond every time.",
    "When I win an award, cheer. A quiet reaction is how I'd like you to respond every time.",
    "When I win a prize, keep it understated. A quiet response is what my husband wants each time.",
    "When I beat the swimming record, cheer.", "Whenever I beat her cycling record, cheer.",
    "When I beat my own rowing record for the 500m, please cheer.", "When I break my friend's swimming record, cheer.",
  ]) expect(parseSupport(source,"wren"),source).toBeUndefined();
});

test("a past result or progress on a part cannot fall back to a general cheer",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.style;
    f.seed("broad",at(1),"Whenever I share good news, please cheer.",episode);
    f.event("withdraw","I withdraw my request for a cheer whenever I finish a quilt.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    for (const q of ["I completed my quilt.", "I completed my quilt last week.", "I completed a quilt pattern.",
        "I completed the first square of my quilt.", "I completed a patchwork quilt repair for her.",
        "I completed my blanket yesterday.", "I completed the last row of my sweater.",
        "I completed my blanket's first row.", "I completed the binding on the quilt."])
      expect(await read(q),q).toBeUndefined();
    expect(await read("I completed my first blanket!")).toBe("celebrate");
    expect(await read("I completed my dress rehearsal!")).toBe("celebrate");
  } finally {f.store.close()}
});

test("the exact kind of work, award or sport stays with the result",()=>{
  const pairs=[
    ["finish a quilt","I've put the last stitch in my patchwork quilt. It's done!"],
    ["complete a scarf","I've finished my first scarf!"],
    ["win a prize","I won a prize for my marmalade at the local fair!"],
    ["win an award","I won the award for my photograph."],
    ["win a medal","I finally won a medal!"],
    ["beat my own swimming record","New personal best in the pool! I swam four lengths three seconds faster than ever before."],
    ["break my own running record","I ran the 5k five seconds faster than ever."],
    ["beat my own cycling record","I cycled a lap a second faster than ever."],
  ].map(([body,query])=>({body,query,turn:responseTurn(query,undefined,"wren")}));
  for (const {body,query} of pairs) {
    const rule=parseSupport("Whenever I "+body+", cheer me on.","wren");
    expect(rule,body).toBeDefined();
    for (const other of pairs) {
      const same=other.query===query;
      expect(supportMatch(rule!,other.query,other.turn,[],"wren"),body+" / "+other.query).toBe(same?3:0);
      expect(currentSupportConditions(other.query,"wren")?.map(supportScope).includes(supportScope(rule!))).toBe(same);
    }
  }
});
