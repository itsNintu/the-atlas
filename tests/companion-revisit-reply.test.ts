import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const topic="guided tours",reason="visitors can learn the history";
const reply="I favor "+topic+" because "+reason+".";
const claim={predicate:"agent_favors",subject:topic,object:reason};
const story="I dropped my camera on the coastal walk at the stone arch.";
const incident="Do you remember when I dropped my camera on the coastal walk";
const first=incident+" and what you said about "+topic+"?";
const question="What did you say about "+topic+"?";
const detail="Can you also remind me where I dropped my camera on the coastal walk?";
const second=question+" "+detail;

function visit() {
  const f=companionFixture();
  const storySource=(id:string,passage=story)=>f.seed(id,at(2),passage,{predicate:"personal_moment"});
  const view=(id:string,extra={},text=reply)=>f.seed(id,at(3),text,claim,{...assistant,...extra});
  const read=async(query:string,extra={})=>await f.recall(query,at(9),
    {companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:220,...extra}) as AtlasPacket;
  f.seed("related",at(1),"I oppose guided tours for children because they need breaks.",
    {predicate:"agent_opposes",subject:topic+" for children",object:"they need breaks"},assistant);
  storySource("other","I dropped my camera on the forest walk at the beech tree.");
  return {...f,read,view,storySource};
}

test("an incident and a paraphrase of one earlier reply retain separate sources and withdrawal",async()=>{
  for(const order of [["story","reply"],["reply","story"]]) {
    const f=visit();
    try {
      f.storySource("story");
      f.view("reply");
      const live=new Set(order);
      for(const id of [undefined,...order]) {
        if (id) {f.remove(id);live.delete(id);}
        for(const q of [first,second,incident+"? "+question]) {
          const p=await f.read(q);
          expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],q).toEqual(live.has("story")?["story"]:[]);
          expect(p.companion?.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)),q).toEqual(live.has("reply")?["reply"]:[]);
          expect(p.agent_context.includes(story)).toBe(live.has("story"));
          expect(p.agent_context.includes(reason)).toBe(live.has("reply"));
          expect(p.agent_context).not.toMatch(/children|breaks|beech|forest/);
          expect(p.companion?.response.paired_history).toBe(true);
          expect(p.companion?.verification).toBeUndefined();
          expect(p.memories).toEqual([]);
          const which=live.has("reply") ? live.has("story")?"both":"opinion" : live.has("story")?"account":"neither";
          expect(atlasTurnInstructions(p),q).toBe(pairedHistoryGuidance[which]);
        }
      }
    } finally {f.store.close();}
  }
});

test("a direct earlier reply must be original, current, complete and unique even beside a valid incident",async()=>{
  const f=visit();
  try {
    f.storySource("story");
    let calls=0;
    f.memory.reader={enabled:()=>true,async score(){calls++;return undefined;}};
    const unknown=async()=>{
      for(const q of [first,second]) {
        const p=await f.read(q);
        expect(atlasTurnInstructions(p),q).toBe(pairedHistoryGuidance.account);
        expect(p.companion?.opinions).toEqual([]);
        expect(JSON.stringify(p)).not.toMatch(/visitors can learn|children|breaks/);
      }
    };
    f.view("one");
    f.view("two");
    await unknown();
    f.remove("two");
    expect(atlasTurnInstructions(await f.read(first))).toBe(pairedHistoryGuidance.both);
    f.view("one",{revision:2});
    await unknown();
    f.remove("one",3);
    for (const [i,extra] of [{metadata:{part_count:2}},{causal_parent_ids:["story:story"]},
      {evidence_root_ids:["story:story"]},{metadata:{conversation_audience:"thread"}}].entries()) {
      const id="other-"+i;
      f.view(id,extra);
      await unknown();
      f.remove(id);
    }
    f.view("script",{},"Here is the script. "+reply);
    await unknown();
    f.remove("script");
    f.view("expired");
    f.store.run("UPDATE memory_events SET content=NULL WHERE event_id='expired'");
    await unknown();
    expect(calls).toBe(0);
    f.memory.reader=undefined;
    expect((await f.read("What do you think of "+topic+"?")).agent_context).toContain(reason);
  } finally {f.store.close();}
});

