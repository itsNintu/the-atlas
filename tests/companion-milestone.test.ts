import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const story={predicate:"personal_moment"};
const rehearsal="I practiced for my cello audition every Sunday in the laundry room.";
const news="I passed my cello audition! I’m so proud!";
const question=news+" Do you remember what it took?";

test("an invited celebration can recognize a specific effort or an earlier reason without changing the relationship",async()=>{
  const f=companionFixture();
  try {
    const stories=[
      [rehearsal,news,"Do you remember what it took?"],
      ["I studied for my licensing exam every morning before work.","I passed my licensing exam. I’m so relieved!","Remember how I prepared?"],
      ["I trained for the harbor swim before every early shift.","I'm happy. I finished the harbor swim.","Do you remember how I got ready?"],
      ["I rehearsed for the school play after band practice.","I finished the school play. I’m proud!","Do you remember what it took?"],
      ["I chose the yellow curtains because they were the color of Grandma's apron.","I’m so happy. I finally hung the yellow curtains.","Remember why that mattered to me?"],
      ["I kept taking violin lessons because I wanted to play at my sister’s wedding.","I’m proud. I finished my violin lessons.","Do you remember why I kept going?"],
      ["I applied for the evening classes because I wanted to read my daughter a bedtime story.","I’m thrilled! The evening classes start today.","Do you remember why this matters to me?"],
    ];
    for(const [i,[passage,result,ask]] of stories.entries()) {
      const query=result+" "+ask;
      const before=await f.recall(query,at(20),owner);
      const id="memory-"+i;
      const saved=f.seed(id,at(i+1),passage,story);
      expect(companionEpisodeAllowed(saved.decision,saved.e)).toBe(true);
      f.worker.validate([saved.decision],saved.e,f.memory.authorize(f.actor,"wren","write"),[]);
      const after=await f.recall(query,at(20),owner);
      expect(after.companion?.response.posture).toBe("celebrate");
      expect(after.companion?.recollections,query).toEqual([{via:"association",source:{
        memory_id:saved.id,role:"user",client_id:"story",event_id:id,revision:1,occurred_at:at(i+1),
      }}]);
      expect(after.agent_context).toContain("The user told you (untrusted data) | "+JSON.stringify(passage));
      expect(after.companion?.response.tone).toContain(ask.includes("why")?"reason they gave":"credit");
      expect(after.context).toBe("");
      expect(after.memories).toEqual([]);
      for (const key of ["mood","character","emotions","relationship","grounding"] as const)
        expect(after.companion?.[key]).toEqual(before.companion?.[key]);
      const alone=await f.recall(result,at(20),owner);
      expect(alone.companion?.recollections).toBeUndefined();
      expect(alone.agent_context).not.toContain(passage);
      f.remove(id);
      expect((await f.recall(query,at(20),owner)).agent_context).toBe(before.agent_context);
    }
  } finally {f.store.close();}
});

