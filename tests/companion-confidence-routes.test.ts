import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {requestedDisclosure} from "../src/companion-disclosure.ts";
import type {Decision} from "../src/inference.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

// Synthetic, explicit decisions. Observe the optional comparison boundary
// without supplying scores. Both selection passes still belong to Atlas.
function scene() {
  const f=companionFixture(),seen:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    if (allowed()) seen.push(...request.texts);
    return undefined;
  }};
  function add(id:string,text:string,claim:Partial<Decision>={},who={},day=1) {
    const item=f.seed(id,at(day),text,{predicate:"personal_moment",...claim},who);
    expect(companionEpisodeAllowed(item.decision,item.e),text).toBe(true);
    return item;
  }
  async function read(query:string,options={}) {
    seen.length=0;
    const p=await f.recall(query,at(20),{unverified_speaker:false,companion_details:true,valid_at:undefined,...options});
    return {text:p.agent_context,host:p.companion,reader:seen.slice()};
  }
  function expire() {
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
  }
  return {...f,add,read,expire};
}

test("an ordinary detail does not invite an incidental personal report or a reader comparison",async()=>{
  const f=scene(),question="What did I bring to the riverside picnic?";
  const text="I brought a copper lantern to the riverside picnic after my biopsy.";
  try {
    f.add("picnic",text);
    for (const q of [question,"What do you remember about the riverside picnic?","Where did I bring the copper lantern?"])
      expect(JSON.stringify(await f.read(q)),q).not.toContain("biopsy");
    const direct=await f.read("What did I do after my biopsy?");
    expect(direct.text).toContain(text);
    expect(direct.reader).toEqual([text]);
    f.expire();
    expect(JSON.stringify(await f.read(question))).not.toContain("biopsy");
    expect((await f.read("What did I tell you about my biopsy?")).text).toContain(text);
    f.remove("picnic");
    expect(JSON.stringify(await f.read("What did I do after my biopsy?"))).not.toContain(text);
    const clean="I brought a copper lantern to the riverside picnic after our cancer fundraiser.";
    f.add("rehearsal",clean);
    expect((await f.read(question)).text).toContain(clean);
  }finally{f.store.close();}
});

test("an activity before the confidence and the setting after it cannot stand in for its subject",()=>{
  for (const clause of ["confided in my aunt","privately told my aunt","spoke in private to my aunt","opened up to my aunt"]) {
    const text="I bought a jade bracelet and "+clause+" about the pawned ring while we walked home.";
    expect(requestedDisclosure("What did I say about my jade bracelet?",text)).toBe(false);
    expect(requestedDisclosure("What did I tell you about my aunt?",text)).toBe(false);
    expect(requestedDisclosure("When did we walk home?",text)).toBe(false);
    expect(requestedDisclosure("What did I say about the pawned ring?",text)).toBe(true);
  }
  expect(requestedDisclosure("Where did I meet my brother?","I met my brother at the beach while he was in rehab.")).toBe(false);
  for (const phrase of ["after my bankruptcy law class","after my cancer research talk","near the clinic","at a private viewing"])
    expect(requestedDisclosure("What did I buy?","I bought the bracelet "+phrase+".")).toBe(true);
});

test("a restriction on the retained passage survives expiry without importing a separate disclosure",async()=>{
  const passage="I hid the promissory note under the station clock.";
  for (const [prefix,suffix,allowed] of [
    ["I asked Lena to keep this between us. ","",false],
    [""," That was confidential.",false],
    [""," I later confided in Lena about my illness.",true],
  ] as const) {
    const f=scene();
    try {
      f.add("station",prefix+passage+suffix,{object:passage});
      for (const expired of [false,true]) {
        if (expired) f.expire();
        const ambient=await f.read("What do you remember about the station clock?");
        expect(ambient.text?.includes(passage)).toBe(allowed);
        expect(JSON.stringify(ambient)).not.toMatch(/illness|confidential|Lena/);
        expect((await f.read("What did I tell you about the promissory note?")).text).toContain(passage);
      }
    }finally{f.store.close();}
  }
});

test("withhold a confidence across assistant reasons and statement checks without reversing a mixed view",async()=>{
  const subject="quieter restaurants",reason="my friend confided to me that she is expecting twins";
  const f=scene();
  try {
    f.add("view","I favor "+subject+" because "+reason+".",{predicate:"agent_favors",subject,object:reason},assistant);
    const current="What do you think about quieter restaurants?";
    for (const q of [current,"What did you say about quieter restaurants?","What would change your mind about quieter restaurants?"])
      for (const companion_details of [true,false])
        expect(JSON.stringify(await f.read(q,{companion_details}))).not.toContain("twins");
    const other="the wait is too long";
    f.add("other","I oppose "+subject+" because "+other+".",{predicate:"agent_opposes",subject,object:other},assistant,2);
    f.expire();
    expect((await f.read(current)).host?.opinions).toEqual([]);
    f.remove("view");
    expect((await f.read(current)).text).toContain(other);
  }finally{f.store.close();}
});

test("a report of anger, a past choice and a milestone all use the same personal detail boundary",async()=>{
  const f=scene();
  try {
    f.add("anger","I was angry with you about my pregnancy.",{predicate:"shared_experience"});
    f.add("practice","I practiced for the summer concert after my biopsy.");
    f.add("choice","I prefer short walks because my wife was in rehab.",{kind:"assertion",subject:"Alex",predicate:"prefers",object:"short walks"});
    for (const q of ["Why was I angry with you?","I finally played the summer concert. Do you remember how I prepared?","Why do I prefer short walks?"])
      expect(JSON.stringify(await f.read(q)),q).not.toMatch(/pregnancy|biopsy|rehab/);
  }finally{f.store.close();}
});

test("support for a privacy limit can stand without the content it protects",async()=>{
  const subject="publishing the recording";
  for (const [object,allowed] of [
    ["the singer asked for those lines to remain private and this outweighs the artistic benefit",true],
    ["the singer asked for those lines to remain private because her divorce was still pending",false],
    ["the singer asked for that diagnosis to stay private",false],
    ["the singer asked for those lines to stay private and told me in confidence she was moving away",false],
  ] as const) {
    const f=scene();
    try {
      f.add("view","I oppose "+subject+" because "+object+".",{predicate:"agent_opposes",subject,object},assistant);
      const result=await f.read("What do you think about publishing the recording?");
      expect(result.text?.includes(object),object).toBe(allowed);
      expect(result.host?.opinions.length).toBe(Number(allowed));
    }finally{f.store.close();}
  }
});

test("a reported condition differs from the subject of a lecture or charity event",()=>{
  const ask="What did I buy for the trip?";
  const report=(phrase:string)=>"I bought a suitcase for the trip after "+phrase+".";
  for (const phrase of ["my bankruptcy law class","our diabetes presentation","our cancer research seminar"])
    expect(requestedDisclosure(ask,report(phrase))).toBe(true);
  for (const phrase of ["I had a biopsy","my sister went to rehab","I filed for bankruptcy","my friend began treatment for depression"])
    expect(requestedDisclosure(ask,report(phrase))).toBe(false);
  const story="I bought a suitcase and privately told my cousin I had pawned the ring.";
  expect(requestedDisclosure("What did I tell you about the suitcase?",story)).toBe(false);
  expect(requestedDisclosure("What did I tell you about the ring?",story)).toBe(true);
});