test("only the requested event can supply a location, with no substitution from another sentence",async()=>{
  const f=visit();
  try {
    f.view("reply");
    for(const [i,text] of ["I dropped my camera on the coastal walk.",
      "I dropped my camera on the coastal walk. My bag was at the stone arch.",
      "My friend dropped my camera on the coastal walk at the stone arch.",
      "I dropped my camera on the forest walk at the stone arch. I enjoyed the coastal walk.",
      "I dropped my camera on the coastal walk after lunch.",
      "I dropped my camera on the coastal walk at the stone arch or the marina.",
      "I dropped my camera on the coastal walk at the stone arch. I lied about that.",
      "I dropped my camera on the coastal walk at the stone arch. My father passed away."].entries()) {
      f.storySource("story-"+i,text);
      const p=await f.read(second);
      expect(atlasTurnInstructions(p),text).toBe(pairedHistoryGuidance.opinion);
      expect(p.companion?.recollections).toBeUndefined();
      f.remove("story-"+i);
    }
    f.storySource("story");
    f.storySource("rival","I dropped my camera on the coastal walk near the rest area.");
    expect(atlasTurnInstructions(await f.read(second))).toBe(pairedHistoryGuidance.opinion);
  } finally {f.store.close();}
});

test("a condition or time cannot compete with a place or take its place after withdrawal",async()=>{
  const f=visit();
  try {
    f.view("reply");
    const seen:string[]=[];
    f.memory.reader={enabled:()=>true,async score(request){seen.push(...request.texts);return undefined;}};
    const report=(end:string)=>"I dropped my camera on the coastal walk "+end+".";
    const contexts=["in the rain","in the dark","in a split second","in the middle","on the way",
      "by a stroke of luck","on an impulse","at a dangerous speed","under a lot of pressure",
      "in a fit of anger","in the confusion","in the rehearsal","in a fictional scene","at the solstice"];
    for (const [i,end] of contexts.entries()) f.storySource("context-"+i,report(end));
    for (const [i,place] of ["in a rain shelter","in a dark room","at the end of the pier","near a play area",
      "in a film studio","at the stone arch","by the sound barrier"].entries()) {
      const id="spot-"+i;
      f.storySource(id,report(place));
      const p=await f.read(second);
      expect(p.companion?.recollections?.map(r=>r.source.event_id),place).toEqual([id]);
      expect(p.agent_context).toContain(report(place));
      expect(atlasTurnInstructions(p)).toBe(pairedHistoryGuidance.both);
      f.remove(id);
      const after=await f.read(second);
      expect(atlasTurnInstructions(after),place).toBe(pairedHistoryGuidance.opinion);
      expect(after.companion?.recollections).toBeUndefined();
      expect(JSON.stringify(after)).not.toMatch(/spot-|context-\d/);
    }
    // An explicit request for a story can still be answered with
    // a weather report even if that report contains no location.
    for (let i=1;i<contexts.length;i++) f.remove("context-"+i);
    expect((await f.read(first)).agent_context).toContain(report("in the rain"));
    expect(seen).toEqual([]);
  } finally {f.store.close();}
});

test("imagined trips and a speaker's explicit guesses cannot stand in for a reported incident",async()=>{
  const f=visit();
  try {
    f.view("reply");
    const action="I dropped my camera on the coastal walk";
    for (const [i,end] of [" in my imagination."," in a short film."," in a film I watched."," in a computer game.",
      " and then woke up.",". I was only acting.",". I was guessing about the walk."].entries())
      f.storySource("staged-"+i,action+end);
    for (const [i,end] of [" at the film festival."," after a dress rehearsal.",". I woke up early that day.",
      ". I put a note in a book."].entries()) {
      const id="report-"+i;
      f.storySource(id,action+end);
      const packet=await f.read(first);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id),end).toEqual([id]);
      expect(packet.agent_context).toContain(action+end);
      f.remove(id);
      const after=await f.read(first);
      expect(atlasTurnInstructions(after)).toBe(pairedHistoryGuidance.opinion);
      expect(JSON.stringify(after)).not.toMatch(/staged-\d|report-\d/);
    }
  } finally {f.store.close();}
});

