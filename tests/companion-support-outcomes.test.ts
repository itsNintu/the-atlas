import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const prefs={predicate:"support_preference"};
const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const examples=[
  ["Whenever I get invited back for a third interview, please keep things understated.","restrained",[
    "The recruiter asked me back for a third interview next week!",
    "I've been called back for a third interview.", "I got a third interview!",
  ],[
    "They invited me back for a second interview.", "The recruiter called my husband back for a third interview.",
    "I hope I get a third interview.", "They asked me back for a third interview if the funding comes through.",
    "They may want me back for a third interview.", "I'm interviewing the third candidate.",
  ]],
  ["Please cheer me on whenever I sell one of my drawings.","celebrate",[
    "A customer purchased my drawing of the lighthouse!", "I sold one of my drawings today!",
    "Somebody bought one of my drawings!", "I sold my first drawing and I am thrilled!",
  ],[
    "Someone asked to buy my drawing.", "Someone bought my drawing board.",
    "I purchased my sister's drawing.", "A customer bought my friend's drawing.",
    "A customer bought my painting.", "Someone bought my drawing to settle a debt.",
    "Someone bought my drawing! They returned it.", "I put my drawings on sale.",
    "Someone bought my drawing of a horse to cover expenses.",
  ]],
  ["I'm glad to tell you about my promotions, but I prefer an understated reaction each time.","restrained",[
    "They promoted me to shift supervisor!", "I've been promoted at work!", "I just got a promotion!",
    "I got promoted to team lead. I couldn't be happier!",
  ],[
    "My friend got a promotion!", "I got a promotion application form.", "I was up for a promotion.",
    "I got promoted to the next round of the tournament.", "My team was promoted.",
    "I got a promotion code in the mail.", "I got a promotion code and I'm delighted!", "I've been promoted in a game.",
    "I was promoted to head chef yesterday.", "They promoted me. I'm not sure I want it.",
  ]],
  ["A personal record in running means a lot to me. Whenever I set one, please hype me up.","celebrate",[
    "I beat my personal best in running!", "I took three seconds off my fastest run!",
    "I set a new personal record in running today!", "I set a new personal best in running. I'm proud of myself!",
  ],[
    "I finished three seconds off my fastest run.", "I set a new personal best in swimming.",
    "I set a record in the group run.", "I'm proud of beating my practice target for running.",
    "I break my personal record in running.", "I was very close to my personal best in running.", "My roommate beat my personal record in running.",
  ]],
] as const;