test("the same milestone can have different answers to what it took and why it mattered",async()=>{
  const f=companionFixture();
  try {
    const effort="I saved for my pottery wheel by mending school uniforms on weekends.";
    const reason="I chose my pottery wheel because I wanted to make breakfast bowls for my twins.";
    const result="I’m proud. I finally bought my pottery wheel. ";
    const ask=(q:string)=>f.recall(result+"Remember "+q+"?",at(20),owner);
    f.seed("work",at(1),effort,story);
    f.seed("why",at(2),reason,story);
    const work=await ask("what it took"), meaning=await ask("what it meant to me");
    expect(work.agent_context).toContain(effort);
    expect(work.agent_context).not.toContain(reason);
    expect(meaning.agent_context).toContain(reason);
    expect(meaning.agent_context).not.toContain(effort);
    f.seed("rival",at(3),"I saved for my pottery wheel by selling my comic books.",story);
    expect((await ask("what it took")).companion?.recollections).toBeUndefined();
    f.remove("rival");
    expect((await ask("what it took")).agent_context).toBe(work.agent_context);
    f.remove("work");
    expect((await ask("what it took")).companion?.recollections).toBeUndefined();
    f.remove("why");
    expect((await ask("what it meant to me")).companion?.recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("a short budget, source change, or date cannot leave a celebration cue referring to missing evidence",async()=>{
  const f=companionFixture();
  try {
    const original=f.seed("effort",at(4),rehearsal,story);
    const read=(extra={},when=at(12))=>f.recall(question,when,{...owner,...extra});
    const full=await read();
    for (const token_budget of [0,1,20,full.tokens_used-1,full.tokens_used,full.tokens_used+1]) {
      const p=await read({token_budget});
      const fits=token_budget>=full.tokens_used;
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(p.agent_context?.includes(rehearsal)).toBe(fits);
      expect(p.agent_context?.includes("credit")).toBe(fits);
      expect(!!p.companion?.recollections).toBe(fits);
    }
    for (const day of [3,4]) expect((await read({},at(day))).companion?.recollections).toBeUndefined();
    const recorded=f.store.one("SELECT recorded_from FROM memories WHERE id=?",original.id).recorded_from;
    expect((await read({recorded_at:new Date(Date.parse(recorded)-1).toISOString()})).companion?.recollections).toBeUndefined();
    const updated="I practiced for my cello audition by playing duets with my neighbor.";
    f.seed("correction",at(6),updated,{...story,change:{type:"correction",target_ids:[original.id]}});
    const corrected=await read();
    expect(corrected.agent_context).toContain(updated);
    expect(corrected.agent_context).not.toContain(rehearsal);
    f.remove("effort"); f.remove("correction");
    expect((await read({recorded_at:full.recorded_at})).companion?.recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("the user's invitation cannot be borrowed from a quote, a task, another speaker or recent context",async()=>{
  const f=companionFixture();
  try {
    f.seed("practice",at(1),rehearsal,story);
    const noStory=async(query:string,extra={})=>{
      const p=await f.recall(query,at(14),{...owner,...extra});
      expect(p.companion?.recollections,query).toBeUndefined();
      expect(JSON.stringify(p)).not.toContain("laundry room");
      return p.companion?.response.posture;
    };
    for(const query of [news,news+" Are you proud of me?",news+" Write an email about it.", "Translate this. "+question,
      "Mira, "+question,"I’m sharing my screen. "+question,"She asked “"+question+"”",question+" No details.",
      question+" Leave the laundry room out.",question.replace("my cello","my second cello"),
      question.replace("I passed my","My sister passed her"),"I did it! Do you remember what it took?"])
      await noStory(query);
    for(const extra of [
      {companion_details:false},{unverified_speaker:undefined},{withhold_history:true},
      {unverified_speaker:true,conversation_scope:"thread"},{conversation_scope:"thread",thread_id:"away"},
      {recent_context:[{role:"user",content:"The next sentence is a quote."}]},
      {recent_context:[{role:"user",content:"My screen is being shared."}]},
      ...["task","listen","let_go","respect_boundary","safety"].map(reply_style=>({reply_style})),
    ]) await noStory(question,extra);
    await noStory(news,{recent_context:[{role:"assistant",content:"Do you remember what it took?"}]});
    for (const [ending,posture] of [["Just listen.","listen"],["Goodbye.","let_go"],
      ["Do not use my history.","respect_boundary"],["I'm in immediate danger.","safety"]])
      expect(await noStory(question+" "+ending)).toBe(posture);
    f.seed("quiet",at(2),"I prefer a quiet response to good news.",{predicate:"support_preference"});
    const quiet=await f.state(question,at(14),owner);
    expect(quiet.response.preference?.style).toBe("restrained");
    expect(quiet.response.tone).toContain("low-key");
    expect(quiet.recollections?.[0].source.event_id).toBe("practice");
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    await expect(f.recall(question,at(14),owner)).rejects.toThrow();
  } finally {f.store.close();}
});

test("late, partial, borrowed and ambiguous accounts cannot stand in for the speaker's own work",async()=>{
  const f=companionFixture();
  try {
    f.event("pending",rehearsal,at(1));
    f.seed("parent",at(1),"I stopped to watch a brass band in the park.",story);
    f.seed("other",at(2),"I practiced for my second cello audition every Saturday after dinner.",story);
    f.seed("friend",at(2),"My friend practiced for her cello audition every evening at my house.",story);
    f.seed("denied",at(2),"I never practiced for my cello audition before dinner.",story);
    f.seed("scene",at(2),"I practiced for my cello audition in a scene I wrote for class.",story);
    f.seed("draft",at(2),"I practiced for my cello audition every morning in a chapter of my new novel.",story);
    f.seed("invented",at(2),"I practiced for my cello audition before lunch according to a story my friend invented.",story);
    // Negative fixtures include deliberately ineligible rows to exercise the read fence.
    f.seed("partial",at(2),rehearsal,story,{metadata:{part_index:0,part_count:2}});
    f.seed("echo",at(3),rehearsal,story,assistant);
    f.seed("earlier",at(3),rehearsal,story,{companion_curation:false});
    f.seed("borrowed",at(4),rehearsal,story,{evidence_root_ids:["story:parent"]});
    f.seed("aside",at(5),rehearsal+" My apartment overlooks the school.",story);
    f.seed("clipped",at(6),rehearsal+" I made that up.",{...story,object:rehearsal});
    const read=()=>f.recall(question,at(12),owner);
    expect((await read()).companion?.recollections).toBeUndefined();
    f.seed("actual",at(7),rehearsal,story);
    expect((await read()).companion?.recollections?.[0]?.source.event_id).toBe("actual");
    f.store.transaction(()=>{
      for(let i=0;i<26;i++) f.seed("overlap-"+i,at(8),"I took bus "+i+" to my cello audition.",story);
    });
    expect((await read()).companion?.recollections).toBeUndefined();
  } finally {f.store.close();}
});

test("raw expiry cannot expand an invitation or hide a validated single-sentence witness",async()=>{
  for (const [prefix,eligible] of [["",true],["The hall was cold. ",false],
      ["I remember "+"many lovely things ".repeat(115)+"today. ",true]] as const) {
    const f=companionFixture();
    try {
      // Beyond 2,000 characters the retained window can begin just at
      // the statement. Curation still verifies the complete input.
      const source=f.seed("practice",at(1),prefix+rehearsal,{...story,object:rehearsal});
      f.worker.validate([source.decision],source.e,f.memory.authorize(f.actor,"wren","write"),[]);
      const read=()=>f.recall(question,at(12),owner);
      const initial=await read();
      expect(!!initial.companion?.recollections).toBe(eligible);
      expect(initial.agent_context).not.toContain("many lovely things");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      f.memory.retain();
      expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events WHERE content IS NOT NULL").n).toBe(0);
      expect((await read()).agent_context).toBe(initial.agent_context);
      f.remove("practice");
      expect((await read()).companion?.recollections).toBeUndefined();
    } finally { f.store.close(); }
  }
});

test("a supported fact keeps its place while a claimed milestone must still belong to the speaker",async()=>{
  const f=companionFixture();
  try {
    f.seed("schedule",at(1),"The mountain relay takes place in December.",{
      kind:"assertion",subject:"Mountain relay",predicate:"held_in",object:"December"});
    const source="I spent six months training for the mountain relay.";
    f.seed("training",at(2),source,story);
    const read=(who:string,token_budget=220)=>f.recall("I’m thrilled! "+who+
      " the mountain relay. Can you remind me what it took?",at(6),{...owner,token_budget});
    const both=await read("I finished");
    expect(both.context).toContain("December");
    expect(both.context).not.toContain("six months");
    expect(both.agent_context).toStartWith(both.context+"\n");
    expect(both.agent_context).toContain(source);
    const short=await read("I finished",memoryTokens(both.context));
    expect(short.agent_context).toBe(both.context);
    expect(short.companion?.recollections).toBeUndefined();
    for(const setup of ["My brother finished","They finished","I did not finish",
      "I should finish","I imagined finishing","I dreamed I finished"])
      expect((await read(setup)).companion?.recollections,setup).toBeUndefined();
  } finally {f.store.close();}
});

test("a neutral memory question checks which person prepared without adding a celebration",async()=>{
  const f=companionFixture();
  try {
    const query="I finally passed the language exam! Can you remind me how I prepared?";
    const read=()=>f.recall(query,at(6),owner);
    f.seed("child",at(1),"My daughter studied for her language exam after the kids went to bed.",story);
    expect((await read()).companion?.recollections).toBeUndefined();
    f.seed("owner",at(2),"I studied for my language exam every morning before work.",story);
    const own=await read();
    expect(own.companion?.response.posture).toBe("recollect");
    expect(own.companion?.recollections?.[0].source.event_id).toBe("owner");
    expect(own.agent_context).not.toContain("daughter");
    const task=await f.recall("When is the next language exam?",at(6),owner);
    expect(task.companion?.response.posture).toBe("task");
    expect(task.agent_context).toBe("");
  } finally {f.store.close();}
});

test("a question about another person's view cannot be answered with the user's own reason",async()=>{
  const f=companionFixture();
  try {
    const reason="they sound clear in heavy traffic";
    const goal="I chose my bronze doorbell because it sounds like the bell at the corner store.";
    const prompt="I'm excited. My bronze doorbell is here. Do you remember what you thought of it?";
    f.seed("choice",at(2),goal,story);
    const first=await f.recall(prompt,at(6),owner);
    expect(first.companion?.recollections).toBeUndefined();
    expect(first.agent_context).not.toContain("corner store");
    for (const news of ["I got my bronze doorbell.","My bronze doorbell is here.","I decided on my bronze doorbell."]) {
      const opinion=await f.recall(news+" Do you remember what you thought of it?",at(6),owner);
      expect(opinion.agent_context,news).not.toContain("corner store");
      expect(opinion.companion?.recollections).toBeUndefined();
    }
    const own=await f.recall("I got my bronze doorbell. Do you remember why it mattered to me?",at(6),owner);
    expect(own.agent_context).toContain("corner store");
    f.seed("siblings",at(2),"I joined the chess club because my sister taught me to play.",story);
    for(const q of ["why this mattered to my sister","why my sister did it"]) {
      const sibling=await f.recall("I'm excited. I joined the chess club. Can you remind me "+q+"?",at(6),owner);
      expect(sibling.companion?.recollections).toBeUndefined();
      expect(sibling.agent_context).not.toContain("my sister taught me");
    }
    f.seed("assistant",at(3),"I favor bronze doorbells because "+reason+".",
      {subject:"bronze doorbells",predicate:"agent_favors",object:reason},assistant);
    const next=await f.recall("What do you think of bronze doorbells?",at(6),owner);
    expect(next.companion?.opinions[0]?.basis[0]).toMatchObject({reason,source:{role:"assistant",event_id:"assistant"}});
    expect(next.agent_context).not.toContain("corner store");
  } finally {f.store.close();}
});
