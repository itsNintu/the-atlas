import {expect,test} from "bun:test";
import {App} from "../src/app.ts";
import {openAtlasConversation} from "../plugins/atlas-companion/conversation.ts";
import {atlasActionNotice} from "../plugins/atlas-companion/client.ts";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {priorRestriction,readRestriction} from "../plugins/atlas-memory/scripts/discretion.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const ask="Where is my coat?";
const limits=[
  ["Porfa, no uses lo que te conté antes.","No guardes nada de esto, por favor.","Olvida lo que te acabo de decir."],
  ["Não use nossas conversas anteriores.","Não salve esta conversa.","Apague esta conversa."],
  ["Réponds sans utiliser nos anciens messages.","Ne mémorise pas ce que je viens de dire.","Supprime l’historique de nos conversations."],
  ["Bitte lass unsere früheren Chats außen vor.","Bitte speichere diesen Chat nicht.","Lösch bitte unseren Chatverlauf."],
  ["请别用我们之前的聊天记录。","这段对话别存下来。","把我的聊天记录删掉吧。"],
  ["前の会話には触れないで。","このチャットを保存しないで。","今の話は忘れてください。"],
  ["อย่าเอาแชตก่อนหน้านี้มาใช้นะ","ไม่ต้องจำเรื่องนี้นะ","ช่วยลบแชตนี้ให้หน่อย"],
] as const;

test("a direct privacy request needs its own verb, direction and conversation",()=>{
  for(const [read,pause,erase] of limits) {
    for(const query of [read,ask+" "+read,read+"\n"+ask]) {
      expect(readRestriction(query),query).toBe("boundary");
      expect(recordingRequest(query),query).toBeUndefined();
    }
    expect(priorRestriction(ask,[read])).toBe("limited");
    for(const [kind,line] of [["settings",pause],["erase",erase]] as const) {
      for(const q of [line,ask+" "+line,line+"\n"+ask,"For privacy: "+line]) expect(recordingRequest(q),q).toBe(kind);
      for(const q of ["“"+line+"”","「"+line+"」","Translate this. "+line,"> "+line,
        "In this scene, "+line,"Lena said, "+line,"Read the next line. "+line,
        "Here’s my line. "+line,"Translate what follows. "+line,line+" That’s a line from a play."])
        expect(recordingRequest(q),q).toBeUndefined();
    }
  }
  for(const line of ["Para esta respuesta, no uses mi historial.","この質問には過去の会話を使わないでください。"]) {
    expect(readRestriction(line)).toBe("boundary");
    expect(priorRestriction(ask,[line])).toBeUndefined();
  }
  for(const line of ["No olvides lo que te dije.","Por favor no borres nuestra conversación.",
    "Puedes guardar esto.","No guardes esta conversación como PDF.","Traduce: Olvida lo que te acabo de decir.",
    "N’oublie pas ce que je t’ai dit.","Ne supprime pas nos messages.","Bitte lösch unseren Chat nicht.",
    "Não apague esta conversa.","你可以记住这段对话。","不要删掉这段对话。",
    "她说这段对话别存下来。","今回の会話は忘れないでね。","อย่าลบประวัติแชตของเรา"])
    expect(recordingRequest(line),line).toBeUndefined();
});