for (const [source,style,reports,foils] of examples) {
  test("a standing response is limited to the reported achievement for "+source,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("request",at(1),source,prefs);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(q:string,extra={})=>f.recall(q,at(4),{...owner,...extra});
      for (const q of reports) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{event_id:"request",role:"user"}});
        const instruction=atlasTurnInstructions(p as AtlasPacket);
        expect(instruction,q).toContain(style==="restrained"?"understated":"Share their pleasure");
        expect(p.agent_context!+instruction).not.toContain(source);
      }
      const q=reports[0];
      for (const other of [...foils,...examples.flatMap(([s,,yes])=>s===source?[]:[yes[0]]),
          "I won a medal!",q+" Please don't celebrate.",q+" I wish I hadn't.",q+" They withdrew the offer.",
          q+" Actually, it didn't happen.",q+" Please draft a reply.",q+" I'm nervous about it.",
          q.replace(/!$/,"?"),"I wrote, “"+q+"”","Off the record. "+q]) {
        const p=await read(other);
        expect(p.companion?.response.preference,other).toBeUndefined();
        expect(p.agent_context,other).not.toContain("Standing preference");
      }
      for (const restricted of [{withhold_history:true},{companion_details:false},
          {unverified_speaker:true,conversation_scope:"thread"},{token_budget:0}])
        expect((await read(q,restricted)).agent_context??"").not.toContain("Standing preference");
      f.remove("request");
      expect((await read(q)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
}

test("an unsupported subject or condition cannot turn into a general celebration",()=>{
  for(const source of [
    "When she gets promoted, please cheer.", "When I almost get promoted, cheer.",
    "Before I get promoted, celebrate with me.", "When I tell you I got promoted to staff engineer, cheer for me.",
    "When I tell you I sold my painting of the lake, cheer for me.",
    "When I tell you I sold my first sketch, please cheer.",
    "Whenever I tell you I got a second interview and I am excited, please cheer for me.",
    "If I sell my sister's paintings, please cheer.", "Whenever I sell all my prints, celebrate with me.",
    "I might sell my work. When I sell one, cheer me on.",
    "A personal record in cycling means a lot to her. Whenever I set one, cheer me on.",
    "When I beat my record for the long jump, celebrate with me.",
    "Every time I get a second interview, please cheer. Do that for my brother too.",
    "When I get promoted, please send a message to the team.", "Please cheer if I get promoted tonight.",
    "My friend said “When I get promoted, cheer for me.”",
  ]) expect(parseSupport(source),source).toBeUndefined();
});

test("only the same interview round, activity or kind of work can satisfy the condition",()=>{
  const reports=[
    ["get asked back for a final interview","They invited me back for the final interview."],
    ["get a follow-up interview","I landed a follow up interview."],
    ["tell you I got a second interview","The company called me back for a second interview tomorrow."],
    ["tell you I've been promoted","I earned a promotion."],
    ["break my personal record in cycling","I cut a minute off my fastest bike ride."],
    ["set a personal record in rowing","I broke my personal best in rowing."],
    ["tell you I've beaten my personal record in running","I set a new personal best in running."],
    ["sell my sketches","A collector purchased my sketch."],
    ["sell my watercolours","I sold one of my watercolors."],
    ["tell you I sold one of my paintings","Somebody purchased my painting."],
  ].map(([condition,report])=>({condition,report,turn:responseTurn(report)}));
  for (const target of reports) {
    const rule=parseSupport("Whenever I "+target.condition+", cheer me on.");
    expect(rule,target.condition).toBeDefined();
    for (const {report,turn} of reports)
      expect(supportMatch(rule!,report,turn),target.condition+" / "+report).toBe(report===target.report?3:0);
  }
});

const broad="Whenever I share good news, celebrate with me.";
test("a general celebration still needs a positive report",()=>{
  const rule=parseSupport(broad)!;
  const match=(q:string)=>supportMatch(rule,q,responseTurn(q));
  for(const q of ["Somebody bought my bicycle.","Someone bought my sister's painting.",
      "Someone bought a scarf for my mother.","I sold my first car to cover expenses.",
      "I got promoted?", "I got promoted. I wish I hadn't.", "I got promoted but I really hate it.",
      "I got promoted last year.", "I got promoted. The promotion was revoked.", "I got a promotion code.",
      "I got promoted but the new shift is awful.", "I got promoted. I don't know how I feel about it."])
    expect(match(q),q).toBe(0);
  for(const q of ["I won an award!", "We sold out of tickets!", ...examples.map(([, ,yes])=>yes[0])])
    expect(match(q),q).toBe(2);
});

test("a retained withdrawal still limits a broad cheer when its narrower source is gone",async()=>{
  const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
  try {
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    const query="I shaved two seconds off my fastest swim!";
    f.seed("all",at(1),broad,prefs);
    f.seed("specific",at(2),"When I beat my personal best in swimming, please cheer.",prefs);
    expect(await read(query)).toBe("specific");
    expect(await read(query+" I am thrilled!")).toBe("specific");
    f.event("retire","I take back my request for cheering when I set a personal record in the pool.",at(3));
    expect(await f.worker.runOnce()).toBe(true);
    expect(await read(query)).toBeUndefined();
    f.remove("specific");
    f.store.run("UPDATE memory_events SET accepted_at='2001-02-03T00:00:00.000Z'");
    f.memory.retain();
    expect(await read(query)).toBeUndefined();
    expect(await read(query+" I am thrilled!")).toBeUndefined();
    expect(await read("I took a minute off my fastest run!")).toBe("all");
    f.remove("retire");
    expect(await read(query)).toBe("all");
  } finally {f.store.close()}
});

for (const [style,action] of [["celebrate","cheer for me"],["restrained","keep things understated"]] as const) {
  test("paperwork or a coupon cannot reactivate a general "+style+" preference",async()=>{
    const f=companionFixture();
    try {
      const source="Whenever I share good news, "+action+".";
      const rule=parseSupport(source)!;
      f.seed("general",at(1),source,prefs);
      for (const q of ["I won a promotion code!", "I got the job posting by email.",
          "I got the job description.", "I won an award application form.", "I just got the job requirements."]) {
        expect(supportMatch(rule,q,responseTurn(q)),q).toBe(0);
        const p=await f.recall(q,at(6),owner);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(p.agent_context,q).not.toContain("Standing preference");
      }
      for (const q of ["I won a prize!", "I got the job!", "I got a promotion code and I'm delighted!"])
        expect((await f.state(q,at(6),owner)).response.preference?.style,q).toBe(style);
    } finally { f.store.close() }
  });
}
