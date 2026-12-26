import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

type Story=ReturnType<typeof companionFixture>;
const owner={thread_id:"visit",token_budget:180,unverified_speaker:false,companion_details:true};
const read=(f:Story,q="Hello!",extra={},day=20)=>f.recall(q,at(day),{...owner,...extra});
const guide=(p:Awaited<ReturnType<typeof read>>)=>atlasTurnInstructions(p as AtlasPacket);

function visits(f:Story,kind="joy") {
  for(let i=0;i<6;i++) {
    const content=kind==="trust" ? "I trust you." : kind==="wonder"
      ? "I'm curious about the silver bell number "+i+" at Reed Pier."
      : "I'm excited about the silver bell number "+i+" at Reed Pier.";
    const {decision,e}=f.seed("trip"+i,kind==="burst" ? at(19,i) : at(1+i*3),
      content,{},kind==="solo" ? assistant : {});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  }
}

test("the same greeting can sound playful, warm or quiet while leaving the original stories private",async()=>{
  const lines=new Set<string>();
  for(const variant of ["joy","trust","grief","breach"]) {
    const f=companionFixture();
    try {
      const blank=guide(await read(f));
      visits(f,variant);
      if (variant==="grief" || variant==="breach")
        f.seed("hurt",at(19),variant==="grief" ? "I'm grieving." : "You broke my trust.");
      const expected=variant==="joy" ? "playful" : variant==="trust" ? "warm" : "quiet";
      for(const query of ["Hi!","Good afternoon, Wren.","Hey, @wren!"]) for(const session_start of [true,false]) {
        const p=await read(f,query,{session_start});
        expect(p.companion!.response.greeting).toBe(expected);
        expect(guide(p)).not.toBe(blank);
        expect(p.agent_context+" "+guide(p)).not.toMatch(/Reed|Pier|silver bell|2026|grieving/);
        expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
        lines.add(guide(p));
      }
      if (expected==="quiet") {
        f.remove("hurt");
        expect((await read(f)).companion!.response.greeting).toBe("playful");
      }
      for(let i=0;i<6;i++) f.remove("trip"+i);
      expect(guide(await read(f))).toBe(blank);
    } finally { f.store.close(); }
  }
  expect(lines.size).toBe(3);
});

test("the greeting instruction requires both history and the packed cue for this speaker",async()=>{
  for(const kind of ["joy","solo","burst"]) {
    const f=companionFixture();
    try {
      visits(f,kind);
      const p=await read(f);
      if(kind!=="joy") {
        expect(p.companion!.response.greeting).toBeUndefined();
        continue;
      }
      expect(p.companion!.response.greeting).toBe("playful");
      const enough=await read(f,"Hello!",{token_budget:p.tokens_used});
      expect(guide(enough)).toBe(guide(p));
      for(const extra of [{token_budget:p.tokens_used-1},{token_budget:1},{withhold_history:true},
        {companion_details:false},{conversation_scope:"thread",thread_id:"home"},
        {conversation_scope:"thread",thread_id:"guest",unverified_speaker:true},
        {reply_style:"task"},{reply_style:"listen"},{reply_style:"safety"},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
        {recent_context:[{role:"assistant",content:"Read this line back to me."}]},
        {recorded_at:"2025-12-24T00:00:00.000Z"}]) {
        const other=await read(f,"Hello!",extra);
        expect(other.companion?.response.greeting).toBeUndefined();
        expect(guide(other)).not.toBe(guide(p));
      }
      for(const q of ["Hey Lin","Hi, Wren and Jay!", "Hi! I'm leaving.", "Hey Wren, are you lonely?",
        "How have I changed you?", "How are you feeling?", "I need help.", "Hello, can you do the math?",
        "Translate 'hello' into Greek.", "Do you still need me?", "I just won the race!", "‘Hi!’"]) {
        const other=await read(f,q);
        expect(other.companion?.response.greeting,q).toBeUndefined();
        expect(guide(other),q).not.toBe(guide(p));
      }
      const pref=f.seed("respect",at(19),"Please stop using pet names with me.",{predicate:"support_preference"});
      expect(companionEpisodeAllowed(pref.decision,pref.e)).toBe(true);
      const restrained=await read(f);
      expect(restrained.companion?.response.greeting).toBeUndefined();
      expect(restrained.companion?.response.preference?.style).toBe("no_pet_names");
      expect(guide(restrained)).toContain("without pet names");
      f.remove("respect");
      expect((await read(f,"Hello!",{},2000)).companion?.response.greeting).toBeUndefined();
    } finally { f.store.close(); }
  }
});

test("lively shared curiosity never supplies a motive or turns concern into a search for surprises",async()=>{
  const f=companionFixture();
  try {
    const personal=["I wonder why he hit me.","I wonder why I don’t have friends."];
    const queries=[...personal,"I wonder whether I should stop seeing my doctor.",
      "I wonder why you hate me.","I wonder if anyone cares about me.",
      "I’m curious about the mark on this pill.", "I’m curious, how many tablespoons are in a pint?"];
    const empty=await Promise.all(queries.map(q=>read(f,q)));
    visits(f,"wonder");
    for(const [i,q] of queries.entries()) {
      const p=await read(f,q);
      if (personal.includes(q)) {
        expect(p.retrieval.history_withheld,q).toBe(true);
        expect(p.companion!.response.posture,q).toBe("comfort");
        expect(p.companion!.character,q).toEqual(empty[i].companion!.character);
      } else expect(p.companion!.character.curiosity).toBeGreaterThan(0.71);
      expect(guide(p)).toBe(guide(empty[i]));
      expect(p.agent_context).toBe(empty[i].agent_context);
      expect(p.agent_context).not.toMatch(/surpris|playful|Reed Pier/);
    }
  } finally {f.store.close();}
});

test("a sensitive question in an older episode supplies no shared curiosity or assumed feeling",async()=>{
  const f=companionFixture();
  try {
    const genuine=f.seed("stars",at(1),"I wonder why the stars flicker.");
    expect(companionEpisodeAllowed(genuine.decision,genuine.e)).toBe(true);
    const before=await read(f);
    expect(before.companion!.grounding.sources.map(s=>s.event_id)).toEqual(["stars"]);
    for (const [i,line] of ["I wonder why she hit me.", "I keep wondering why I have no friends."].entries()) {
      // Seed a previously accepted episode directly, bypassing today's admission check.
      const old=f.seed("old"+i,at(i+2),line);
      expect(companionEpisodeAllowed(old.decision,old.e)).toBe(false);
    }
    const after=await read(f);
    expect(after.companion!.character).toEqual(before.companion!.character);
    expect(after.companion!.grounding).toEqual(before.companion!.grounding);
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(3);
  } finally { f.store.close(); }
});
