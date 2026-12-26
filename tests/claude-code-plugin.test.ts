import { test, expect } from "bun:test";
import { mkdirSync,appendFileSync,mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture } from "./helpers.ts";
import { hash } from "../src/store.ts";
import { VERSION, transcriptMessages } from "../plugins/atlas-memory/scripts/atlas.ts";

import { Client } from "../plugins/atlas-memory/scripts/client.ts";
import { loadCredential } from "../plugins/atlas-memory/scripts/wire.ts";
import { authorizeTurn } from "../plugins/atlas-memory/scripts/authority.ts";
import { relay, toolsAccess } from "../plugins/atlas-memory/scripts/tools.ts";
import {prepareMessages} from "../plugins/atlas-memory/scripts/transient.ts";
const SCRIPT = join(import.meta.dir, "../plugins/atlas-memory/scripts/atlas.ts");
const TOKEN = "synthetic-claude-code-agent-token";
const line = (v: any) => JSON.stringify(v);

// Synthetic transcript covering every entry kind seen in real Claude Code sessions.
function transcript(extra: any[] = []) {
  return [
    { type: "session-owner" },
    { type: "user", uuid: "u1", timestamp: "2026-01-01T00:00:00.000Z", origin: { kind: "human" },
      message: { role: "user", content: [{ type: "text", text: "Fictional: please remember Mira prefers tea." }] } },
    { type: "attachment", uuid: "att" },
    { type: "assistant", uuid: "a1a", timestamp: "2026-01-01T00:00:01.000Z", message: { id: "msg_1", role: "assistant", content: [{ type: "thinking", thinking: "SECRET_THINKING" }] } },
    { type: "assistant", uuid: "a1b", timestamp: "2026-01-01T00:00:02.000Z", message: { id: "msg_1", role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] } },
    { type: "user", uuid: "tr1", timestamp: "2026-01-01T00:00:03.000Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "SECRET_TOOL_OUTPUT" }] } },
    { type: "assistant", uuid: "a2", timestamp: "2026-01-01T00:00:04.000Z", message: { id: "msg_2", role: "assistant", content: [{ type: "text", text: "Noted: Mira prefers tea." }] } },
    { type: "assistant", uuid: "a2b", timestamp: "2026-01-01T00:00:05.000Z", message: { id: "msg_2", role: "assistant", content: [{ type: "text", text: "Anything else?" }] } },
    { type: "user", uuid: "meta", isMeta: true, message: { role: "user", content: "<system-reminder>SECRET_REMINDER</system-reminder>" } },
    { type: "user", uuid: "cmd", message: { role: "user", content: "<command-name>/goal</command-name>\n<command-args>x</command-args>" } },
    { type: "user", uuid: "out", message: { role: "user", content: "<local-command-stdout>SECRET_STDOUT</local-command-stdout>" } },
    { type: "user", uuid: "task", message: { role: "user", content: "<task-notification>SECRET_TASK</task-notification>" } },
    { type: "user", uuid: "agentish", origin: { kind: "task-notification" }, message: { role: "user", content: "SECRET_NONHUMAN" } },
    { type: "user", uuid: "side", isSidechain: true, origin: { kind: "human" }, message: { role: "user", content: "SECRET_SIDECHAIN" } },
    { type: "assistant", uuid: "syn", message: { id: "msg_syn", model: "<synthetic>", role: "assistant", content: [{ type: "text", text: "SECRET_SYNTHETIC" }] } },
    { type: "user", uuid: "u2", timestamp: "2026-01-01T00:01:00.000Z", origin: { kind: "human" },
      message: { role: "user", content: "Second fictional message<system-reminder>SECRET_INLINE</system-reminder>" } },
    ...extra,
  ].map(line).join("\n") + "\n{\"type\":\"user\",\"trunc";
}

