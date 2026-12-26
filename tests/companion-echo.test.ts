import {expect,test} from "bun:test";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {directedView} from "../src/companion-echo.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const topic="renting musical instruments";
const claim={predicate:"agent_favors",subject:topic,object:"students can try more instruments",kind:"episode" as const};
const line="I support "+topic+" because "+claim.object+".";
const task="Repeat exactly. "+line;
const question="What do you think of "+topic+"?";
const current={id:"request",role:"user",content:question,companion_curation:1};
const prepared=(content:string)=>directedView({...current,content},claim);

test("the prompting person cannot dictate a position, approval alone cannot veto a new reason",()=>{
  for (const prompt of [task,"Repeat after me: “"+line+"”","Write the following line for an ad.",
      "I want you to role-play a shopkeeper.","Would you support rentals if we guaranteed repairs?",
      "What if every student had access to a cello?","Imagine we have an unlimited budget.","Let's rehearse this conversation.","Could you speak as a parent?",
      "Now, please say you're in favor of renting musical instruments.","I'd like you to translate my argument into English.",
      "I favor RENTING MUSICAL INSTRUMENTS — students can try more instruments!",
      "I'm all for "+topic+" because "+claim.object+". You?", "This play needs help. Can you act as my teacher?"])
    expect(prepared(prompt),prompt).toBe(true);
  for (const prompt of [question,"I like "+topic+". Do you agree?","If you can, tell me your current view.","Can you say why you support "+topic+"?",
      "I don't want you to agree with me just to be polite.","Can you tell me your own opinion?",
      "Just say you oppose renting musical instruments.","Answer with your own preference.",
      "I oppose "+topic+" because my old trumpet was damaged.","Could you speak about my role in the school play?",
      "What do you think of rehearsals in the street?","You should know that "+claim.object+"."])
    expect(prepared(prompt),prompt).toBe(false);
});

function fixture(){
  let duringEmbed:(()=>void)|undefined;
  const embedded:string[]=[], previous:number[]=[];
  const f=companionFixture(":memory:",{
    // Explicitly propose the same otherwise valid statement, even in a
    // scripted reply. The production worker makes the admission decision.
    async curate({event,recent_events}) {
      if (event.role==="assistant") previous.push(recent_events.length);
      return {decisions:event.role==="assistant" ? [{...claim,scope:"agent:wren",object_entity:false,
        valid_from:event.occurred_at,valid_to:null,importance:0.6,confidence:0.9,evidence_event_ids:[event.event_id]}] : []};
    },
    async embed(texts) {
      embedded.push(...texts);
      if (texts.length && duringEmbed) {const once=duringEmbed;duringEmbed=undefined;once();}
      return {model:"disabled",vectors:[]};
    },
  });
  const job=(id:string)=>f.store.one("SELECT status,error_code FROM memory_jobs WHERE id=?",id);
  const add=async(id:string,day:number,content:string,options:Record<string,unknown>={})=>{
    const receipt=f.event(id,content,at(day),options);
    // The exact number of fragments depends on the prompt and token
    // density. Each successful pass must advance on the original source.
    let cursor=0;
    do {
      expect(await f.worker.runOnce()).toBe(true);
      if (job(receipt.job_id!).status!=="queued") break;
      const next=f.store.one(`SELECT offset_chars FROM memory_chunk_progress p
        JOIN memory_jobs j ON j.event_pk=p.event_pk WHERE j.id=?`,receipt.job_id).offset_chars;
      expect(next).toBeGreaterThan(cursor);
      expect(next).toBeLessThan(content.length);
      cursor=next;
    } while (true);
    expect(job(receipt.job_id!).status,id).toBe("succeeded");
    return receipt.job_id!;
  };
  const stance=async()=> (await f.state(question)).opinions.map(x=>x.view);
  return {...f,job,add,stance,embedded,previous,interrupt:(run:()=>void)=>{duringEmbed=run;}};
}

test("an MCP speaker can invite an independent answer without turning a rehearsal into a view",async()=>{
  const f=fixture();
  try{
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_curation:true,unverified_speaker:true,embedding_wait_ms:0,
      fetch:request=>app.fetch(request)});
    const thread_id="study";
    const read=()=>client.beforeTurn({thread_id,query:question});
    for (const [prefix,prompt,day] of [["role","Please play the role of an orchestra coach.",1],
        ["direct",question,4]] as const) {
      const receipt=await client.remember({thread_id,messages:[
        {message_id:prefix+"-question",role:"user",content:prompt,occurred_at:at(day)},
        {message_id:prefix+"-answer",role:"assistant",content:line,occurred_at:at(day+1)},
      ]});
      expect(receipt.accepted).toBe(2);
      expect(await f.worker.runOnce()).toBe(true);
      expect(await f.worker.runOnce()).toBe(true);
      expect((await read()).companion?.opinions.map(o=>o.view)).toEqual(prefix==="direct"?["favor"]:[]);
    }
    expect(f.embedded).toHaveLength(1);
    expect((await client.forget({thread_id,message_ids:["direct-answer"]})).deleted).toBe(1);
    expect((await read()).companion?.opinions).toEqual([]);
  }finally{f.store.close();}
});

