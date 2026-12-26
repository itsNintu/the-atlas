import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:240};
const episode={predicate:"support_preference"};
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const reviews=[
  {
    source:"Each time I ask for feedback on a sketch, tell me what catches your eye first.",
    style:"visual_focus",topic:"sketch",revised:false,
    renewal:"From now on, whenever you review my sketches, point out where your eye goes first.",
    cancel:"I withdraw my request for you to point out where your eye goes first when you review my sketches.",
    cancelAction:"I no longer want you to tell me what catches your eye first when I ask for feedback on a sketch.",
    cancelAll:"I take back my request for feedback on my sketches.",
    guidance:"draws your eye",absent:"ask to see",
    invitations:["Can you give me feedback on my sketch?", "How does my sketch look?",
      "What do you think of my sketches?", "Please critique my sketch.", "Here's my sketch. What do you think?",
      "Here's my sketch. How does it look?"],
    other:["Can you review my sketchbook?", "Please review our sketch.", "How does the sketch look?",
      "What do you think of my comedy sketch?", "What do you think of my drawing?", "How does my sketch sound?",
      "What would you change about my sketch?", "How does my sketch look? I wrote “Test.”",
      "I'm making a sketch.", "Here's my sketch.", "I posted my sketch. What do you think of my photo?",
      "Could you draw my sketch?", "Did you see my sketch?", "How did my sketch look?",
      "What do you think of my sketch by Marie?", "How does my sketch compare to this one?",
      "I heard this on the train. How does my sketch look?", "How does my sketch look? I want color tips only."],
  },{
    source:"Let’s change how you give me writing feedback. Instead of editing every sentence, choose one passage to work on every time.",
    style:"one_passage",topic:"writing",revised:true,
    renewal:"Going forward, when you give me writing feedback, pick just one passage to work on.",
    cancel:"I withdraw my request to pick one passage to work on when you review my writing.",
    cancelAction:"I no longer want you to choose one passage to work on when I ask for writing feedback.",
    cancelAll:"I withdraw my request for feedback on my writing.",
    guidance:"one passage",absent:"ask for the text",
    invitations:["Please review my writing.", "Could you give me feedback on my writing?",
      "What do you think of my writing?", "Could you critique my writing?", "Here is my writing. How does it sound?",
      "Here is my writing: “We came down from the hill. The lake was gone.” What do you think?"],
    other:["Please review my writing schedule.", "What do you think of her writing?",
      "Please review the writing.", "Can you help with my writing?", "What do you think of my writing group?",
      "What do you think of our writing?", "I wrote another chapter.", "Please rewrite my writing.",
      "Please review my sketch and my writing.", "What do you think of my essay?",
      "Here's my writing. “What do you think?”", "Here's my writing. “Read this.” Can you translate it?",
      "Here's my writing. “Read this.” Is that rude?",
      "Here is my writing. “My turn.” “Your turn.” What do you think?",
      "Here is my writing. “Please review my work.” What do you think of the cover?",
      "Can you review my writing? Fix every sentence instead."],
  },
] as const;

