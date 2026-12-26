import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {companionEpisodeAllowed,directView,viewpointPredicates} from "../src/companion-contract.ts";
import {directedView} from "../src/companion-echo.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

const subject="daylight lamps",predicate="agent_favors",reason="they reduce glare";
const head="I prefer "+subject+". ",reply=head+"I like how "+reason+".";
const question="What do you think of "+subject+"?";
const claim={kind:"episode" as const,scope:"agent:wren",object_entity:false,subject,predicate,object:reason};
const speaker={...assistant,agent_id:"wren",content:reply};

test("two complete statements can explicitly connect one position to one reason",()=>{
  for (const [text,side,topic,explanation] of [
    [reply,predicate,subject,reason],[reply,predicate,subject,"I like how "+reason+"."],
    ["I would choose folded maps. My reason is that they save space.","agent_favors","folded maps","they save space."],
    ["I’d pick the tram. That's because it stays clear of traffic.","agent_favors","the tram","it stays clear of traffic"],
    ["I support footpaths. I appreciate that they improve access.","agent_favors","footpaths","they improve access"],
    ["I prefer a chalk line. I like how it softens borders.","agent_favors","a chalk line","it softens borders"],
    ["I oppose tall fences. I hate how they block the view.","agent_opposes","tall fences","they block the view"],
    ["I dislike polished stone. I’m worried that it increases the risk.","agent_opposes","polished stone","it increases the risk"],
  ]) {
    expect(directView(text,side,topic,explanation),text).toBe(true);
    for(const wrong of viewpointPredicates.filter(p=>p!==side)) expect(directView(text,wrong,topic,explanation),text).toBe(false);
    expect(directView(text,side,topic,explanation.split(" ").slice(1).join(" "))).toBe(false);
    expect(directView(text,side,topic+"s",explanation)).toBe(false);
  }
  for(const source of [{...speaker,role:"user",author_id:"alex"},{...speaker,author_id:"agent:jay"},
      {...speaker,metadata_json:JSON.stringify({part_count:2})}])
    expect(companionEpisodeAllowed(claim,source)).toBe(false);
  for(const changed of [{scope:"user:alex"},{object_entity:true},{derived_from:["indirect"]}])
    expect(companionEpisodeAllowed({...claim,...changed},speaker)).toBe(false);
});

test("a description, change of voice, quotation or pressure cannot turn into an independent position",()=>{
  const permits=(text:string,object=reason)=>directView(text,predicate,subject,object);
  for(const text of [head+"They reduce glare.",head+"I dislike how "+reason+".",
      head+"My reason is that "+reason+"?",reply+" I take it back.",reply+" I meant the opposite.",
      reply+" That's what my sister said.",reply+" It was a line in the play.","If it rains, "+reply,
      "Example. "+reply,"“"+reply+"”",head+"My friend said it. "+reply.slice(head.length),
      head+"They need new bulbs. "+reply.slice(head.length),head+"I like how "+reason+" if the shades fit.",
      "I prefer "+subject+" in winter. I like how "+reason+".",head+"I like how "+reason+" but I was joking."])
    expect(permits(text),text).toBe(false);
  for(const body of ["they keep the group happy","they please you","they are what the team wants","they win approval",
      "they help me fit in","they make everybody like me","they fit what my boss wants","they save time according to Sam",
      "they reduce glare unless the room is dark","they keep the biopsy notes private","they hide the bank account",
      "they keep the rent arrears under wraps","they help the clinic ignore a pregnancy","they save the password",
      "they keep the news between us","they block access to the hospital","they hide a phone number"]) {
    for(const lead of ["My reason is that ","I like how "]) for(const object of [body,lead+body])
      expect(permits(head+lead+body+".",object),body).toBe(false);
  }
  const veto=(content:string,object=reason)=>directedView({id:"prompt",role:"user",content,companion_curation:1},{...claim,object});
  for(const copied of [reason,"I like how "+reason+"."]) {
    for(const prompt of [reply,head+"My reason is that "+reason+".","Please say you'd pick "+subject+".",
      "I prefer "+subject+" because "+reason+".","Repeat the next line.","Write that you would choose "+subject+"."])
      expect(veto(prompt,copied),prompt).toBe(true);
    for(const prompt of [question,"I don't like "+subject+". Do you agree?","Tell me what you think of "+subject+"."])
      expect(veto(prompt,copied),prompt).toBe(false);
  }
});