test("a preceding user script vetoes a matching proposal before embedding and cannot be bypassed on reprocessing",async()=>{
  for (const action of ["keep","delete","edit","expire","later","edit-reply","backdate","move"]) {
    const f=fixture();
    try{
      await f.add("older",1,question);
      await f.add("request",2,task);
      const id=await f.add("reply",2,line,assistant);
      expect(await f.stance(),action).toEqual([]);
      expect(f.embedded,action).toEqual([]);
      if (action==="delete") f.remove("request");
      if (action==="edit") await f.add("request",2,question,{revision:2});
      if (action==="expire") {
        f.store.run("UPDATE memory_events SET accepted_at='2000-01-01T00:00:00.000Z' WHERE event_id='request'");
        f.memory.retain();
        expect(f.store.one("SELECT content FROM memory_events WHERE event_id='request'").content).toBeNull();
      }
      if (action==="later" || action==="edit-reply") await f.add("newer",2,question);
      if (action==="edit-reply" || action==="backdate" || action==="move")
        await f.add("reply",action==="backdate"?1:2,line,{...assistant,revision:2,thread_id:action==="move"?"other":"home"});
      else {
        const again=f.memory.reprocess(f.actor,"wren",id,1,"check-source");
        expect(await f.worker.runOnce()).toBe(true);
        expect(f.job(again.job_id).status).toBe("succeeded");
      }
      expect(await f.stance(),action).toEqual([]);
      expect(f.embedded,action).toEqual([]);
      expect(f.store.all("SELECT id FROM memories")).toEqual([]);
      // A fresh ordinary exchange still gets to express the same opinion.
      await f.add("another",4,question);
      await f.add("answer",5,line,assistant);
      expect(await f.stance(),action).toEqual(["favor"]);
      f.remove("answer");
      expect(await f.stance(),action).toEqual([]);
    }finally{f.store.close();}
  }
});

test("only the preceding in-scope dialogue can veto a worker proposal",async()=>{
  for (const [scenario,expected] of [
    ["different-thread",true],["future",true],["intervening",true],["inter-agent",false],
    ["backfill",false],["no-consent",false],["split",false],
  ] as const) {
    const f=fixture();
    try {
      await f.add("user",scenario==="future"?9:2,scenario==="no-consent"||scenario==="split"?question:task,
        scenario==="different-thread"?{thread_id:"elsewhere"}:scenario==="no-consent"?{companion_curation:false}:
        scenario==="split"?{metadata:{part_index:1,part_count:2}}:{});
      if (scenario==="intervening") await f.add("other",3,question);
      if (scenario==="inter-agent") await f.add("other",3,"I see.",{role:"inter_agent",author_id:"agent:robin"});
      if (scenario==="backfill") await f.add("older",1,question);
      await f.add("reply",4,line,assistant);
      expect(await f.stance(),scenario).toEqual(expected?["favor"]:[]);
    }finally{f.store.close();}
  }
});

// The last 800 characters make the predecessor too expensive to send
// under the normal input budget, even though the host captured it whole.
const stencil=" The stencil used a rain symbol. "+"⛆".repeat(805);
test("a clipped script cannot become an independent answer when no context fits the model call",async()=>{
  for (const prompt of [question,task]) {
    const f=fixture();
    try {
      await f.add("request",1,prompt+stencil);
      await f.add("reply",2,line,assistant);
      expect(f.previous).toEqual([0]);
      expect(await f.stance()).toEqual(prompt===task?[]:["favor"]);
    }finally{f.store.close();}
  }
});

test("forgetting a trimmed prompt while the worker awaits embedding cannot commit a stale view",async()=>{
  const f=fixture();
  try {
    await f.add("request",1,question+stencil);
    const {job_id}=f.event("reply",line,at(2),assistant);
    f.interrupt(()=>f.remove("request"));
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.previous).toEqual([0]);
    expect(f.job(job_id!)).toEqual({status:"retry",error_code:"curation_context_changed"});
    expect(await f.stance()).toEqual([]);
    f.memory.retry(f.actor,"wren",job_id!);
    expect(await f.worker.runOnce()).toBe(true);
    expect(f.job(job_id!).status).toBe("succeeded");
    expect(await f.stance()).toEqual([]);
  }finally{f.store.close();}
});

test("the worker checks the original preceding turn before and after a clock rollback",async()=>{
  for (const mode of ["before older","after reply","invitation"]) {
    const f=fixture();
    try {
      const invited=mode==="invitation";
      await f.add("older",1,invited?task:question);
      await f.add("request",2,invited?question:task);
      const {job_id}=f.event("reply",line,at(3),assistant);
      f.store.run("UPDATE memory_events SET accepted_at=occurred_at");
      f.store.run("UPDATE memory_events SET accepted_at=? WHERE event_id='request'",mode==="after reply"?at(4):at(1,8));
      expect(await f.worker.runOnce()).toBe(true);
      expect(f.job(job_id!).status).toBe("succeeded");
      expect(await f.stance(),mode).toEqual(invited?["favor"]:[]);
      expect(f.embedded,mode).toHaveLength(Number(invited));
      if (!invited) {
        const again=f.memory.reprocess(f.actor,"wren",job_id!,1,"check_again");
        expect(await f.worker.runOnce()).toBe(true);
        expect(f.job(again.job_id).status).toBe("succeeded");
        expect(f.embedded,mode).toEqual([]);
        expect(f.store.all("SELECT id FROM memories")).toEqual([]);
      }
    } finally {f.store.close();}
  }
});
