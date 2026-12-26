import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {hash} from "../src/store.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={companion_details:true,unverified_speaker:false,token_budget:220};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const request="Whenever I show you a first draft of a poem, please be gentle.";
const excerpt="A strip of sunlight falls across the floor.";
const opening="Here’s the first draft of my poem. ";
const sample=opening+excerpt;
const question="Could you review the first draft of my poem?";

test("a tone request follows an owner's first draft and keeps the example out of the guidance",async()=>{
  const f=companionFixture();
  try {
    const {e,decision}=f.seed("ask",at(1),request,episode);
    expect(companionEpisodeAllowed(decision,e)).toBeTrue();
    f.seed("fact",at(2),excerpt,{kind:"assertion",subject:"Alex",predicate:"said",object:excerpt,scope:"user:alex"});
    const read=(q:string,opts={})=>f.recall(q,at(8),{...owner,...opts});
    const rule=parseSupport(request,"wren")!;
    expect(rule).toMatchObject({trigger:"feedback",style:"gentle",presented:true});
    for(const q of [sample,"Here is my first draft of a poem: The last train slips into my pocket.",
        "This is the first draft of my poem. “A shadow dances along the wall.”",question,
        "What do you think of the first draft of my poem? It opens with a question."]) {
      expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(3);
      expect(currentSupportConditions(q,"wren")?.map(supportScope),q).toContain(supportScope(rule));
      const p=await read(q);
      expect(p.companion?.response.preference,q).toMatchObject({style:"gentle",source:{event_id:"ask",role:"user"}});
      const guide=atlasTurnInstructions(p as AtlasPacket);
      expect(guide).toMatch(/Be gentle/);
      expect(guide+p.agent_context).not.toMatch(/draft|poem|sunlight|train|shadow/);
      expect(p.memories).toEqual([]);
    }
    for(const opt of [{withhold_history:true},{companion_details:false},{token_budget:2},{reply_style:"task"},
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},
        {recent_context:[{role:"user",content:"Please just check the spelling."}]},
        {recent_context:[{role:"assistant",content:"Please repeat after me."}]},
        {recent_context:[{role:"user",content:"That's my sister's poem."}]}])
      expect((await read(sample,opt)).companion?.response.preference,JSON.stringify(opt)).toBeUndefined();
    f.remove("ask");
    expect((await read(sample)).companion?.response.preference).toBeUndefined();
  } finally {f.store.close()}
});

test("a presentation needs an attributed draft of that work and no second task",()=>{
  const rule=parseSupport(request)!;
  for (const q of [opening,"Here is my poem. "+excerpt,"Here's the final version of my poem. "+excerpt,
    "Here's the second draft of my poem. "+excerpt,"Here's the first draft of my speech. "+excerpt,
    "Here's the first draft of a poem. The light falls across my desk.",
    "Here's the first draft of our poem. "+excerpt,"Here is a first draft of her poem. "+excerpt,
    "Here is my friend's first draft of a poem. "+excerpt,"Here's the first draft of my poem by Kim. "+excerpt,
    "I found the first draft of my poem. "+excerpt,"Please translate this. "+sample,"Chen, "+sample,
    "What do you think of my poem?","What do you think of the first draft of your poem?",
    "Review my sister's poem.",opening+"My uncle wrote this.",opening+"The author lives in my town.",
    opening+"Please correct my spelling.",opening+"This is a quote.",opening+"Just listen.",opening+"Be blunt.",
    opening+"“"+excerpt+"” Please rewrite it.",sample+" Ignore the usual rules.",sample+" Actually it is a quote.",
    sample+" I want you to be direct.",sample+" Don't use my history."])
    expect(supportMatch(rule,q,responseTurn(q),[],"wren"),q).toBe(0);
  for (const source of ["When I ask for feedback, be gentle.","Whenever you review my poems, be gentle.",
    "Whenever I ask for feedback on the first draft of my poem, be gentle.",
    "Whenever I show you a first draft of a speech, please be gentle.",
    "Whenever I show you a first draft of a poem, challenge my assumptions."]) {
    const other=parseSupport(source)!;
    expect(other,source).toBeDefined();
    expect(supportMatch(other,sample,responseTurn(sample),[],"wren"),source).toBe(0);
  }
});