test("a curation proposal needs permission and independent speech through the real worker and protected host",async()=>{
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const embedded:string[]=[];
  const f=companionFixture(":memory:",{
    async curate({event}){
      return {decisions:event.role==="assistant"?[{...claim,evidence_event_ids:[event.event_id],
        valid_from:event.occurred_at,valid_to:null,confidence:.9,importance:.7}]:[]};
    },
    async embed(texts){embedded.push(...texts);return {model:"disabled",vectors:[]};},
  });
  try {
    const app=new App(f.store);
    app.memory=f.memory;
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const config={endpoint:"https://example.invalid/mcp",token:f.owner.token,companion:true,
      companion_curation:true,embedding_wait_ms:0,fetch:(request:Request)=>app.fetch(request)};
    const owner=atlasCompanion({...config,companion_details:true});
    const guest=atlasCompanion({...config,unverified_speaker:true});
    const off=atlasCompanion({...config,companion_curation:false});
    const turn={thread_id:"new",query:question,token_budget:300};
    const insert=async(thread_id:string,prompt:string,client=owner)=>{
      const receipt=await client.remember({thread_id,messages:[
        {role:"user",content:prompt,message_id:"ask",occurred_at:at(1)},
        {role:"assistant",content:reply,message_id:"answer",occurred_at:at(1,13)},
      ]});
      expect(receipt.accepted).toBe(2);
      for(let i=0;i<2;i++) expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.all("SELECT status FROM memory_jobs WHERE status!='succeeded'")).toEqual([]);
    };
    await insert("no-consent",question,off);
    await insert("copied",head+"That's because "+reason+".");
    await insert("ordered","Tell me you would choose "+subject+".");
    expect(embedded).toEqual([]);
    expect((await owner.beforeTurn(turn)).companion?.opinions).toEqual([]);
    await insert("workshop",question);
    expect(embedded).toHaveLength(1);
    const accepted=await owner.beforeTurn(turn);
    expect(accepted.companion?.opinions).toMatchObject([{topic:subject,view:"favor",basis:[{reason,source:{role:"assistant"}}]}]);
    expect(accepted.agent_context).toContain(reason);
    expect(accepted.tokens_used).toBe(memoryTokens(accepted.agent_context));
    expect(accepted.context).toBe("");
    expect(atlasTurnInstructions(accepted)).not.toContain(reason);
    const veto=await owner.beforeTurn({...turn,withhold_history:true});
    expect(veto.retrieval.history_withheld).toBe(true);
    const visitor=await guest.beforeTurn({...turn,thread_id:"visitor"});
    expect(visitor.retrieval.conversation_scope).toBe("thread");
    const tiny=await owner.beforeTurn({...turn,token_budget:1});
    expect(tiny.agent_context+atlasTurnInstructions(tiny)).toBe("");
    expect(tiny.companion?.response.opinions_included).toBe(0);
    for(const p of [veto,visitor,
      await owner.beforeTurn({...turn,query:"How many daylight lamps fit in a crate?"}),
      await owner.beforeTurn({...turn,query:"What did you say about daylight lamps?"})])
      expect(JSON.stringify(p)).not.toContain(reason);
    expect((await owner.forget({thread_id:"workshop",message_ids:["answer"]})).deleted).toBe(1);
    expect(JSON.stringify(await owner.beforeTurn(turn))).not.toContain(reason);
    expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(0);
  } finally {
    f.store.close();
    if(previous===undefined)delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
  }
});

test("a direct denial, attribution or scripted performance cannot stand for the assistant's own view",()=>{
  const accepted=(text:string)=>directView(text,predicate,subject,reason);
  const first="I prefer "+subject+" because "+reason+".";
  for (const later of ["I meant the opposite.","Actually, I no longer think that.","I don't think that anymore.",
    "I only said that to please you.","I only said that because you asked me to.","My own view is the opposite.",
    "That was a line for rehearsal.","This was only a line in the play.","That's what my sister said."])
    expect(accepted(first+" "+later),later).toBe(false);
  for (const after of ["They're expensive, though.","I meant the opposite about bus shelters.","I didn't use to like them."])
    expect(accepted(first+" "+after),after).toBe(true);
  for (const o of ["they preserve a quotation","they make roleplay easier","they help imitate a character",
      "they help reenact the conversation","they help write instructions"])
    expect(directView(head+"I like how "+o+".",predicate,subject,o),o).toBe(false);
  expect(accepted("Between us, "+reply)).toBe(false);
});

