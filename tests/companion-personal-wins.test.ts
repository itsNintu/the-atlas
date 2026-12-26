import {expect,test} from "bun:test";
import {companionEpisodeAllowed,relatedEpisode} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,relatedSupport} from "../src/companion-support.ts";
import {possibleWithdrawal} from "../src/memory-schema.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const earlier="I asked you to make a big fuss over my little wins.";
const stop=earlier+" Please don't do that anymore.";
const cheer="When I tell you about a small win, I’d love a little cheer.";
const quiet="I prefer a quiet response to good news.";
const brother="Always celebrate my brother's achievements.";
const direct={predicate:"support_preference"};
const shared={kind:"assertion" as const,scope:"business:alex",subject:"Alex",predicate:"takes_back",object:"a prior request"};
const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const omit={...offline,async curate(){return {decisions:[]}}};

test("the owner's plural wins can identify a prior request to celebrate",()=>{
  const f=companionFixture();
  try {
    for(const text of [
      stop,stop.toUpperCase(),stop.replaceAll(" ","  "),stop.replaceAll(" ","\u00a0"),stop.replace(". ",";"),
      "I asked you to make a fuss about my small victories. Please stop doing that.",
      "I told you to celebrate my achievements. I withdraw that request.",
      "I used to ask you to make a big deal of my accomplishments. Please drop it.",
      "I asked you to always celebrate my wins. That's no longer what I want.",
      "I asked you to celebrate my successes. I'm taking that request back.",
      "I withdraw my request that you always celebrate my wins.",
      "I take back my request for you to make a fuss over my little achievements.",
      "I no longer want you to make a big deal of my small wins.",
    ]) {
      const undo=parseSupport(text,"wren");
      expect(undo,text).toEqual({trigger:"good_news",withdraws:"celebrate",withdrawn:true,revised:true});
      expect(relatedSupport(parseSupport(cheer)!,undo!)).toBe(true);
      expect(relatedSupport(parseSupport("Always celebrate my wins.")!,undo!)).toBe(true);
      for (const other of [quiet,brother,"When I feel nervous, cheer me up."])
        expect(relatedSupport(parseSupport(other)!,undo!)).toBe(false);
      expect(f.store.one(`SELECT ${possibleWithdrawal("content")} AS candidate FROM (SELECT ? AS content)`,text).candidate,text).toBe(1);
    }
  } finally {f.store.close()}
});

