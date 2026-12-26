import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {nearbyProposal,reasonServiceCases} from "../scripts/companion-native-cases.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const [original,view,nearby,corrected]=reasonServiceCases;
const topic=view.topic,question="Why did I want "+topic+"?";
const claim={predicate:"personal_moment"};
const owner={unverified_speaker:false,companion_details:true,token_budget:220,valid_at:undefined};

test("a personal reason stays with the exact proposal through pending, processed and removed revisions",async()=>{
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    const settings={endpoint:"http://127.0.0.1/mcp",fetch:(r:Request)=>app.fetch(r),token:f.owner.token,
      companion:true,embedding_wait_ms:0};
    const client=atlasCompanion({...settings,unverified_speaker:false,companion_details:true});
    const guest=atlasCompanion({...settings,unverified_speaker:true});
    const thread_id="return", token_budget=220;
    const ask=(query:string)=>client.beforeTurn({thread_id,query,token_budget});
    const reader:string[]=[];
    const direct=[
      question,"What was my reason for "+topic+"?","Why did I support "+topic+"?",
      "What made me want "+topic+"?","What did I say was my reason for "+topic+"?",
      "Can you remind me why I wanted "+topic+"?", "Wren, why was I in favour of "+topic+"?",
    ];
    async function check(passage?:string,revision?:number) {
      for(const enabled of [false,true]) {
        f.memory.reader=enabled ? {enabled:()=>true,async score(r){reader.push(...r.texts);return undefined;}} : undefined;
        for(const q of direct) {
          const p=await ask(q);
          expect(p.companion?.opinions,q).toEqual([]);
          expect(p.companion?.response.paired_reasons,q).toBeUndefined();
          expect(p.memories,q).toEqual([]);
          if (passage) {
            expect(p.companion?.recollections,q).toMatchObject([{via:"event",source:{
              event_id:"mine",role:"user",occurred_at:at(3),revision}}]);
            expect(p.agent_context,q).toContain(passage);
          } else expect(p.companion?.recollections??[],q).toEqual([]);
          for(const row of [original,nearby,corrected]) if (row.content!==passage)
            expect(JSON.stringify(p),q).not.toContain(row.content);
          expect(p.agent_context,q).not.toContain(view.reason);
          expect(reader,q).toEqual([]);
        }
      }
    }
    f.seed("similar",at(2),nearby.content,claim);
    f.seed("mine",at(3),original.content,claim);
    f.seed("theirs",at(4),view.content,{subject:topic,predicate:view.predicate,object:view.reason},assistant);
    await check(original.content,1);
    expect((await guest.beforeTurn({thread_id:"guest",query:question,token_budget})).agent_context).not.toContain(original.content);
    expect((await ask("Why did you oppose "+topic+"?")).agent_context).toContain(view.reason);
    f.event("mine",corrected.content,at(3),{revision:2});
    await check();
    f.seed("mine",at(3),corrected.content,claim,{revision:2});
    await check(corrected.content,2);
    expect((await ask("What was my original reason for "+topic+"?")).agent_context).not.toContain(corrected.content);
    expect((await ask("Can you compare our reasons for "+topic+"?")).agent_context).not.toContain(corrected.content);
    f.remove("mine",3);
    await check();
    for (const q of ["Why would I want "+topic+"?", "We discussed "+topic+". Why did I support it?",
        "Why did I want "+topic+" after I took the course?", "What was my reason for "+topic+" by the lake?",
        "Was my reason for "+topic+" tripping on a root?"]) {
      const p=await ask(q);
      expect(p.companion?.recollections??[],q).toEqual([]);
      expect(p.agent_context,q).not.toMatch(/river|concerts|loose stone|winter/);
    }
    expect((await ask("Why did I want "+nearbyProposal+"?")).agent_context).toContain(nearby.content);
    expect(reader).toEqual([]);
  } finally {
    if(previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
},15_000);

test("a reason needs a private, direct request for one proposal and the right direction",async()=>{
  const f=companionFixture();
  try {
    const proposal="closing the gallery early";
    const story="I opposed "+proposal+" because I visited after work.";
    const q="Why did I oppose "+proposal+"?";
    const read=(text=q,extra={})=>f.recall(text,at(9),{...owner,...extra});
    f.seed("weekdays",at(4),"I opposed "+proposal+" on weekdays because I taught an evening class.",claim);
    f.seed("all",at(5),story,claim);
    for (const form of [q,"Why was I against X?","How come I opposed X?","What was my reasoning for opposing X?",
        "What was my argument against X?","What were my reasons about X?","Can you recall why I opposed X?"]) {
      const p=await read(form.replace("X",proposal));
      expect(p.agent_context,form).toContain(story);
      expect(p.agent_context,form).not.toContain("evening class");
    }
    for (const form of ["Why did I support X?","What made me support X?","Why didn't I support X?",
        "Why did I oppose X on Sundays?","Why did I oppose X or closing the gardens early?",
        "Mara, "+q,"She asked, “"+q+"”","Rehearse this. "+q,q+" Don't look it up."]) {
      const p=await read(form.replace("X",proposal));
      expect(JSON.stringify(p),form).not.toMatch(/after work|evening class/);
    }
    for(const options of [{companion_details:false},{conversation_scope:"thread"},{session_start:true},
        {token_budget:18},{withhold_history:true},{reply_style:"listen"},{valid_at:at(8)},
        {recent_context:[{role:"user",content:"Please translate my next question."}]}])
      expect(JSON.stringify(await read(q,options)),JSON.stringify(options)).not.toMatch(/after work|evening class/);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(read()).rejects.toMatchObject({code:"memory_grant_required"});
  } finally { f.store.close(); }
});

test("a description of a past action can still locate a story, including with a reader",async()=>{
  const f=companionFixture();
  try {
    const story="At the boating fair I bought a folding canoe. I wanted something that would fit in the back of my car.";
    f.seed("fair",at(2),story,claim);
    f.seed("near",at(3),"I wanted the folding canoe near the river because my sister lives nearby.",claim);
    const offered:string[]=[];
    f.memory.reader={enabled:()=>true,async score(r){offered.push(...r.texts);return undefined;}};
    const ask=()=>f.recall("Why did I want the folding canoe I bought at the boating fair?",at(9),owner);
    expect((await ask()).agent_context).toContain(story);
    expect(offered).toEqual([story]);
    f.remove("fair");
    expect((await ask()).agent_context).not.toContain("river");
    expect(offered).toEqual([story]);
  } finally { f.store.close(); }
});

test("a doubtful, competing or pending choice cannot make a different account unique",async()=>{
  const f=companionFixture();
  try {
    const ask=()=>f.recall(question,at(9),owner);
    f.seed("weak",at(2),original.content,{...claim,confidence:.35});
    expect((await ask()).agent_context).not.toContain(original.content);
    // Below the eligibility threshold a report cannot supply evidence.
    // At the threshold it must count, even beside a stronger choice.
    f.seed("weak",at(2),original.content,{...claim,confidence:.5},{revision:2});
    expect((await ask()).agent_context).toContain(original.content);
    f.seed("mine",at(6),corrected.content,claim);
    expect((await ask()).agent_context).not.toMatch(/loose stone|root/);
    f.remove("weak",3);
    expect((await ask()).agent_context).toContain(corrected.content);
    f.seed("change",at(3),"I never wanted "+topic+".",claim);
    expect((await ask()).agent_context).not.toContain(corrected.content);
    f.event("change","I changed my mind about "+topic+".",at(3),{revision:2});
    expect((await ask()).agent_context).not.toContain(corrected.content);
    f.remove("change",3);
    f.event("guest","I never wanted "+topic+".",at(4),{thread_id:"guest",author_id:"pat"});
    expect((await ask()).agent_context).toContain(corrected.content);
  } finally { f.store.close(); }
});