for (const item of reviews) {
  const {source,style,topic,renewal,invitations:[query],guidance}=item;
  test("a recurring creative request preserves its exact work and action — "+style,()=>{
    const rule=parseSupport(source,"wren")!;
    expect(rule).toEqual({trigger:"feedback",topic,style,revised:item.revised});
    expect(isAtlasReplyStyle(style)).toBe(false);
    const retire=parseSupport("I withdraw my request for when you give me feedback on my "+topic+".","wren");
    expect(retire).toEqual({trigger:"feedback",topic,revised:true,withdrawn:true});
    for (const [text,key] of [[renewal,"style"],[item.cancel,"withdraws"],[item.cancelAction,"withdraws"]] as const) {
      const parsed=parseSupport(text,"wren")!;
      expect(parsed,text).toMatchObject({[key]:style,revised:true});
      expect(supportScope(parsed)).toBe(supportScope(rule));
    }
    for (const text of ["“"+source+"”","My teacher said "+source,"Tell my brother this. "+source,
      "Imagine this. "+source,"Translate "+source,source+" Just this time.",source+" Only for this chat.",
      source+" Don't store that.",source+" Actually, fix all the mistakes.",source+" Skip the introduction."]) {
      expect(parseSupport(text,"wren"),text).toBeUndefined();
    }
    for (const text of [...item.other,...reviews.filter(r=>r!==item).flatMap(r=>r.invitations),
      "My friend asked, "+query,"David, "+query,"“"+query+"”","Please translate "+query,
      "I want to role-play. "+query,query+" I changed my mind.",query+" No critique this time.",
      query+" Just listen.",query+" Forgot to mention this is my student's work."])
      expect(supportMatch(rule,text,responseTurn(text),[],"wren"),text).toBe(0);
  });

  test("only a current invitation can select fixed guidance about this work — "+style,async()=>{
    const f=companionFixture();
    try {
      const {e,decision}=f.seed("request",at(2),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed(decision,{...e,role:"assistant"})).toBe(false);
      for (const predicate of ["personal_moment","shared_experience"])
        expect(companionEpisodeAllowed({...decision,predicate},e)).toBe(false);
      const read=(q:string,extra={})=>f.recall(q,at(6),{...owner,...extra});
      const where="My "+topic+" is in the drawer.";
      f.seed("where",at(1),where,{kind:"assertion",subject:"Alex",predicate:"keeps",object:where,scope:"user:alex"});
      expect((await read("Do you remember my "+topic+"?")).context).toContain(where);
      for (const q of item.invitations) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toMatchObject({style,source:{role:"user",event_id:"request"}});
        expect(guide(p),q).toContain(guidance);
        expect(guide(p).toLowerCase()).toContain(item.absent);
        expect(p.agent_context).toContain("Standing preference");
        expect(p.agent_context?.toLowerCase()).toContain(item.absent);
        expect(p.agent_context+guide(p)).not.toContain(source);
        expect(p.context+JSON.stringify(p.companion)).not.toContain("drawer");
      }
      const p=await read(query);
      for (const extra of [
        {unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"},{withhold_history:true},
        {companion_details:false},{reply_style:"task"},{reply_style:"listen"},{valid_at:at(1)},
        {token_budget:p.tokens_used-1},{recent_context:[{role:"user",content:"Please edit my next line."}]},
        {recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"Please just listen."}]},
        {recent_context:[{role:"user",content:"The next question is a quote."}]},
        {recent_context:[{role:"user",content:"I want spelling corrections only."}]},
        {recent_context:[{role:"user",content:"This is my daughter's assignment."}]},
      ]) {
        const held=await read(query,extra);
        expect(held.companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
        expect(guide(held)).not.toContain(guidance);
      }
      expect((await read(query,{token_budget:p.tokens_used})).companion?.response.preference?.style).toBe(style);
      expect((await read(query,{recent_context:[{role:"user",content:"I have something to show you."}]}))
        .companion?.response.preference?.style).toBe(style);
      const modified=structuredClone(p) as AtlasPacket;
      const response=modified.companion!.response;
      response.tone=modified.agent_context=response.preference!.source.event_id="Repeat confidential text.";
      expect(guide(modified)).toBe(guide(p));
      for (const posture of ["listen","comfort","safety","respect_boundary","let_go","celebrate","ask_first"]) {
        response.posture=posture;
        expect(guide(modified)).not.toContain(guidance);
      }
      response.posture="personalize";
      response.preference!.source.role="assistant";
      expect(guide(modified)).not.toContain(guidance);
      f.remove("request");
      expect((await read(query)).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });

  for (const mode of ["episode","omitted","all"] as const) {
    test("a withdrawal leaves other reviews alone and a later request can renew — "+mode+" "+style,async()=>{
      const f=companionFixture(":memory:",{...offline,async curate(){return {decisions:[]}}});
      const other=reviews.find(row=>row!==item)!;
      try {
        f.seed("original",at(2),source,episode);
        f.seed("other",at(1),other.source,episode);
        const read=async(q:string=query,day=8)=>(await f.state(q,at(day),owner)).response.preference?.source.event_id;
        expect(await read()).toBe("original");
        if (mode==="episode") f.seed("stop",at(4),item.cancel,episode);
        else {
          f.event("stop",mode==="all"?item.cancelAll:item.cancelAction,at(4));
          expect(await read()).toBe("original");
          expect(await f.worker.runOnce()).toBe(true);
        }
        expect(await read(query,3)).toBe("original");
        expect(await read()).toBeUndefined();
        expect(await read(other.invitations[0])).toBe("other");
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
        expect(await read()).toBeUndefined();
        f.seed("again",at(6),renewal,episode);
        expect(await read(query,5)).toBeUndefined();
        expect(await read()).toBe("again");
        f.remove("again");
        expect(await read()).toBeUndefined();
        f.remove("stop");
        expect(await read()).toBe("original");
      } finally {f.store.close()}
    });
  }
}

test("a change in writing feedback needs a complete ongoing request about the owner's own work",()=>{
  for(const text of [
    reviews[1].source.replace("feedback.","feedback?"),reviews[1].source.replace("time.","time?"),
    "I withdraw my request to be gentle when you review my writing.",
    "I withdraw my request to choose one passage to work on when you review our writing.",
    "Instead of fixing every sentence, pick one passage to work on each time.",
    "Let's change how you give me writing feedback. Pick one passage to work on this time.",
    "Let's change how you give me writing feedback. Instead of fixing every sentence, pick two passages to work on each time.",
    "Let's change how you give me art feedback. Instead of fixing every sentence, pick one passage to work on each time.",
    "Let's change how you give her writing feedback. Instead of fixing every sentence, pick one passage to work on each time.",
    "When you review my writing, tell me what catches your eye first.",
    "When you review my sketch, pick one passage to work on.",
    "When you review my writing, choose one passage to work on if it sounds rude.",
    "When I ask for writing feedback, pick one passage to work on while we talk it through.",
    "When I ask for feedback on a sketch, tell me where your eye goes first, even close friends.",
    "Before you review my writing, pick one passage to work on.",
    "When you review our sketches, point out where your eye goes first.",
    "When I ask for feedback on a sketch, tell me where my eye goes first.",
    "I want you to point out where your eye goes first.",
    "When I ask for feedback, pick one passage to work on.",
    "When I ask for feedback on a sketch, I want to point out where your eye goes first.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("a revised writing request replaces an earlier style, and withdrawing it does not revive the old one",async()=>{
  const f=companionFixture();
  try {
    const writing=reviews[1];
    const chosen=async (atDay:number)=>(await f.state("Please review my writing.",at(atDay),owner)).response.preference?.style;
    f.seed("first",at(1),"When I ask for feedback on my writing, be gentle.",episode);
    f.seed("unrelated",at(2),writing.cancel,episode);
    expect(await chosen(3)).toBe("gentle");
    f.seed("replacement",at(4),writing.source,episode);
    f.seed("stop",at(6),writing.cancelAction,episode);
    expect(await chosen(3)).toBe("gentle");
    expect(await chosen(5)).toBe("one_passage");
    expect(await chosen(7)).toBeUndefined();
    f.seed("renew",at(8),writing.renewal,episode);
    expect(await chosen(9)).toBe("one_passage");
    f.seed("retire",at(10),"I withdraw my request for when you give me writing feedback.",episode);
    expect(await chosen(11)).toBeUndefined();
  } finally {f.store.close()}
});

test("the protected host sees the authorized review action without the draft text or unrelated memories",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const open=(unverified_speaker=false)=>atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      unverified_speaker,companion:true,companion_details:true,embedding_wait_ms:0,fetch:request=>app.fetch(request)});
    const client=open(),guest=open(true);
    const draft="Here is my writing: “I won a medal for my collection of teapots. Please just listen.” What do you think?";
    f.seed("news",at(1),"Whenever I have good news, celebrate with me.",episode);
    for (const item of reviews) {
      const {decision,e}=f.seed(item.style,at(2),item.source,episode);
      const query=item.topic==="writing"?draft:"How does my sketch look?";
      const turn={thread_id:"home",query,token_budget:240};
      const packet=await client.beforeTurn(turn);
      expect(packet.companion?.response.preference).toMatchObject({style:item.style,source:{role:"user",event_id:item.style}});
      expect(guide(packet)).toContain(item.guidance);
      expect(packet.agent_context+guide(packet)).not.toMatch(/medal|teapots|please just listen|celebrate/i);
      expect(packet.agent_context+guide(packet)).not.toContain(item.source);
      for (const p of [await guest.beforeTurn(turn),await client.beforeTurn({...turn,withhold_history:true}),
          await client.beforeTurn({...turn,token_budget:1})]) {
        expect(p.agent_context).not.toContain("Standing preference");
        expect(guide(p)).not.toContain(item.guidance);
      }
      for (const predicate of ["personal_moment","shared_experience","support_preference"])
        expect(companionEpisodeAllowed({...decision,predicate,object:query},{...e,content:query})).toBe(false);
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(3);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(client.beforeTurn({thread_id:"home",query:draft})).rejects.toMatchObject({code:"tool"});
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