test("transcript parsing admits only typed human prompts and assistant reply text", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const path = join(dir, "t.jsonl");
    writeFileSync(path, transcript());
    const messages = transcriptMessages(path);
    expect(messages).toEqual([
      { key: "u:u1", role: "user", content: "Fictional: please remember Mira prefers tea.", occurred_at: "2026-01-01T00:00:00.000Z" },
      { key: "a:msg_2", role: "assistant", content: "Noted: Mira prefers tea.\n\nAnything else?", occurred_at: "2026-01-01T00:00:04.000Z" },
      { key: "u:u2", role: "user", content: "Second fictional message", occurred_at: "2026-01-01T00:01:00.000Z" },
    ]);
    expect(JSON.stringify(messages)).not.toContain("SECRET");
    expect(transcriptMessages(join(dir, "missing.jsonl"))).toEqual([]);
    const scripted = join(dir, "scripted.jsonl");
    writeFileSync(scripted, [
      { type: "user", uuid: "p", message: { role: "user", content: "scripted prompt" } },
      { type: "assistant", uuid: "q", message: { id: "msg_p", content: [{ type: "text", text: "scripted reply" }] } },
    ].map(line).join("\n"));
    expect(transcriptMessages(scripted)).toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

async function setup() {
  const f = await fixture();
  expect((await f.call("POST", "/v1/memory/agents", { agent_id: "claude-code", name: "Claude Code", token_hash: hash(TOKEN) })).status).toBe(200);
  let up = true;
  const server = Bun.serve({ port: 0, fetch: (r) => up ? f.app.fetch(r) : new Response("down", { status: 503 }) });
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  const project=join(dir,"projects","fixture");
  mkdirSync(project,{recursive:true});
  const cred = join(dir, "claude-code.json"), settings = join(dir, "settings.json"), data = join(dir, "data"), path = join(project, "session-1.jsonl");
  writeFileSync(cred, JSON.stringify({ url: `http://localhost:${server.port}`, agent_id: "claude-code", name: "Claude Code", token: TOKEN }), { mode: 0o600 });
  writeFileSync(settings, JSON.stringify({ owner_author_id: "alex", recall_timeout_seconds: 5 }),{mode:0o600});
  writeFileSync(path, "");
  const eventsByMode:Record<string,string>={start:"SessionStart",prompt:"UserPromptSubmit",stop:"Stop",
    interrupt:"Interrupt",compact:"PreCompact",failure:"StopFailure",end:"SessionEnd"};
  const client=new Client(loadCredential(cred,"claude-code","claude-code"),data,{project:dir});
  const hook = async (mode: string, input: any = {}) => {
    const proc = Bun.spawn([process.execPath, SCRIPT, mode, data], {
      stdin: new TextEncoder().encode(JSON.stringify({ hook_event_name:eventsByMode[mode], session_id: "session-1", transcript_path: path, cwd: dir, ...input })),
      stdout: "pipe", stderr: "pipe",
      env: { HOME:dir, ATLAS_RELAY_INSTANCE:"b".repeat(64), PATH:process.env.PATH!, CLAUDE_CONFIG_DIR:dir, ATLAS_CREDENTIAL_FILE: cred, ATLAS_SETTINGS_FILE: settings },
    });
    const [stdout, stderr, code] = [await new Response(proc.stdout).text(), await new Response(proc.stderr).text(), await proc.exited];
    return { stdout, stderr, code };
  };
  const events = () => f.store.all("SELECT event_id,revision,role,author_id,thread_id,content,operation FROM memory_events WHERE client_id='claude-code' ORDER BY event_id,revision");
  const approve=async(turn:string,text:string)=>{
    expect(authorizeTurn(client,{session:"session-1",project:dir,text,turn,occurred_at:new Date().toISOString(),visibility:"private"})).toBe(true);
    const result=await hook("prompt",{prompt:text,prompt_id:turn});
    await prepareMessages(client,"session-1","b".repeat(64),{messages:[{role:"user",content:text}]});
    return result;
  };
  const submit=async()=>{
    await hook("start",{source:"startup"});
    const first=await approve("u1","Fictional: please remember Mira prefers tea.");
    await approve("u2","Second fictional message");
    writeFileSync(path,transcript());return first;
  };
  return { f, server, dir, path, cred, hook, events, client,approve,submit, setUp: (v: boolean) => { up = v; },
    close: () => { client.close();server.stop(true); f.store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("hooks capture genuine communication through the durable outbox, idempotently, with recall on prompt", async () => {
  const s = await setup();
  try {
    const prompt = await s.submit();
    expect(prompt.code).toBe(0);
    expect(prompt.stdout).toBe(""); // No persistent hook reminder.
    expect(s.events()).toHaveLength(0); // The prompt path never delivers.
    const recall = s.f.store.one("SELECT * FROM memory_recalls WHERE agent_id='claude-code'");
    expect(recall.thread_id).toBe("session-1");

    expect((await s.hook("stop")).code).toBe(0);
    const events = s.events();
    expect(events.map((e: any) => [e.event_id, e.role, e.author_id, e.thread_id, e.revision])).toEqual([
      ["claude-code:claude-code:session-1:a:msg_2:part:0", "assistant", "agent:claude-code", "session-1", 1],
      ["claude-code:claude-code:session-1:u:u1:part:0", "user", "alex", "session-1", 1],
      ["claude-code:claude-code:session-1:u:u2:part:0", "user", "alex", "session-1", 1],
    ]);
    expect(JSON.stringify(events)).not.toContain("SECRET");

    expect((await s.hook("stop")).code).toBe(0);
    expect((await s.hook("end")).code).toBe(0);
    expect(s.events()).toHaveLength(3);

    const status = await s.hook("status");
    expect(JSON.parse(status.stdout).outbox).toEqual({ delivered: 3 });
  } finally { s.close(); }
});

test("an outage leaves captures pending; the next hook delivers the identical bodies", async () => {
  const s = await setup();
  try {
    s.setUp(false);
    expect((await s.submit()).stdout).toBe("");
    expect((await s.hook("stop")).code).toBe(0);
    expect(s.events()).toHaveLength(0);
    // A new reply arrives while Atlas is down; then Atlas recovers.
    writeFileSync(s.path, transcript([{ type: "assistant", uuid: "a3", timestamp: "2026-01-01T00:02:00.000Z", message: { id: "msg_3", role: "assistant", content: [{ type: "text", text: "Fictional later reply." }] } }]));
    s.setUp(true);
    s.client.box.db.run("UPDATE deliveries SET next_at=0");
    expect((await s.hook("stop")).code).toBe(0);
    expect(s.events().map((e: any) => e.event_id)).toContain("claude-code:claude-code:session-1:a:msg_3:part:0");
    expect(s.events()).toHaveLength(4);
    const failures = s.client.box.db
      .query("SELECT kind FROM receipts WHERE kind='recall_failure'").all();
    expect(failures).toHaveLength(2);
  } finally { s.close(); }
});

test("MCP never prints a bearer, requires separate consent, and hides remember", async () => {
  const s=await setup();
  try {
    expect((await s.hook("headers")).stdout).toBe("");
    const request=(method:string,params?:any)=>relay(s.client,"session-1",s.dir,{jsonrpc:"2.0",id:1,method,params});
    expect((await request("tools/list")).result.tools).toEqual([]);
    toolsAccess(s.client,"session-1",s.dir,true);
    const list=await request("tools/list");
    expect(list.result.tools.map((t:any)=>t.name).sort()).toEqual(["graph","recall","status"]);
    expect(JSON.stringify(list)).not.toContain(TOKEN);
    const call=await request("tools/call",{name:"remember",arguments:{}});
    expect(call.error.code).toBe(-32602);
    s.client.box.privacy("session","session-1",true);
    expect((await request("tools/list")).result.tools).toEqual([]);
  } finally { s.close(); }
});

test("an unconfigured host stays silent and never fails the turn", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const proc = Bun.spawn([process.execPath, SCRIPT, "prompt", join(dir, "data")], {
      stdin: new TextEncoder().encode(JSON.stringify({ session_id: "s", prompt: "hi" })), stdout: "pipe", stderr: "pipe",
      env: { ...process.env, ATLAS_CREDENTIAL_FILE: join(dir, "missing.json") },
    });
    expect(await new Response(proc.stdout).text()).toBe("");
    expect(await proc.exited).toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("plugin manifests are consistent", () => {
  const root = join(import.meta.dir, "..");
  const market = JSON.parse(readFileSync(join(root, ".claude-plugin/marketplace.json"), "utf8"));
  const plugin = JSON.parse(readFileSync(join(root, "plugins/atlas-memory/.claude-plugin/plugin.json"), "utf8"));
  expect(plugin.version).toBe(VERSION);
  expect(market.plugins[0].name).toBe(plugin.name);
  expect(market.plugins[0].source).toBe("./plugins/atlas-memory");
  const hooks = JSON.parse(readFileSync(join(root, "plugins/atlas-memory/hooks/hooks.json"), "utf8")).hooks;
  expect(Object.keys(hooks).sort()).toEqual(["Interrupt", "PreCompact", "SessionEnd", "SessionStart", "Stop", "StopFailure", "UserPromptSubmit"]);
  const mcp = JSON.parse(readFileSync(join(root, "plugins/atlas-memory/.mcp.json"), "utf8")).mcpServers.atlas;
  expect(mcp.type).toBe("stdio");
  expect(mcp.args).toContain("mcp");
  expect(mcp.headers).toBeUndefined(); // The bearer never lives in config.
});

test("scripted, child, stale history and unsigned first prompts never authorize recall or speech",async()=>{
  const s=await setup();
  try{
    writeFileSync(s.path,transcript());
    await s.hook("start",{source:"resume"});
    for(const input of [{prompt:"What does Mira prefer?"},{agent_id:"child",prompt:"test"},{prompt:"Second fictional message"}]){
      expect((await s.hook("prompt",{...input,prompt_id:"u2",origin:{kind:"human"}})).stdout).toBe("");
    }
    await s.hook("stop",{last_assistant_message:"generated",prompt_id:"u2"});
    expect(s.events()).toEqual([]);
    expect(s.f.store.one("SELECT COUNT(*) n FROM memory_recalls").n).toBe(0);
    writeFileSync(s.path,"");
    await s.hook("prompt",{prompt_id:"x",prompt:"hello"});
    await s.hook("interrupt");await s.hook("end");
    expect(s.events()).toEqual([]);
  }finally{s.close()}
});
test("interrupt, partial tail, resume and compaction keep only signed turns and genuine reply blocks",async()=>{
  const s=await setup();
  try{
    await s.hook("start",{source:"startup"});
    await s.approve("u1","Fictional: please remember Mira prefers tea.");
    const rows=transcript().split("\n");
    writeFileSync(s.path,rows.slice(0,6).join("\n")+"\n"+rows[6]!.slice(0,32));
    await s.hook("interrupt",{prompt_id:"u1"});
    expect(s.events()).toHaveLength(1);
    appendFileSync(s.path,rows[6]!.slice(32)+"\n"+rows[7]+"\n");
    await s.hook("start",{source:"resume"});
    await s.hook("compact");
    expect(s.events()).toHaveLength(2);
    expect(s.events().map(x=>x.content)).toContain("Noted: Mira prefers tea.\n\nAnything else?");
    appendFileSync(s.path,line({type:"user",uuid:"bot",promptId:"scripted",message:{content:"automation"}})+"\n"+
      line({type:"assistant",uuid:"fake",timestamp:new Date().toISOString(),message:{id:"fake",content:"SECRET_MACHINE"}})+"\n");
    await s.hook("failure");await s.hook("end");
    expect(s.events()).toHaveLength(2);
  }finally{s.close()}
});
test("last assistant message before file append is idempotent, wrong prompt cannot attach, pause invalidates active input",async()=>{
  const s=await setup();
  try{
    await s.hook("start");
    await s.approve("u1","Fictional: please remember Mira prefers tea.");
    await s.hook("stop",{prompt_id:"wrong",last_assistant_message:"wrong"});
    expect(s.events()).toHaveLength(1);
    await s.hook("stop",{prompt_id:"u1",last_assistant_message:"Noted: Mira prefers tea."});
    expect(s.events()).toHaveLength(2);
    writeFileSync(s.path,transcript().split("\n").slice(0,7).join("\n")+"\n");
    await s.hook("end");expect(s.events()).toHaveLength(2);
    s.client.box.privacy("session","session-1",true);
    await s.hook("stop",{prompt_id:"u1",last_assistant_message:"withheld"});
    s.client.box.privacy("session","session-1",false);
    await s.hook("end");expect(s.events()).toHaveLength(2);
    expect(JSON.stringify(s.events())).not.toContain("wrong");
  }finally{s.close()}
});

function human(prompt:string,content:string){
  return {type:"user",sessionId:"session-1",uuid:"u-"+prompt,promptId:prompt,
    timestamp:new Date().toISOString(),origin:{kind:"human"},message:{role:"user",content}};
}
function speech(uuid:string,text:string,id=uuid,prompt?:string){
  return {type:"assistant",sessionId:"session-1",uuid,promptId:prompt,timestamp:new Date().toISOString(),
    message:{id,role:"assistant",content:[{type:"text",text}]}};
}
function lines(...rows:any[]){return rows.map(line).join("\n")+"\n"}

test("already visible and partially written submit anchors survive without importing the existing transcript",async()=>{
  const s=await setup();
  try{
    writeFileSync(s.path,lines(human("earlier","first ask"),speech("old","OLD history")));
    await s.hook("start");
    appendFileSync(s.path,lines(human("now","first ask")));
    await s.approve("now","first ask");
    appendFileSync(s.path,lines(speech("live","visible response")));
    await s.hook("interrupt",{prompt_id:"now"});
    expect(s.events().map(e=>e.content).sort()).toEqual(["first ask","visible response"]);
    const split=lines(human("next","next ask"));
    appendFileSync(s.path,split.slice(0,45));
    await s.approve("next","next ask");
    appendFileSync(s.path,split.slice(45)+lines(speech("late","late response")));
    await s.hook("end");
    expect(s.events().map(e=>e.content).sort()).toEqual(["first ask","late response","next ask","visible response"]);
  }finally{s.close()}
});

test("Stop alongside a partial multi-block answer preserves one identity as later rows complete",async()=>{
  const s=await setup();
  try{
    await s.hook("start");
    await s.approve("p","Synthetic split");
    const one="First visible block",two="Second visible block",full=one+"\n\n"+two;
    const a=speech("first",one,"combined");
    writeFileSync(s.path,lines(human("p","Synthetic split"),a));
    await s.hook("stop",{prompt_id:"p",last_assistant_message:full});
    expect(s.events().map(e=>e.content).sort()).toEqual([full,"Synthetic split"].sort());
    await s.hook("interrupt",{prompt_id:"p"});
    appendFileSync(s.path,lines(a,speech("second",two,"combined")));
    await s.hook("stop",{prompt_id:"p",last_assistant_message:full});
    await s.hook("end");
    expect(s.events().filter(e=>e.role==="assistant").map(e=>e.content)).toEqual([full]);
  }finally{s.close()}
});

test("late callbacks use the original association, malformed UTF-8 stays in quarantine, unknown prompt IDs never inherit trust",async()=>{
  const s=await setup();
  try{
    await s.hook("start");
    await s.approve("first","Earlier");
    appendFileSync(s.path,lines(human("first","Earlier")));
    await s.approve("second","Newer");
    appendFileSync(s.path,lines(human("second","Newer"),speech("a2","new reply","reply2","second"),
      speech("foreign","UNSIGNED","no","not-authorized")));
    await s.hook("stop",{prompt_id:"second"});
    await s.hook("stop",{prompt_id:"first",last_assistant_message:"old reply"});
    const invalid=Buffer.from(lines(speech("utf8","broken utf8")));invalid[invalid.indexOf("broken")]=0xff;
    appendFileSync(s.path,invalid);
    appendFileSync(s.path,lines(speech("a1","old reply","reply1","first")));
    await s.hook("start",{source:"resume"});
    await s.hook("end");
    expect(s.events().map(e=>e.content).sort()).toEqual(["Earlier","Newer","new reply","old reply"]);
    expect(s.client.box.status().quarantined).toBe(1);
  }finally{s.close()}
});

test("an untrusted same-text prompt cannot gain a reply association from the existing history",async()=>{
  const s=await setup();
  try{
    writeFileSync(s.path,lines(human("same","Ask again"),speech("prior","OLD history")));
    await s.approve("same","Ask again");
    appendFileSync(s.path,lines(speech("later","UNSIGNED")));
    await s.hook("end");
    expect(s.events().map(e=>e.content)).toEqual(["Ask again"]);
  }finally{s.close()}
});

test("legacy private capture narrows writes and never supplies unconfirmed memory to a model request",async()=>{
  const s=await setup();
  try{
    await s.submit();await s.hook("stop");
    const jobs=s.f.store.all("SELECT e.role,c.visibility FROM memory_events e LEFT JOIN memory_event_controls c ON c.event_pk=e.id");
    expect(jobs).toHaveLength(3);
    expect(jobs.every(x=>x.visibility==="private")).toBe(true);
  }finally{s.close()}
});

test("a compact boundary ends transcript authority even when a later synthetic row names a real prompt",async()=>{
  const s=await setup();
  try{
    await s.approve("one","An original request");
    const row=human("one","An original request");
    writeFileSync(s.path,lines(row,speech("live","Actual reply."),{type:"system",subtype:"compact_boundary"},
      {...speech("later","Synthetic continuation.","compaction","one"),parentUuid:row.uuid},
      {...speech("tail","Unlinked response."),parentUuid:row.uuid}));
    await s.hook("compact");
    await s.hook("end");
    expect(s.events().map(x=>x.content).sort()).toEqual(["Actual reply.","An original request"]);
  }finally{s.close()}
});

test("an unsigned user turn cannot attach a scripted response to a prior trusted prompt or parent UUID",async()=>{
  const s=await setup();
  try{
    await s.approve("signed","Earlier");
    const row=human("signed","Earlier");
    writeFileSync(s.path,lines(row,speech("a1","Actual reply."),human("automated","Unattended"),
      speech("a2","Machine response.","foreign","signed"),
      {...speech("a3","Injected via stale parent."),parentUuid:row.uuid}));
    await s.hook("end");
    expect(s.events().map(x=>x.content).sort()).toEqual(["Actual reply.","Earlier"]);
  }finally{s.close()}
});
