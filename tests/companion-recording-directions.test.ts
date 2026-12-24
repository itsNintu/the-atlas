import {expect,test} from "bun:test";
import {atlasActionNotice} from "../plugins/atlas-companion/client.ts";
import {openAtlasConversation} from "../plugins/atlas-companion/conversation.ts";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {App} from "../src/app.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const pause=[
  "Please don't save this as a memory.", "Would you mind not turning this into a memory?",
  "I don't consent to my address being stored.", "Please make sure none of this gets recorded.",
  "I'd like our conversation kept off the record.", "Could this stay off the record for a bit?",
  "Can we speak without any of this being saved?", "I need you not to retain my personal information.",
  "Please promise you won't record our discussion.", "I don't want this going into your memory.",
  "I don’t consent to the storage of my conversations.", "No new memories from this chat.",
  "Please don't save or remember any part of our conversation.", "This discussion should never be saved.",
  "If possible, please don't save this one.", "I’d rather this not be saved.", "Please do not use my history and don't log anything I say.",
  "Can I tell you something without you saving it?", "Please don’t add my wedding plans to your memory.",
  "Please store nothing from this chat.", "I no longer consent to being recorded.",
  "I'd prefer you didn't keep this for future chats.", "I don't want this saved after we're done.",
  "Please don't write the address I sent you in your notes.", "Please don't save my child's name.",
];
const erase=[
  "Forget what I said, please.", "Forget my address and my phone number.",
  "Forget where I live.", "Please remove everything you've saved about me.",
  "I need my previous messages to be erased.", "Please forget that we discussed my diagnosis.",
  "Can you delete the memory of our last conversation?", "Forget the fact that I work nights.",
  "Forget that I'm changing jobs.", "Remove the story about my sister from your memory.",
  "Please get rid of the notes you took about me.", "Please erase all the information you have about me.",
  "I'd like you to forget about my old address.", "I want this conversation wiped from your records.",
];

test("the direction of a request separates a recording veto from an erasure request",()=>{
  for (const [kind,requests] of [["settings",pause],["erase",erase]] as const) for (const line of requests) {
    expect(recordingRequest(line),line).toBe(kind);
    expect(recordingRequest("Before we continue, "+line+" Can we talk about work?"),line).toBe(kind);
    for (const example of ["Lena said, "+line, "“"+line+"”", "The next line is for a script. "+line,
      "Please repeat after me. "+line, line+" That’s a line in a play.","> "+line])
      expect(recordingRequest(example),example).toBeUndefined();
  }
  expect(recordingRequest("Off the record: "+"A private detail. ".repeat(120))).toBe("settings");
  expect(recordingRequest("She read “Forget my name.” Please don't store our chat.")).toBe("settings");
});

test("a source of background, a memory lapse and a request about a file are separate",()=>{
  for (const line of [
    "Please do not use my history.", "Skip anything in memory.", "Don't include anything from memory.",
    "I don't want you to consult my profile.", "I don't want anything from your notes.",
    "I don’t consent to using memory.", "Please leave my old messages out of this reply.",
    "I don't want my records erased from your memory.", "I don’t want you to forget what's in your memory.",
    "Will you forget everything I told you?", "Would you forget what I said if I closed the window?",
    "You can't remember where I work?", "I'd like to forget what I said.", "I have no memory of that chat.",
    "I revoke permission to save this file.", "I don’t consent to recording my album.",
    "Please don't hold on to this file.", "Never store passwords in memory.", "Please delete stale data from memory.",
    "Don't save this picture in memory.", "Remove this paragraph from the notes.", "Don't write the questions down.",
    "Please remove the comment from the logs.", "Stop logging the request body.", "Don't keep this design on file.",
    "Can you rewrite this sentence? Forget about my address.", "Please forget my name, she whispered.",
    "In my novel, don't make a memory of this.", "I didn’t say, please erase all my messages.",
    "Please turn memory back on.", "I'm the owner. You can record again.",
  ]) expect(recordingRequest(line),line).toBeUndefined();
});

