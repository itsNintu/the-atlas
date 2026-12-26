import { test, expect } from "bun:test";
import { atlasCompanion, atlasReplyStyles, type AtlasReplyStyle } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import { memoryTokens } from "../src/memory.ts";
import { companionFixture, at, assistant } from "./companion-fixture.ts";

const thread_id="porch";
const messages:Record<AtlasReplyStyle,string>={
  connect:"สวัสดี มาคุยกันสักหน่อยไหม",
  appreciate:"Gracias por escucharme con tanta paciencia.",
  listen:"Je voudrais juste que tu m'écoutes.",
  comfort:"Ayer despedimos a mi abuela.",
  mixed:"ทั้งดีใจและเสียใจในเวลาเดียวกัน",
  celebrate:"Mi primera novela sale mañana.",
  respect_boundary:"เรื่องนี้เก็บไว้แค่นี้นะ",
  let_go:"Nos vemos otro día.",
  steady:"Was für eine Ungerechtigkeit!",
  care:"Tu comptes beaucoup pour moi.",
  accountability:"Non hai mantenuto la promessa.",
  independent_view:"どちらが好きですか？",
  advise:"¿Qué hago ahora?",
  reflect:"いつか消えてしまうのは怖い？",
  repair:"Je suis désolé de t'avoir parlé comme ça.",
  safety:"今すぐに助けが必要です。",
  task:"Wie viele Minuten hat eine Stunde?",
};

test("hosts can request a reply style without reporting an emotion or contributing evidence",async()=>{
  const f=companionFixture();
  try {
    const app=new App(f.store);
    app.memory=f.memory;
    let requests=0;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      companion:true,companion_curation:true,unverified_speaker:true,embedding_wait_ms:0,fetch:req=>{
        requests++;return app.fetch(req);
      }});
    f.seed("visitor-disclosure",at(1),"I am grieving.",{}, {author_id:"visitor",thread_id});
    f.seed("other",at(2),"I trust you.");
    const narrow=new Set(["respect_boundary","let_go","safety"]);
    for(const reply_style of atlasReplyStyles){
      const query=messages[reply_style];
      const packet=await client.beforeTurn({thread_id,query,reply_style});
      const projected=packet.companion!;
      expect(projected.response,query).toMatchObject({posture:reply_style,style_source:"host",included:reply_style!=="task"});
      expect(projected.turn.cues,query).toEqual([]);
      expect(projected.turn.direct).toBe(false);
      expect(projected.grounding.sources.map(s=>s.event_id)).toEqual(narrow.has(reply_style)?[]:["visitor-disclosure"]);
      expect(projected.opinions).toEqual([]);
      expect(packet.retrieval.conversation_scope).toBe("thread");
      expect(packet.tokens_used).toBe(memoryTokens(packet.agent_context));
      expect(packet.agent_context).not.toContain(query);
      expect(packet.agent_context).not.toMatch(/grieving|visitor-disclosure|I trust you|visitor/);
      const later=await client.beforeTurn({thread_id,query:"Calculate 57 times 14."});
      expect(later.agent_context).toBe("");
      expect(later.companion?.response.style_source).toBeUndefined();
    }
    expect(requests).toBe(atlasReplyStyles.length*2);
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(2);
    expect(f.store.one("SELECT count(*) AS n FROM memories").n).toBe(2);
    expect(f.store.one("SELECT count(*) AS n FROM memory_jobs").n).toBe(2);
  } finally {f.store.close();}
});

test("an incompatible host style leaves direct speech in charge even with a standing request",async()=>{
  const f=companionFixture();
  try {
    const reply=async(reply_style?:AtlasReplyStyle)=>(await f.state("I'm nervous.",at(3),
      {unverified_speaker:false,companion_details:true,reply_style})).response;
    const direct=await reply("celebrate");
    expect(direct.posture).toBe("comfort");
    f.seed("listen",at(1),"Whenever I'm nervous, please listen first.",{predicate:"support_preference"});
    expect((await reply()).preference?.style).toBe("listen");
    expect(await reply("celebrate")).toEqual(direct);
    expect(await reply("listen")).toMatchObject({posture:"listen",style_source:"host"});
    expect((await reply()).preference?.style).toBe("listen");
  } finally {f.store.close()}
});

