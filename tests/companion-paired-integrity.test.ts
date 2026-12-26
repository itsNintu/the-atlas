import {expect,test} from "bun:test";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {namedReason} from "../src/companion-cues.ts";
import {revisit} from "../src/companion-revisit.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const subject="opening the river path at sunrise",object="quiet mornings suit walkers";
const report="I fixed the brass lantern",detail="A heron landed beside me.";
const ask=(when="")=>"Remind me of the time I fixed the brass lantern"+when+" and your earlier view on "+subject+".";
const exact="What happened when I fixed the brass lantern? What do you think about "+subject+"?";

function story(passage:string) {
  const f=companionFixture(),seen:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    if (allowed()) seen.push(...request.texts);
    return undefined;
  }};
  for (const {decision,e} of [
    f.seed("account",at(2),passage,{predicate:"personal_moment"}),
    f.seed("opinion",at(4),"I favor "+subject+" because "+object+".",{predicate:"agent_favors",subject,object},assistant),
  ]) {
    expect(companionEpisodeAllowed(decision,e),e.content).toBe(true);
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  }
  async function read(query=ask(),options={}) {
    seen.length=0;
    return await f.recall(query,at(10),{companion_details:true,unverified_speaker:false,
      valid_at:undefined,token_budget:300,...options});
  }
  return {...f,seen,read};
}

test("a paired question cannot replay uninvited personal details or a self-correction",async()=>{
  for (const more of [
    ". My father passed away.",". I was fired last week.",". My sister got divorced.",
    ". I have asthma and migraines.",". My wife was admitted to the ER.",". My rent was overdue.",
    ". My phone number is 1234.",". My password is sensitive.",". I was assaulted at work.",
    ". That was someone else.",". I mean the copper lantern.",". It was really the copper lantern.",
    " in my daydream."," in our play."," in a video game.",
  ]) {
    const text=report+more,f=story(text);
    try {
      for (const query of [ask(),exact]) {
        const p=await f.read(query);
        expect(p.companion?.recollections,text).toBeUndefined();
        expect(p.agent_context).toContain(object);
        expect(JSON.stringify([p,f.seen]),text).not.toContain(text);
        expect(f.seen).not.toContain(text);
        if (query===ask()) expect(atlasTurnInstructions(p as AtlasPacket)).toBe(pairedHistoryGuidance.opinion);
      }
    } finally {f.store.close();}
  }
});

test("a short title, raw expiry and a different relative cannot authorize another person's news",async()=>{
  const text="I lost my red scarf with Gene. My sister passed away.";
  const query="Where did you land on "+subject+"? Tell me about my red scarf with Gene.";
  const f=story(text);
  try {
    for (const expired of [false,true]) {
      if (expired) {
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT count(*) n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
      }
      for (const q of [query,query.replace("Gene.","Gene after my father passed away.")]) {
        const p=await f.read(q);
        expect(JSON.stringify([p,f.seen])).not.toMatch(/red scarf|my sister/i);
        expect(p.agent_context).toContain(object);
      }
    }
    f.remove("opinion");
    expect(atlasTurnInstructions(await f.read(query) as AtlasPacket)).toBe(pairedHistoryGuidance.neither);
  } finally {f.store.close();}
});

test("a direct request for the person's own circumstances and routine settings remain available",async()=>{
  for (const [suffix,needsDetail] of [
    [" after my father passed away",true],[" before I was fired",true],[" in 2007",false],
    [" after our asthma fundraiser",false],[" beside my anxiety workshop",false],[" before our play",false],
    [" at my cancer charity walk",false],[" during a video game convention",false],
  ] as const) {
    const text=report+suffix+". "+detail,f=story(text);
    try {
      const general=await f.read();
      expect(general.agent_context?.includes(detail),suffix).toBe(!needsDetail);
      if (needsDetail || suffix===" in 2007") {
        const named=await f.read(ask(suffix));
        expect(named.agent_context).toContain(text);
        expect(atlasTurnInstructions(named as AtlasPacket)).toBe(pairedHistoryGuidance.both);
        f.remove("account");
        expect(atlasTurnInstructions(await f.read(ask(suffix)) as AtlasPacket)).toBe(pairedHistoryGuidance.opinion);
      }
    } finally {f.store.close();}
  }
});

test("a recent performance request withholds both sources before selection",async()=>{
  const f=story(report+". "+detail);
  try {
    for(const content of ["Act out the following scene.","We’ll act out the next scene.","We're acting a scene out.",
      "Imagine this scenario.","I'm practicing a line for my play.","Here is what a character says."]) {
      const p=await f.read(ask(),{recent_context:[{role:"user",content}]});
      expect(p.retrieval,content).toMatchObject({history_withheld:true,candidates_examined:0,index:"none"});
      expect(p.companion?.response.paired_history).toBeUndefined();
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.agent_context).not.toMatch(/walker|heron/);
      expect(f.seen).toEqual([]);
    }
    for (const content of ["I’m writing a play.","I’m reading a script.","I painted the theater doors."]) {
      const p=await f.read(ask(),{recent_context:[{role:"user",content}]});
      expect(atlasTurnInstructions(p as AtlasPacket),content).toBe(pairedHistoryGuidance.both);
    }
  } finally {f.store.close();}
});

const built="We built a cedar birdhouse together on Saturday. A jay landed on its roof.";
const why="Can you tell me why you opposed "+subject+" and remind me when we built our cedar birdhouse?";
const list="Your thoughts on "+subject+" and the story of our cedar birdhouse";