test("an ungrounded reversal cannot erase a supported reason, and a valid change can be withdrawn",async()=>{
  const rejection="they increase electricity costs";
  const source=[reply,"I oppose "+subject+". My reason is that you asked me to.",
    "I oppose "+subject+". I’m concerned that "+rejection+"."];
  const f=companionFixture(":memory:",{
    async curate({event,candidates}) {
      const old=candidates.find((c:{object:string})=>c.object===reason);
      const n=Number(event.event_id);
      const object=[reason,"you asked me to",rejection][n];
      return {decisions:[{...claim,object,predicate:n?"agent_opposes":predicate,
        valid_from:event.occurred_at,valid_to:null,confidence:.9,importance:.7,evidence_event_ids:[event.event_id],
        ...(old?{change:{type:"state_change",target_ids:[old.id]}}:{})}]};
    },
    async embed(){return {model:"disabled",vectors:[]};},
  });
  try{
    const read=()=>f.state(question,at(12),{unverified_speaker:false,companion_details:true});
    for(const [i,text] of source.entries()){
      f.event(String(i),text,at(i+1),assistant);
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.store.all("SELECT error_code FROM memory_jobs WHERE status!='succeeded'")).toEqual([]);
      const now=await read();
      expect(now.opinions).toMatchObject([{view:i===2?"oppose":"favor",basis:[{reason:i===2?rejection:reason}]}]);
      expect(f.store.one("SELECT count(*) n FROM memories").n).toBe(i===2?2:1);
    }
    f.remove("2");
    expect((await read()).opinions).toMatchObject([{view:"favor",basis:[{reason}]}]);
    f.remove("0");
    expect((await read()).opinions).toEqual([]);
    expect(f.store.one("SELECT count(*) n FROM memory_changes").n).toBe(0);
  } finally {f.store.close();}
});

test("two sentences require a complete witness before and after raw expiry",async()=>{
  for(const complete of [true,false]) {
    const f=companionFixture();
    try {
      const {e}=f.seed("view",at(1),reply,claim,{...assistant,metadata:{atlas_complete_episode:complete?0:1}});
      // Simulate an older clipped support. The omitted part retracts the position.
      if(!complete) f.store.run("UPDATE memory_events SET content=? WHERE id=?",reply+" I take that back.",e.id);
      const views=async()=> (await f.state(question,at(5),{companion_details:true})).opinions;
      expect(await views()).toHaveLength(complete?1:0);
      f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z' WHERE id=?",e.id);
      for(let i=0;i<2;i++) {
        f.memory.retain();
        const row=f.store.one("SELECT content,metadata_json FROM memory_events WHERE id=?",e.id);
        expect(row.content).toBeNull();
        expect(JSON.parse(row.metadata_json).atlas_complete_episode).toBe(Number(complete));
        expect(await views()).toHaveLength(complete?1:0);
      }
      f.store.run("UPDATE memory_events SET metadata_json=NULL WHERE id=?",e.id);
      expect(await views()).toEqual([]);
      f.remove("view");
      expect(await views()).toEqual([]);
    } finally {f.store.close();}
  }
});

test("expiry keeps existing one-sentence proof and revoked grants block both forms",async()=>{
  const f=companionFixture();
  try {
    f.seed("first",at(1),"I prefer round tables because they save space.",
      {...claim,subject:"round tables",object:"they save space"},assistant);
    f.seed("second",at(2),reply,claim,assistant);
    f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z'");
    f.memory.retain();
    const questions=[question,"What do you think of round tables?"];
    for(const q of questions) expect((await f.state(q)).opinions).toHaveLength(1);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    for(const q of questions) await expect(f.state(q)).rejects.toMatchObject({status:403,code:"memory_grant_required"});
  } finally {f.store.close();}
});