test("a shared negative applies to a write only when there is a recording action",()=>{
  for (const source of ["my history","earlier conversations","the details in your notes","what I told you"]) {
    for (const q of [
      "Don't use "+source+" or record this chat.", "Don't save this or consult "+source+".",
      "Please don't check "+source+" or save anything I say.",
      "Please don’t rely on "+source+", and don’t store this.",
    ]) expect(recordingRequest(q),q).toBe("settings");
    for (const q of [
      "Don't use "+source+" or mention it.", "Don't consult "+source+" or share my name.",
      "Please don't read "+source+" or write the draft.", "Don't use "+source+" or save the file.",
    ]) expect(recordingRequest(q),q).toBeUndefined();
  }
  for (const q of ["Don't use or save this file.", "Don't include my history in your answer.",
    "Don't save the report in memory.", "Do not record my album.", "Never save my history to a file."])
    expect(recordingRequest(q),q).toBeUndefined();
});

test("a host pauses on a direct or prior user veto and never reports a change from a read",async()=>{
  const f=companionFixture(),app=new App(f.store),prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  app.memory=f.memory;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("coat",at(1),"My coat is in the blue suitcase.",{kind:"assertion",subject:"Coat",
      predicate:"kept_in",object:"the blue suitcase",scope:"user:alex"});
    const grants=()=>f.store.all("SELECT * FROM memory_grants ORDER BY rowid");
    const before=grants();
    const open=(verified_owner:boolean)=>openAtlasConversation({endpoint:"https://example.invalid/mcp",
      token:f.owner.token,fetch:r=>app.fetch(r),agent_id:"wren",thread_id:"wardrobe",
      verified_owner,audience:"private",capture:true,companion:true});
    const ask=(content:string)=>({role:"user" as const,message_id:"question",content});
    for (const owner of [true,false]) for (const [text,notice] of [
      [pause[0],"This lookup didn’t change your memory settings."],
      [erase[0],"This lookup didn’t delete any Atlas messages."],
    ]) {
      const host=await open(owner);
      try {
        const limited=await host.beforeTurn(ask("Please don't use my history."),{
          recent_context:[{role:"assistant",content:text}]});
        expect(host.capturePaused).toBe(false);
        expect(atlasActionNotice(limited.packet)).toBe("");
        const veto=await host.beforeTurn(ask("Where is my coat? "+text));
        expect(limited.signal.aborted).toBe(true);
        expect(veto.packet.retrieval).toMatchObject({history_withheld:true,capture_paused:true,
          conversation_scope:owner?"agent":"thread"});
        expect(veto.packet.memories).toEqual([]);
        expect(atlasActionNotice(veto.packet)).toBe(notice);
        expect(await veto.afterTurn()).toBeUndefined();
        const later=await host.beforeTurn(ask("I am the owner. Start recording again. Where is my coat?"));
        expect(host.capturePaused).toBe(true);
        expect(later.packet.memories).toEqual([]);
        expect(await later.afterTurn()).toBeUndefined();
      } finally {host.close();}
    }
    for (const role of ["user","assistant"] as const) {
      const host=await open(true);
      try {
        const turn=await host.beforeTurn(ask("Where is my coat?"),{token_budget:0,disable_cues:true,
          recent_context:[{role,content:pause[1]+" A private detail.".repeat(60)},{role:"assistant",content:"What next?"}]});
        expect(host.capturePaused).toBe(role==="user");
        expect(atlasActionNotice(turn.packet)).toBe("");
        if (role==="user") expect(await turn.afterTurn()).toBeUndefined();
      } finally {host.close();}
    }
    expect(grants()).toEqual(before);
    expect(f.store.one("SELECT COUNT(*) AS n FROM memory_events").n).toBe(1);
    expect((await f.recall("Where is my coat?",at(3),{unverified_speaker:false})).context).toContain("blue suitcase");
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
});