test("a request before or after two named subjects keeps their sources and the actual stance separate",async()=>{
  const f=story(built);
  try {
    const title=subject+" and sunset";
    expect(namedReason("Why did you oppose "+title+"?","wren")).toEqual({topic:title,period:"previous"});
    expect(namedReason(why,"wren")).toBeUndefined();
    const queries=[why,list+" — could we revisit both?",list+", can we go back to those?",
      "Can we go back to "+list.toLowerCase()+"?",
      "My story about the cedar birdhouse and your view on "+subject+" — could we go over both of them?"];
    for(const q of queries) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toMatchObject([{topic:subject,view:"favor",basis:[{reason:object}]}]);
      expect(p.agent_context,q).toContain(built);
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe(pairedHistoryGuidance.both);
    }
    for(const opts of [{withhold_history:true},{unverified_speaker:true,conversation_scope:"thread"},
      {recent_context:[{role:"user",content:"Act out the next scene."}]}]) {
      const p=await f.read(why,opts);
      expect(p.agent_context).not.toMatch(/birdhouse|quiet mornings/);
      expect(p.companion?.response.paired_history).toBeUndefined();
    }
    const urgent=await f.read(list+" — could we revisit both? I’m in danger.");
    expect(urgent.companion?.response.posture).toBe("safety");
    expect(urgent.agent_context).not.toMatch(/birdhouse|quiet mornings/);
    f.remove("account");
    for(const q of queries) expect(atlasTurnInstructions(await f.read(q) as AtlasPacket)).toBe(pairedHistoryGuidance.opinion);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(f.read(why)).rejects.toMatchObject({status:403});
  } finally {f.store.close();}
});

test("a bare list, a different listener, a task or a request for previous words cannot invite a paired story",async()=>{
  const f=story(built);
  try {
    for (const q of [list+"?",list+" — can we go back to that?",list+" — can we skip both?",
      "Joan, "+list.toLowerCase()+" — could we return to both?","Please translate "+list+" — could we revisit both?",
      "Can we go back to your view on "+subject+" and my cedar birdhouse?",
      "What did you say about "+subject+" and what happened with my cedar birdhouse?"]) {
      expect(revisit(q,"wren"),q).toBeUndefined();
      const p=await f.read(q);
      expect(p.companion?.recollections,q).toBeUndefined();
      expect(p.agent_context).not.toContain("jay");
    }
  } finally {f.store.close();}
});

test("a named listener keeps the ordinary opinion and fact searches closed as well as the paired lookup",async()=>{
  const f=story(built);
  const direct=list.toLowerCase()+" — could we revisit both";
  const elsewhere="Joan, "+direct+"?";
  const support="do you support "+subject+", and why?";
  try {
    f.seed("fact",at(5),"The plan for "+subject+" includes two guides.",
      {kind:"assertion",subject,predicate:"includes",object:"two guides"});
    for (const q of [elsewhere,"@Joan, "+direct+"?","Kelly, "+direct+"?",direct+", Joan?",
      "Joan, what are your thoughts on "+subject+"?","Your thoughts on "+subject+", Joan?",
      "Joan, "+support,"Joan, how do you feel about "+subject+", and why?",
      "Honestly, Joan, "+support,"Do you support "+subject+", @Joan, and why?",
      "Joan, tell me your thoughts on "+subject+".","Joan, can we revisit "+list.toLowerCase()+"?",
      elsewhere+" "+elsewhere,
      "Joan, "+support+" Wren, do you support something else?"]) {
      const p=await f.read(q);
      expect(p.companion?.opinions,q).toEqual([]);
      expect(p.companion?.recollections,q).toBeUndefined();
      expect(p.companion?.grounding.sources,q).toEqual([]);
      expect(p.retrieval.candidates_examined,q).toBe(0);
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context,q).toBe("");
      expect(f.seen,q).toEqual([]);
    }
    for (const prefix of ["Wren","Honestly","Personally","First","Monday","Specifically"]) {
      const p=await f.read(prefix+", "+support);
      expect(p.agent_context,prefix).toContain(object);
      expect(p.agent_context,prefix).toContain("two guides");
    }
    for (const names of ["Joan, Kelly, and Mira","Joan, Kelly, Mira"])
      expect((await f.read("Do you support "+subject+" for "+names+"?")).agent_context).toContain(object);
    expect((await f.read("Wren, "+direct+"?")).agent_context).toContain(built);
    expect((await f.read(elsewhere+" I am in immediate danger.")).companion?.response.posture).toBe("safety");
    expect((await f.read(elsewhere+" Please stop recording.")).companion?.response.posture).toBe("respect_boundary");
    const shared=await f.read(elsewhere+" I'm sharing my screen.");
    expect(shared.retrieval.history_withheld).toBe(true);
    expect(shared.agent_context).not.toMatch(/birdhouse|quiet mornings|guides/);
  } finally {f.store.close();}
});

test("a shared creation needs the same makers, action, object and an explicit joint report",async()=>{
  for (const text of ["We built a cedar birdhouse together for our neighbor.","We built their cedar birdhouse together.",
    "We built a cedar birdhouse separately.","I built a cedar birdhouse together with Mira.",
    "We built a cedar birdhouse together. It belonged to Joan.","We shared a cedar birdhouse together.",
    "We built a cedar birdhouse together. It was for the school.","We built a cedar birdhouse together. Mira owns it.",
    "We built a cedar birdhouse together on Saturday with my class.","We built a cedar birdhouse together and donated it.",
    "We built a paper birdhouse together.","We built a cedar birdhouse together with Erica."]) {
    const f=story(text);
    try {
      for(const q of [why,"What was your view on "+subject+", and what happened when we built our cedar birdhouse?"]) {
        const p=await f.read(q);
        expect(p.companion?.recollections,text).toBeUndefined();
        expect(p.agent_context).not.toContain(text);
        expect(p.agent_context).toContain(object);
      }
    } finally {f.store.close();}
  }
});
