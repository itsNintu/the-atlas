import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed,relatedEpisode} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {possibleWithdrawal} from "../src/memory-schema.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const episode={predicate:"support_preference"};
const quiet="Whenever I complete one of my projects, please keep the celebration low-key.";
const cheer="Can we switch from quiet congratulations to a proper cheer every time I finish a project?";
const stop="I withdraw my request for a proper cheer whenever I complete a project.";
const report="I finally finished my project!";
const examples=[
  report,"Good news! I just finished another project.", "I finished that project I've been working on.",
  "I finished a project at work!", "I've just completed a project.","I finished the project. I'm really happy!",
  "I just wrapped up one of my projects.", "I completed my first project today.",
  "I finished my school project this morning and I'm thrilled.", "Good news, I completed the project!",
];

test("the speaker can ask to change the response to completing a project",async()=>{
  const f=companionFixture();
  try {
    const old=f.seed("old",at(1),quiet,episode);
    const change=f.seed("change",at(3),cheer,episode);
    expect(parseSupport(cheer)).toMatchObject({trigger:"good_news",style:"celebrate",replaces:"restrained"});
    for(const {e,decision} of [old,change]) {
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed(decision,{...e,role:"assistant",author_id:"agent:wren"})).toBe(false);
      expect(companionEpisodeAllowed({...decision,predicate:"personal_moment"},e)).toBe(false);
      expect(companionEpisodeAllowed({...decision,object:e.content.slice(0,-1)},e)).toBe(false);
    }
    expect(relatedEpisode(change.decision,{subject:"Speaker",predicate:episode.predicate,object:quiet,supports:[old.e]},change.e)).toBe(true);
    const read=(q=report,day=7,extra={})=>f.recall(q,at(day),{...owner,...extra});
    expect((await read(report,2)).companion?.response.preference).toMatchObject({style:"restrained",source:{event_id:"old"}});
    for (const q of examples) {
      const p=await read(q);
      expect(p.companion?.response.preference,q).toMatchObject({style:"celebrate",source:{event_id:"change",role:"user"}});
      expect(atlasTurnInstructions(p as AtlasPacket),q).toContain("Share their pleasure");
      expect(p.agent_context).not.toContain(cheer);
    }
    for (const q of [report+" Please just listen.",report+" No cheering today.",report+" Please keep it low-key.",
        report+" What should I do next?","I'm in immediate danger. "+report,"Off the record. "+report])
      expect((await read(q)).companion?.response.preference,q).toBeUndefined();
    for (const extra of [{withhold_history:true},{companion_details:false},{reply_style:"task"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{token_budget:1}])
      expect((await read(report,7,extra)).companion?.response.preference).toBeUndefined();
    f.remove("change");
    expect((await read()).companion?.response.preference).toMatchObject({style:"restrained",source:{event_id:"old"}});
    f.remove("old");
    expect((await read()).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("a change requires both responses and the owner's recurring event",()=>{
  const target=parseSupport(cheer);
  expect(target).toBeDefined();
  for (const s of [
      "When I finish a project, please cheer for me.",
      "Every time I tell you I've completed a project, I'd like a proper cheer.",
      "Could we please switch from an understated reaction to a big cheer whenever I finish one of my projects?",
      "Could you switch from an understated reaction to a proper cheer whenever I finish a project?",
      "Let's switch from a quiet celebration to a loud cheer each time I complete a project.",
    ]) {
    const rule=parseSupport(s);
    expect(rule?.style,s).toBe("celebrate");
    expect(supportScope(rule!),s).toBe(supportScope(target!));
  }
  expect(parseSupport("Could we switch from a proper cheer to quiet congratulations whenever I finish a project?"))
    .toMatchObject({style:"restrained",replaces:"celebrate"});
  for (const s of [
    cheer.replace("every time","before"), cheer.replace("every time I","every time we"),
    cheer.replace("I finish","my brother finishes"), cheer.replace("a project","this project"),
    cheer.replace("a project","my first project"), cheer.replace("a project","a project on time"),
    cheer.replace("a project","her project"), cheer.replace("a project","a project plan"),
    cheer.replace("a proper cheer","a quiet cheer"), cheer.replace("a proper cheer","a cheer and a hug"),
    cheer.replace("quiet congratulations","a pep talk"), cheer.replace("a proper cheer","a proper cheer for Sam"),
    cheer.replace("switch","not switch"), "When I finish this project, cheer for me.",
    "Whenever I finish a project for my sister, cheer for me.", "When I complete my homework, cheer for me.",
    "Whenever I almost complete a project, cheer for me.", "Before I finish a project, please cheer.",
    "I asked her, "+cheer,"Translate this. "+cheer,"“"+cheer+"”",cheer+" Just this once.",
    cheer+" Don't remember this.", cheer+" Never mind.",cheer+" I take it back.",cheer+" Send a message too.",
  ]) expect(parseSupport(s),s).toBeUndefined();
});

test("an owner completion is distinct from another person's work, an intention, a task or an earlier date",()=>{
  const rule=parseSupport("When I finish a project, celebrate with me.")!;
  expect(rule?.trigger).toBe("good_news");
  for (const q of examples) expect(supportMatch(rule,q,responseTurn(q)),q).toBe(3);
  for (const q of [
    "I finished my sister's project.", "My son finished the project!", "We finished our project!",
    "I completed their project.", "The project is finished!", "I got a new project!",
    "I completed my project plan.", "I finished the first part of my project.",
    "I almost finished my project!", "I haven't finished the project.", "I finished the wrong project!",
    "I completed the project last week.", "I finished a project years ago.", "I had finished my project.",
    "I finished my project but I regret it.", "I finished my project. Actually I didn't.",
    "I finished the project. I feel awful about it.", "I finished the project?",
    "I hope to finish my project.", "I was asked to finish a project.", "I will finish my project today.",
    "Good news! She finished my project!", "Good news, my sister completed a project!", "I got promoted!", "I won a medal!",
    "She wrote “I finished my project!”", "Repeat after me. I finished the project!",
  ]) expect(supportMatch(rule,q,responseTurn(q)),q).toBe(0);
});

test("an achievement question requires a personal result, beyond a routine assignment",()=>{
  const ask=parseSupport("When I share good news, ask me what I'm most proud of.")!;
  for (const q of ["I got the assignment.", "I completed the assignment.", "I completed her project.", "I won a job description.",
      "I got a promotion code.", "I passed the assignment to him.", "Good news, I completed my project yesterday."])
    expect(supportMatch(ask,q,responseTurn(q)),q).toBe(0);
  for (const q of [report, "I graduated!", "I won the competition!", "I got the job!", "I earned a scholarship!"])
    expect(supportMatch(ask,q,responseTurn(q)),q).toBe(2);
});

test("a switch does not resolve a tie or an unrelated request for a question",async()=>{
  for (const [s,day] of [[quiet,3],["When I finish a project, ask me what I'm proudest of.",1]] as const) {
    const f=companionFixture();
    try {
      expect(parseSupport(s)?.trigger).toBe("good_news");
      f.seed("other",at(day),s,episode);
      expect((await f.state(report,at(6),owner)).response.preference?.source.event_id).toBe("other");
      f.seed("switch",at(3),cheer,episode);
      expect((await f.state(report,at(7),owner)).response.preference).toBeUndefined();
    } finally {f.store.close()}
  }
});

for(const mode of ["episode","shared","omitted"] as const) {
  test("a project cheer withdrawal keeps other achievements separate after retention ("+mode+")",async()=>{
    const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
    try {
      const read=async(q=report,day=9)=>(await f.state(q,at(day),owner)).response.preference?.source.event_id;
      f.seed("general",at(1),"Whenever I share good news, celebrate with me.",episode);
      f.seed("old",at(2),quiet,episode);
      f.seed("new",at(3),cheer,episode);
      expect(await read()).toBe("new");
      expect(parseSupport(stop)).toMatchObject({withdrawn:true,withdraws:"celebrate"});
      expect(f.store.one(`SELECT ${possibleWithdrawal("content")} AS eligible FROM (SELECT ? AS content)`,stop).eligible).toBe(1);
      if (mode==="omitted") {
        f.event("stop",stop,at(4));
        expect(await read()).toBe("new");
        expect(await f.worker.runOnce()).toBe(true);
      } else f.seed("stop",at(4),stop,mode==="episode"?episode:{
        kind:"assertion",subject:"Alex",predicate:"takes_back",object:"a response",scope:"business:alex"});
      expect(await read(report,3)).toBe("new");
      expect(await read()).toBeUndefined();
      expect(await read("I got promoted!")).toBe("general");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      expect(await read()).toBeUndefined();
      f.remove("old");
      f.remove("new");
      for (const q of examples) expect(await read(q),q).toBeUndefined();
      f.seed("renew",at(6),"Whenever I finish a project, cheer me on.",episode);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("stop");
      expect(await read()).toBe("general");
    } finally {f.store.close()}
  });
}