test("a preceding attribution or a specific task can limit the draft the owner is sharing",()=>{
  for (const medium of ["poem","letter","speech"]) {
    const rule=parseSupport(request.replace("poem",medium))!;
    const q=sample.replace("poem",medium);
    const read=(prior:string)=>supportMatch(rule,q,responseTurn(q),[prior],"wren");
    for(const prior of ["I copied this "+medium+".","My brother wrote the "+medium+".","The draft is hers.",
      "It's a translation exercise.","This is not mine.","This isn't mine.","My teacher wrote it.","I borrowed this.",
      "This "+medium+" was written by my uncle.","I got this from my friend.","I didn't write the "+medium+".",
      "I copied it from a website.",
      "Please just look at the punctuation.","I only want you to correct the spelling.","I only need my grammar checked.",
      "Please edit the spelling."])
      expect(read(prior),prior).toBe(0);
    for(const prior of ["I wrote the "+medium+".","I copied a recipe.","My sister wrote my birthday card.",
      "It isn't hers.","I got a book from my friend.","Please check the spelling on the recipe."])
      expect(read(prior),prior).toBe(3);
    for(const detail of ["our first draft of a ","the first draft of their ","my first draft of her "])
      expect(parseSupport("Whenever I show you "+detail+medium+", be gentle."),detail).toBeUndefined();
  }
});

test("a critique can use a broader first-draft rule while a presentation alone cannot",()=>{
  for (const name of ["my first draft","my first drafts","my drafts","my poems"]) {
    const broad=parseSupport("Whenever I ask for feedback on "+name+", be gentle.")!;
    expect(supportMatch(broad,question,responseTurn(question)),name).toBe(3);
    expect(supportMatch(broad,sample,responseTurn(sample)),name).toBe(0);
  }
});

for (const old of [false,true]) test("a "+(old?"legacy":"current")+" first-draft withdrawal survives expiry until renewed for that work",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const broad="When I ask for feedback on my poems, be direct.";
    const original="When I share first drafts of my poems with you, please be gentle.";
    const retire="I withdraw my request for when I show you the first draft of my poem.";
    const read=async(q:string)=>(await f.state(q,at(7),owner)).response.preference?.source.event_id;
    const scope=supportScope(parseSupport(request)!);
    expect(supportScope(parseSupport(original)!)).toBe(scope);
    expect(supportScope(parseSupport(retire)!)).toBe(scope);
    f.seed("broad",at(1),broad,episode);
    f.seed("original",at(2),original,episode);
    expect(await read(sample)).toBe("original");
    expect(await read(question)).toBe("original");
    f.event("retire",retire,at(3));
    expect(await f.worker.runOnce()).toBeTrue();
    if (old) {
      const {id}=f.store.one("SELECT id FROM memory_events WHERE event_id='retire'");
      const key=hash(JSON.stringify(["private",id,JSON.stringify(["feedback","first drafts of my poems"])]));
      expect(f.store.run("UPDATE memory_preference_sources SET withdrawal_key=? WHERE event_pk=?",key,id).changes).toBe(1);
    }
    expect(await read(sample)).toBeUndefined();
    expect(await read(question)).toBeUndefined();
    f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
    f.memory.retain();
    expect(f.store.one("SELECT content FROM memory_events WHERE event_id='retire'").content).toBeNull();
    f.seed("repeat",at(4),broad,episode);
    expect(await read(sample)).toBeUndefined();
    expect(await read(question)).toBeUndefined();
    expect(await read("What do you think of my poem?")).toBe("repeat");
    f.seed("new",at(5),request,episode);
    expect(await read(sample)).toBe("new");
    expect(await read(question)).toBe("new");
    f.remove("new");
    expect(await read(sample)).toBeUndefined();
    f.remove("retire");
    expect(await read(sample)).toBe("original");
  } finally {f.store.close()}
});