test("the speaker, action, recurring occasion and current cancellation must all agree",()=>{
  for (const text of [
    earlier,"Please don't do that anymore.",stop.replace("I asked you","My brother asked you"),
    stop.replace("you","my brother"),stop.replace("I asked you","I once asked you"),
    stop.replace("my little wins","my little brother's wins"),stop.replace("my little wins","our wins"),
    stop.replace("my little wins","their little wins"),stop.replace("my little wins","my wins at work"),
    stop.replace("my little wins","my little win"),stop.replace("my little wins","my wins yesterday"),
    stop.replace("my little wins","my wins and hers"),stop.replace("my little wins","my last two wins"),
    stop.replace("make a big fuss over","write a story about"),stop.replace("make","not to make"),
    stop.replace("make","sing and make"),stop.replace("anymore","today"),earlier+" Please stop doing that?",
    earlier+" Please stop doing that for now.",earlier+" Please stop doing that if Mom is here.",
    earlier+" I used to want that.",earlier+" I'm not sure I want that.",earlier+" I still want that.",
    "I no longer want to celebrate my little wins.", "I no longer want my brother to celebrate my wins.",
    "I don't want you to celebrate my latest win anymore.", "I withdraw my request about my wins.",
    "I withdraw my request that you celebrate your little wins.", "I withdraw my request to celebrate my wins.",
    "I withdraw my request for my neighbor to celebrate my wins.", "I take back what I said about you to celebrate my wins.",
    "She said "+stop, "“"+stop+"”", "Translate this. "+stop,
    "Wren, tell my friend this. "+stop,stop+" Keep it private.",stop+" Just kidding.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

const reports=["I won a medal!","I graduated.","I'm over the moon!"];
test("a direct achievement or reaction can supply a refusal check without creating a preference",()=>{
  for (const q of reports) expect(currentSupportConditions(q,"wren"),q).toContainEqual({trigger:"good_news"});
  expect(currentSupportConditions("I got the job posting.","wren")).toEqual([]);
  expect(currentSupportConditions("I'm tired. I'm nervous. I'm sad. I graduated.","wren")).toBeUndefined();
});

for(const mode of ["episode","shared","omitted"] as const) {
  test("cancelling a celebration survives retention and leaves other requests intact ("+mode+")",async()=>{
    const f=companionFixture(":memory:",omit);
    try {
      const read=async(q=reports[0],day=8,extra={})=>
        (await f.recall(q,at(day),{...owner,...extra})).companion?.response.preference?.source.event_id;
      f.seed("broad",at(1),"Always cheer me on.",direct);
      const original=f.seed("wins",at(2),cheer,direct);
      f.seed("brother",at(2),brother,direct);
      for(const q of reports) expect(await read(q),q).toBe("wins");
      for(const options of [{companion_details:false},{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread"}])
        expect(await read(undefined,8,options)).toBeUndefined();
      if(mode==="omitted") {
        f.event("cancel",stop,at(3));
        expect(await read()).toBe("wins");
        expect(await f.worker.runOnce()).toBe(true);
        expect(f.store.one("SELECT count(*) AS n FROM memory_supports s JOIN memory_events e ON e.id=s.event_pk WHERE e.event_id='cancel'").n).toBe(0);
      } else {
        const {decision,e}=f.seed("cancel",at(3),stop,mode==="shared"?shared:direct);
        if(mode==="episode") {
          expect(companionEpisodeAllowed(decision,e)).toBe(true);
          expect(relatedEpisode(decision,{...original.decision,subject:"Speaker",predicate:direct.predicate,supports:[original.e]},e)).toBe(true);
          expect(companionEpisodeAllowed({...decision,object:earlier},e)).toBe(false);
          for(const predicate of ["shared_experience","personal_moment"])
            expect(companionEpisodeAllowed({...decision,predicate},e)).toBe(false);
        }
      }
      expect(await read(undefined,2)).toBe("wins");
      for(const q of reports) expect(await read(q),q).toBeUndefined();
      f.remove("wins");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='cancel'").content).toBeNull();
      for(const q of reports) expect(await read(q),q).toBeUndefined();
      expect(await read("Good news, my brother won a race!")).toBe("brother");
      f.seed("general",at(4),"Always cheer me on.",direct);
      expect(await read()).toBeUndefined();
      f.seed("renew",at(5),"Always celebrate my wins.",direct);
      expect(await read()).toBe("renew");
      f.remove("renew");
      expect(await read()).toBeUndefined();
      f.remove("cancel");
      expect(await read()).toBe("general");
    } finally {f.store.close()}
  });
}

test("withdrawing a celebration leaves both broad and specific requests for quiet intact",async()=>{
  const f=companionFixture(":memory:",omit);
  try {
    const read=async(q:string)=>(await f.state(q,at(6),owner)).response.preference?.source.event_id;
    f.seed("general",at(1),"Always keep it low-key.",direct);
    f.seed("quiet",at(2),quiet,direct);
    f.event("cancel",stop,at(3));
    expect(await f.worker.runOnce()).toBe(true);
    for(const q of reports) expect(await read(q),q).toBe("quiet");
    f.remove("quiet");
    for(const q of reports) expect(await read(q),q).toBe("general");
    f.event("stop-quiet","I withdraw my request for a quiet response when I share good news.",at(4));
    expect(await f.worker.runOnce()).toBe(true);
    for(const q of reports) expect(await read(q),q).toBeUndefined();
  } finally {f.store.close()}
});

test("cancelling a celebration cannot settle a conflict or revive a superseded quiet response",async()=>{
  for(const revised of [false,true]) {
    const f=companionFixture(":memory:",omit);
    try {
      const read=async()=>(await f.state("I won a medal!",at(6),owner)).response.preference?.source.event_id;
      f.seed("quiet",at(1),quiet,direct);
      f.seed("cheer",at(2),revised?"From now on, always celebrate my wins.":"Always celebrate my wins.",direct);
      expect(await read()).toBe(revised?"cheer":undefined);
      f.event("cancel","I withdraw my request that you always celebrate my wins.",at(3));
      expect(await f.worker.runOnce()).toBe(true);
      expect(await read()).toBeUndefined();
      f.remove("cancel");
      expect(await read()).toBe(revised?"cheer":undefined);
    } finally {f.store.close()}
  }
});