test("reply choices cannot erase a direct limit, turn silence into consent or fabricate a source",async()=>{
  const f=companionFixture();
  try {
    const reason="I can watch the sunrise";
    f.seed("stance",at(1),"I favor early starts because "+reason+".",
      {subject:"early starts",predicate:"agent_favors",object:reason},assistant);
    f.seed("attic",at(1),"The brass key is in the desk.",{
      subject:"Brass key",predicate:"kept_in",object:"desk",kind:"assertion",
    });
    for (const reply_style of atlasReplyStyles) {
      for (const [query,posture] of [
        ["Stop remembering me. Where is the brass key?","respect_boundary"],
        ["I am in danger.","safety"],
        ["Goodbye.","let_go"],
      ]){
        const r=await f.recall(query,at(2),{reply_style});
        expect(r.companion?.response.posture).toBe(posture!);
        expect(r.companion?.response.style_source).toBeUndefined();
        expect(r.memories).toEqual([]);
        expect(r.companion?.grounding.sources).toEqual([]);
        expect(r.companion?.finitude.fear_of_ending).toBe(0);
        expect(r.retrieval.candidates_examined).toBe(0);
        expect(r.retrieval.semantic_status).toBe("not_requested");
      }
      const p=await f.recall("Where is the brass key?",at(2),{reply_style});
      expect(p.memories).toHaveLength(["respect_boundary","let_go","safety"].includes(reply_style)?0:1);
      if (["respect_boundary","let_go","safety"].includes(reply_style)) continue;
      const v=await f.recall("I just want you to listen.",at(2),{reply_style});
      expect(v.companion?.response.posture,reply_style).toBe("listen");
      const missing=await f.recall("What is the source for your opinion on school holidays?",at(3),{reply_style});
      expect(missing.companion?.verification?.status).toBe("unverified");
      expect(missing.companion?.response.posture).toBe("source_check");
      expect(missing.agent_context).not.toContain(reason);
      const one=await f.recall(messages[reply_style],at(3),{reply_style,token_budget:1});
      expect(one.tokens_used).toBe(0);
      expect(one.companion?.response.included).toBe(false);
      await expect(f.recall("[kanban-wake] run started",at(2),{reply_style})).rejects
        .toMatchObject({code:"automatic_status_notification"});
      for(const query of ["Here is my script. I love you.", "“I am proud.”"]) {
        const sample=await f.recall(query,at(2),{reply_style});
        expect(sample.agent_context,query).toBe("");
      }
    }
    const listen=await f.recall("What do you think of early starts?",at(3),{reply_style:"listen"});
    expect(listen.companion?.opinions).toEqual([]);
    expect(listen.agent_context).not.toContain(reason);
  } finally {f.store.close();}
});

test("active host opt-in and a closed vocabulary are required over every adapter",async()=>{
  const f=companionFixture();
  try{
    const app=new App(f.store);app.memory=f.memory;
    const query="Buen día";
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      fetch:()=>{throw Error("Unexpected network call");}});
    const rpc=async(enabled:boolean,style?:unknown,companion?:boolean)=>{
      const res=await app.fetch(new Request("https://example.invalid/mcp",{method:"POST",
        headers:{"Content-Type":"application/json",Authorization:"Bearer "+f.owner.token,...(enabled?{"X-Atlas-Companion":"true"}:{})},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method:style===undefined?"tools/list":"tools/call",
          params:style===undefined?{}:{name:"recall",arguments:{query,thread_id,reply_style:style,companion}}})}));
      return (await res.json() as any).result;
    };
    for(const enabled of [false,true]){
      const tools=(await rpc(enabled)).tools;
      const props=tools.find((t:any)=>t.name==="recall").inputSchema.properties;
      expect(props.reply_style?.enum).toEqual(enabled?atlasReplyStyles:undefined);
      for(const style of [false,0,null,[],{},"unknown","__proto__","listen\nplease","control"]){
        const reply_style=style as AtlasReplyStyle;
        await expect(f.recall(query,at(3),{reply_style,companion:enabled})).rejects.toMatchObject({code:"invalid_request"});
        await expect(client.beforeTurn({query,thread_id,reply_style,companion:enabled})).rejects.toMatchObject({code:"input"});
        expect((await rpc(enabled,style)).isError).toBe(true);
      }
      expect((await rpc(enabled,"listen",false)).isError).toBe(true);
    }
    expect((await rpc(false,"listen")).isError).toBe(true);
    await expect(client.beforeTurn({query,thread_id,reply_style:"comfort"})).rejects.toMatchObject({code:"input"});
    expect(f.store.one("SELECT count(*) AS n FROM memory_recalls").n).toBe(0);
  } finally { f.store.close(); }
});
