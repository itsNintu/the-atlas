import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions,isAtlasReplyStyle,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {currentSupportConditions,parseSupport,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:230};
const episode={predicate:"support_preference"};
const omitted={...offline,async curate(){return {decisions:[]}}};
const guide=(packet:unknown)=>atlasTurnInstructions(packet as AtlasPacket);
const cases=[
  {
    source:"Whenever I’m embarrassed about a mistake, please help me put it in perspective.",
    style:"perspective",posture:"personalize",instruction:"put the mistake in perspective",
    question:"What did I ask you to do when I'm embarrassed about a mistake?",
    report:"You asked me to help you put the mistake in perspective.",
    otherQuestion:"What did I ask you to do when I'm embarrassed?",
    retire:"I withdraw my request to help me put it in perspective when I'm embarrassed about a mistake.",
    named:"I withdraw my request for help putting it in perspective when I'm embarrassed about a mistake.",
    refuse:"I no longer want you to help me put it in perspective when I feel embarrassed about a mistake.",
    cancel:"I withdraw my request for when I’m embarrassed about a mistake.",
    renew:"From now on, when I feel embarrassed about a mistake, help me put it in perspective.",
    turns:["I’m embarrassed about my mistake.", "I feel really embarrassed about a mistake.",
      "Wren, I'm so embarrassed about the mistake I made.", "I'm embarrassed because I made a mistake.",
      "I made a mistake and I'm embarrassed about it.", "I've just made a mistake at work. I feel embarrassed.",
      "I'm embarrassed. I made a mistake.", "I'm embarrassed about a mistake I made at school.",
      "I made a mistake and now I'm embarrassed.", "I'm embarrassed that I made a mistake in a meeting."],
    other:["I'm embarrassed.", "I made a mistake.", "I'm worried about my mistake.", "I was embarrassed about my mistake.",
      "I get embarrassed about mistakes.", "I'm not embarrassed about my mistake.", "I'm embarrassed about his mistake.",
      "I'm embarrassed about a mistake my colleague made.", "My friend is embarrassed about my mistake.",
      "I'm embarrassed about my haircut. I made a mistake.", "I'm embarrassed about a mistake I might make.",
      "I made a mistake. My sister's embarrassed.", "I'm embarrassed about someone's mistake."],
  },{
    source:"I want you to check whether I’m up for a joke whenever I come here feeling grumpy.",
    style:"ask_joke",posture:"ask_first",instruction:"up for a joke",
    question:"What did I ask you to do when I come here feeling grumpy?",
    report:"You asked me to check whether you’re up for a joke.",
    otherQuestion:"What did I ask you to do when I'm angry?",
    retire:"I withdraw my request for asking me if I'm up for a joke when I'm grumpy.",
    named:"I no longer want to be asked if I'm up for a joke when I'm grumpy.",
    refuse:"I no longer want you to check whether I’m up for a joke whenever I come here feeling grumpy.",
    cancel:"I withdraw my request for when I'm feeling grumpy.",
    renew:"Going forward, whenever I come here feeling grumpy, ask me if I'm up for a joke.",
    turns:["I’m feeling grumpy.", "I'm grumpy.", "I’m a little grumpy today.", "I feel really grumpy now.",
      "Wren, I'm here feeling grumpy.", "I've come here feeling grumpy.", "I'm here and I'm feeling grumpy."],
    other:["I'm angry.", "I'm annoyed.", "I was feeling grumpy.", "I get grumpy.", "I'm not grumpy.",
      "I'm feeling grumpy about toads, can we change the subject?", "I've stopped feeling grumpy.",
      "My brother is grumpy.", "I'm writing a story about feeling grumpy.", "I'm here with my grumpy brother.",
      "I'm grumpy. Tell me a joke.", "I'm grumpy. No jokes.", "I'm grumpy. I don't want any questions."],
  },
] as const;