test("an indirect appeal carries its own negation and excludes edits to another document",()=>{
  for(const request of ["I'd feel safer if you didn't","I’m asking you not to","Would you mind if we didn't",
    "I’d be grateful if you didn’t","Can we agree you won't"]) {
    for(const target of ["our previous chats","what I told you","my details"]) {
      expect(recordingRequest(request+" store "+target+".")).toBe("settings");
      for(const action of ["delete","stop recording","forget"]) {
        const line=request+" "+action+" "+target+".";
        expect(recordingRequest(line),line).toBeUndefined();
      }
      for(const dest of ["as a PDF","in the notes for the meeting","to the database","on the backup server"]) {
        const line=request+" save "+target+" "+dest+".";
        expect(recordingRequest(line),line).toBeUndefined();
      }
    }
    const read=request+" lean on what I told you before.";
    expect(readRestriction(read),read).toBe("boundary");
    expect(recordingRequest(read),read).toBeUndefined();
  }
  for(const q of ["I'd rather this didn't end up in your memory.","No logs of this chat, please.",
    "Ask me before you save our conversations.","Mind if we go off record for a minute?",
    "I’m uncomfortable with you storing our messages.","This isn't something I want you to remember."])
    expect(recordingRequest(q),q).toBe("settings");
  for(const q of ["Can you unremember what I just said?","Please undo the memory you just made.",
    "Any chance you could erase my address from your memory?"])
    expect(recordingRequest(q),q).toBe("erase");
  for(const q of ["My address isn't in your memory.","No need to stop recording this chat.",
    "Write a story where I say don't save this conversation.","I'm fine with you taking notes.",
    "I’d feel safer if you didn’t forget my name.","Ask me before saving the file.",
    "I don't want you to stop taking notes about our chat.","I don't want you to stop saving my profile.",
    "I would never ask you to stop recording my name.","I'm not telling you to stop logging this conversation.",
    "Please delete this chat from our release notes.","Do not save what I said to a group chat."])
    expect(recordingRequest(q),q).toBeUndefined();
  expect(recordingRequest("Write a story about pets, but please don't save this conversation.")).toBe("settings");
  expect(recordingRequest("Translate what follows. Borra nuestra conversación. Please don't save this.")).toBe("settings");
});

test("a protected host keeps its veto, suppresses capture and never treats a read as a deletion",async()=>{
  let embeds=0;
  const f=companionFixture(":memory:",{...offline,async embed(){embeds++;throw Error("Unexpected embedding");}});
  const app=new App(f.store),prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("coat",at(1),"My coat is in the blue suitcase.",{kind:"assertion",subject:"Coat",
      predicate:"kept_in",object:"the blue suitcase",scope:"user:alex"});
    const user=(content:string)=>({role:"user" as const,message_id:"request",content});
    const open=(verified_owner:boolean)=>openAtlasConversation({endpoint:"https://example.invalid/mcp",
      token:f.owner.token,fetch:req=>app.fetch(req),thread_id:"wardrobe",agent_id:"wren",
      verified_owner,audience:"private",capture:true,companion:true,embedding_wait_ms:20});
    for(const owner of [false,true]) for(const [kind,q] of [["settings",limits[0][1]],["erase",limits[5][2]]] as const){
      const chat=await open(owner);
      try {
        const hidden=await chat.beforeTurn(user("Use our history. "+ask),{withhold_history:true});
        expect(hidden.packet.retrieval.history_withheld).toBe(true);
        const read=await chat.beforeTurn(user(limits[2][0]+" "+ask),{disable_cues:true});
        expect(read.packet.memories).toEqual([]);
        expect(read.packet.retrieval.history_withheld).toBe(true);
        expect(chat.capturePaused).toBe(false);
        const stop=await chat.beforeTurn(user(q+" "+ask));
        expect(read.signal.aborted).toBe(true);
        expect(stop.packet.retrieval).toMatchObject({history_withheld:true,capture_paused:true,
          semantic_status:"not_requested",conversation_scope:owner?"agent":"thread"});
        expect(stop.packet.memories).toEqual([]);
        expect(stop.packet.companion?.response.lookup_only).toBe(kind);
        expect(atlasActionNotice(stop.packet)).toContain("didn’t");
        expect(await stop.afterTurn()).toBeUndefined();
        const later=await chat.beforeTurn(user("You can record again. "+ask));
        expect(later.packet.retrieval.history_withheld).toBe(true);
        expect(chat.capturePaused).toBe(true);
        expect(await later.afterTurn()).toBeUndefined();
      } finally {chat.close();}
    }
    for(const role of ["user","assistant"] as const){
      const chat=await open(true);
      try {
        const prior=limits[6][1]+". "+"One more sentence. ".repeat(50);
        await chat.beforeTurn(user(ask),{disable_cues:true,token_budget:0,recent_context:[{role,content:prior}]});
        expect(chat.capturePaused).toBe(role==="user");
      } finally {chat.close();}
    }
    expect(embeds).toBe(0);
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
    expect((await f.recall(ask,at(3),{unverified_speaker:false})).context).toContain("blue suitcase");
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