test("a quote, a staged line, another speaker or an ineligible host cannot invite a paired lookup",async()=>{
  const f=visit();
  try {
    f.storySource("story");
    f.view("reply");
    for(const q of [first.replace("what you said","exactly what you said"),first.replace("said","said verbatim"),
      first.replace("said","said to me"),first.replace("tours?","tours word for word?"),
      first.replace("you said","you said about the park or"),"Mara, "+first,first.replace("tours?","tours, Mara?"),"Translate this. "+second,
      second.replace("did you say","exactly did you say"),second.replace("say","say to us"),
      second.replace("guided tours","that"),second.replace("guided tours","a script or guided tours"),
      second.replace("remind me","translate for me"),second+" Never mind.",second+" Quote your exact words.",
      "I’m sharing my screen. "+second]) {
      const p=await f.read(q);
      expect(p.agent_context,q).not.toMatch(/stone arch|visitors can learn/);
      expect(p.companion?.response.paired_history,q).toBeUndefined();
    }
    for (const q of [first,second]) for(const extra of [{session_start:true},{withhold_history:true},
      {companion_details:false},{unverified_speaker:undefined},{reply_style:"listen"},{valid_at:at(5)},
      {recorded_at:at(8)},{conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread"},
      {recent_context:[{role:"user",content:"You’re the new conductor."}]},
      {recent_context:[{role:"assistant",content:"The next line is for our play."}]},{token_budget:5}]) {
      const p=await f.read(q,extra);
      expect(p.agent_context,JSON.stringify(extra)).not.toMatch(/stone arch|visitors can learn/);
      expect(p.companion?.response.paired_history).toBeUndefined();
    }
    expect((await f.read(question)).companion?.verification).toMatchObject({target:"assistant_statement",status:"related_source"});
    f.event("visitor","Hello there.",at(5),{author_id:"visitor"});
    for (const q of [first,second]) {
      const p=await f.read(q);
      expect(JSON.stringify(p)).not.toMatch(/stone arch|visitors can learn/);
      expect(p.companion?.response.paired_history).toBeUndefined();
    }
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read'",f.actor.id);
    await expect(f.read(first)).rejects.toMatchObject({status:403});
  } finally {f.store.close();}
});

test("a tight packet cannot carry a detached reason or source in either strict paired read",async()=>{
  const f=visit();
  try {
    const storyId="requested-event",replyId="checked-reply";
    const account=f.storySource(storyId),view=f.view(replyId);
    const speaker=f.storySource("personal-choice","I support guided tours because I like to hear old stories.");
    const comparison="Can you compare our reasons for guided tours?";
    for (const query of [first,comparison]) {
      const full=await f.read(query);
      expect(full.companion?.response.opinions_included).toBe(1);
      const states=new Set<string>();
      for(const response_format of ["full","native-v1"]) for(const token_budget of [0,1,20,45,60,75,90,full.tokens_used]) {
        const p=await f.read(query,{token_budget,response_format});
        const included=p.companion?.response.included;
        const seen=JSON.stringify(p);
        expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
        expect(p.companion?.opinions.length??0).toBe(p.companion?.response.opinions_included??0);
        expect(seen.includes(view.id)).toBe(!!included);
        expect(seen.includes(replyId)).toBe(!!included);
        expect(seen.includes(reason)).toBe(!!included);
        const storyIncluded=!!p.companion?.recollections?.length;
        expect(seen.includes(query===first ? account.id : speaker.id)).toBe(storyIncluded);
        if (!included) {
          expect(atlasTurnInstructions(p)).toBe("");
          expect(p.agent_context).toBe("");
          expect(p.companion?.response.tone??"").toBe("");
          expect(seen).not.toMatch(/stone arch|guided tours|personal-choice|requested-event/);
          expect(p.companion?.grounding.sources??[]).toEqual([]);
        }
        states.add(!included ? "empty" : storyIncluded ? "both" : "view");
      }
      expect(states).toEqual(new Set(["empty","view","both"]));
    }
    const check=await f.read(question,{token_budget:1});
    expect(check.companion?.verification).toEqual({target:"assistant_statement",status:"unverified",sources:[]});
    expect(check.companion?.opinions).toEqual([]);
    const ordinary=await f.read("What do you think of "+topic+"?",{token_budget:1});
    expect(ordinary.agent_context).toBe("");
    expect(ordinary.companion?.opinions[0]?.basis[0]?.source.memory_id).toBe(view.id);
  } finally {f.store.close();}
});

test("mentioning when the speaker asked something leaves a standalone statement check intact",async()=>{
  const f=visit();
  try {
    f.view("direct");
    const p=await f.read("What did you say when I asked about guided tours?");
    expect(p.companion?.verification).toEqual({target:"assistant_statement",status:"unverified",sources:[]});
    expect(p.companion?.response.paired_history).toBeUndefined();
  } finally {f.store.close();}
});