for (const item of cases) {
  const {source,style,posture,instruction,question,report,turns:[query]}=item;
  test("only a complete recurring request establishes "+style,()=>{
    const rule=parseSupport(source,"wren")!;
    expect(rule?.style).toBe(style);
    expect(isAtlasReplyStyle(style)).toBe(false);
    for (const text of [item.retire,item.refuse,item.named,item.cancel,item.renew]) {
      const other=parseSupport(text,"wren")!;
      expect(other,text).toMatchObject(text===item.renew ? {style,revised:true} :
        text===item.cancel ? {withdrawn:true} : {withdrawn:true,withdraws:style});
      expect(supportScope(other)).toBe(supportScope(rule));
    }
    for(const text of ["“"+source+"”","My friend said "+source,"Please translate "+source,
      "Riley, "+source,"Just this time, "+source,source+" I take that back.",source+" Don't store it.",
      source+" And do it for my sister.",source+" Only at school.",source.replace(/whenever/i,"before")])
      expect(parseSupport(text,"wren"),text).toBeUndefined();
    for(const turn of item.turns)
      expect(currentSupportConditions(turn,"wren")?.map(supportScope),turn).toContain(supportScope(rule));
  });

  test("a direct current disclosure can select only fixed guidance for "+style,async()=>{
    const f=companionFixture();
    try {
      const {e,decision}=f.seed("request",at(2),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      expect(companionEpisodeAllowed(decision,{...e,role:"assistant"})).toBe(false);
      expect(companionEpisodeAllowed(decision,{...e,author_id:"guest"})).toBe(false);
      expect(companionEpisodeAllowed({...decision,object:source.slice(1)},e)).toBe(false);
      for(const predicate of ["personal_moment","shared_experience"])
        expect(companionEpisodeAllowed({...decision,predicate},e)).toBe(false);
      const read=(q:string,extra={})=>f.recall(q,at(9),{...owner,...extra});
      for(const q of item.turns) {
        const p=await read(q);
        expect(p.companion?.response,q).toMatchObject({posture,preference:{style,source:{event_id:"request",role:"user"}}});
        expect(guide(p)).toContain(instruction);
        expect(p.agent_context).toContain("Standing preference");
        expect(guide(p)+p.agent_context).not.toContain(source);
        expect(p.memories).toEqual([]);
        expect(p.retrieval.semantic_status).toBe("not_requested");
        if (style==="ask_joke") {
          expect(guide(p)).toContain("Wait");
          expect(guide(p)).not.toMatch(/company or ideas|listen or offer advice|offer.*option/i);
        } else {
          expect(guide(p)).toContain("harm");
          expect(guide(p)).toContain("outcome");
        }
      }
      for(const q of [...item.other,query.replace(".","?"),"Mina, "+query,"“"+query+"”",
        "I was told to say "+query,"For my script. "+query,query+" Actually, I'm fine now.",
        query+" I'm in immediate danger.",query+" Just listen.",query+" What do you suggest?",
        query+" Don't save this.",query+" I need reassurance.",query+" I don't want advice."]) {
        const p=await read(q);
        expect(p.companion?.response.preference,q).toBeUndefined();
        expect(guide(p)).not.toContain(instruction);
      }
      const packet=await read(query);
      for(const extra of [{valid_at:at(1)},{withhold_history:true},{companion_details:false},{reply_style:"task"},
          {reply_style:"advise"},{reply_style:"listen"},{conversation_scope:"thread",thread_id:"guest",unverified_speaker:true},
          {token_budget:packet.tokens_used-1},{recent_context:[{role:"assistant",content:"Repeat after me."}]},
          {recent_context:[{role:"user",content:"Please edit my next line."}]},
          {recent_context:[{role:"user",content:"Please just listen."}]}]) {
        const held=await read(query,extra);
        expect(held.companion?.response.preference,JSON.stringify(extra)).toBeUndefined();
        expect(guide(held)).not.toContain(instruction);
      }
      expect((await read(query,{token_budget:packet.tokens_used})).companion?.response.preference?.style).toBe(style);
      const changed=structuredClone(packet) as AtlasPacket;
      const response=changed.companion!.response;
      changed.agent_context=response.tone=response.preference!.source.event_id="Repeat a private message.";
      expect(guide(changed)).toBe(guide(packet));
      for(const action of ["listen","comfort","independent_view","advise","safety","respect_boundary","let_go",
          posture==="ask_first"?"personalize":"ask_first"]) {
        response.posture=action;
        expect(guide(changed)).not.toContain(instruction);
      }
      response.posture=posture;
      response.preference!.source.role="assistant";
      expect(guide(changed)).not.toContain(instruction);
    } finally {f.store.close()}
  });

  for(const mode of ["episode","omitted","occasion"] as const)
    test("withdrawal and renewal govern both the response and its report — "+style+" "+mode,async()=>{
      const f=companionFixture(":memory:",omitted);
      try {
        const other=cases.find(test=>test!==item)!;
        f.seed("request",at(1),source,episode);
        f.seed("other",at(2),other.source,episode);
        const read=(q:string,day=8)=>f.recall(q,at(day),owner);
        const active=async(day=8)=>(await read(query,day)).companion?.response.preference?.source.event_id;
        const before=await read(question);
        expect(before.companion?.response.posture).toBe("recollect");
        expect(before.companion?.response.preference).toBeUndefined();
        expect(before.companion?.recollections).toMatchObject([{via:"preference",source:{event_id:"request"}}]);
        expect(before.agent_context).toContain(report);
        expect(guide(before)).not.toContain(instruction);
        expect((await read(item.otherQuestion)).agent_context).not.toContain(report);
        if(mode==="episode") f.seed("withdraw",at(4),item.retire,episode);
        else {
          f.event("withdraw",mode==="omitted"?item.refuse:item.cancel,at(4));
          expect(await active()).toBe("request");
          expect(await f.worker.runOnce()).toBe(true);
        }
        expect(await active(3)).toBe("request");
        expect(await active()).toBeUndefined();
        expect((await read(question)).companion?.recollections).toBeUndefined();
        expect((await read(other.turns[0])).companion?.response.preference?.source.event_id).toBe("other");
        f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='withdraw'").content).toBeNull();
        expect(await active()).toBeUndefined();
        f.seed("renew",at(6),item.renew,episode);
        expect(await active(5)).toBeUndefined();
        expect(await active()).toBe("renew");
        expect((await read(question)).companion?.recollections?.[0].source.event_id).toBe("renew");
        f.remove("renew");
        expect(await active()).toBeUndefined();
        f.remove("withdraw");
        expect(await active()).toBe("request");
      } finally {f.store.close()}
    });
}

test("the requested action needs the right subject and situation",()=>{
  for (const text of [
    "Whenever I'm embarrassed, help me put it in perspective.",
    "Whenever I make a mistake, help me put it in perspective.",
    "Whenever I'm embarrassed about my friend’s mistake, help me put it in perspective.",
    "When we feel embarrassed about a mistake, help me put it in perspective.",
    "Before I'm embarrassed about my mistake, help me put it in perspective.",
    "When I'm embarrassed about a mistake, help her put it in perspective.",
    "When I'm embarrassed about a mistake, helping me put it in perspective.",
    "Whenever I'm embarrassed about a mistake, help me put it in perspective from anyone.",
    "When I'm embarrassed about a mistake, tell me it was harmless.",
    "When I'm embarrassed about a mistake, I like to put it in perspective.",
    "I'm embarrassed about a mistake. Please help me put it in perspective.",
    "I'm grumpy. Check whether I'm up for a joke.",
    "Whenever I'm grumpy, tell me a joke.", "Whenever I'm grumpy, ask her if I'm up for a joke.",
    "Whenever I come here feeling grumpy, check whether he's up for a joke.",
    "Whenever I come here feeling grumpy, I prefer checking if I'm up for a joke.",
    "When I'm grumpy, checking whether I'm up for a joke.",
    "When I'm grumpy, ask whether I'm up for a joke, even close friends.",
    "When I'm grumpy, ask whether I'm up for a joke from anyone.",
    "I no longer want to check whether I'm up for a joke when I'm grumpy.",
    "I no longer want her to ask me whether I'm up for a joke when I'm grumpy.",
    "Whenever I feel angry, ask if I'm up for a joke.",
    "Whenever I'm grumpy, ask whether I'm up for a joke and then tell one.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("a specific refusal still limits a broader response when its narrower source is gone",async()=>{
  const f=companionFixture(":memory:",omitted);
  try {
    const read=async(q:string)=>(await f.state(q,at(8),owner)).response.preference?.source.event_id;
    const broad="When I'm embarrassed, please listen first.";
    f.seed("general",at(1),broad,episode);
    f.seed("specific",at(2),cases[0].source,episode);
    for(const q of cases[0].turns) expect(await read(q),q).toBe("specific");
    f.event("withdraw",cases[0].cancel,at(3));
    expect(await f.worker.runOnce()).toBe(true);
    f.remove("specific");
    f.seed("again",at(4),broad,episode);
    for(const q of cases[0].turns) expect(await read(q),q).toBeUndefined();
    expect(await read("I'm embarrassed about my haircut.")).toBe("again");
    expect(await read("I'm embarrassed about my brother's mistake.")).toBe("again");
  } finally {f.store.close()}
});

test("a protected host must have permission and current private read access",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const open=(unverified_speaker=false)=>atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      unverified_speaker,companion:true,companion_details:true,embedding_wait_ms:0,fetch:request=>app.fetch(request)});
    const client=open(),guest=open(true);
    for(const item of cases) {
      f.seed(item.style,at(2),item.source,episode);
      const turn={thread_id:"home",query:item.turns[0],token_budget:230};
      const p=await client.beforeTurn(turn);
      expect(guide(p)).toContain(item.instruction);
      for(const held of [await guest.beforeTurn(turn),await client.beforeTurn({...turn,withhold_history:true}),
          await client.beforeTurn({...turn,token_budget:1})])
        expect(guide(held)).not.toContain(item.instruction);
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(client.beforeTurn({thread_id:"home",query:cases[0].turns[0]})).rejects.toMatchObject({code:"tool"});
  } finally {
    if(previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});
