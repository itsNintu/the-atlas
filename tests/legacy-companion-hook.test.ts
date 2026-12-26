import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture } from "./helpers.ts";
import { MemoryWorker } from "../src/memory.ts";
import { automaticStatusNotification } from "../src/memory-admission.ts";
import { hash } from "../src/store.ts";
import { Outbox, promptHistory, transcriptMessages } from "../plugins/atlas-memory/scripts/legacy-companion.ts";

const SCRIPT = join(import.meta.dir, "../plugins/atlas-memory/scripts/legacy-companion.ts");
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

test("mixed scripted and genuine turns only keep replies to people, including after tool calls", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const path = join(dir, "mixed.jsonl");
    const user = (uuid: string, content: string, kind?: string) => ({ type: "user", uuid, origin: { kind }, message: { content } });
    const reply = (text: string) => ({ type: "assistant", uuid: text, message: { content: [{ type: "text", text }] } });
    writeFileSync(path, [
      user("script", "private script"), reply("private automation reply"),
      user("u1", "How did the task complete?", "human"),
      { type: "user", uuid: "result", message: { content: [{ type: "tool_result", content: "private output" }] } },
      reply("Genuine answer"),
      user("job", "private annotation", "task-notification"), reply("private generated reply"),
      user("status", "[kanban] Task t_0123 completed", "human"), reply("private receipt"),
      user("u2", "I am happy the background process completed.", "human"), reply("Another answer"),
    ].map(line).join("\n"));
    expect(transcriptMessages(path).map(m => m.content)).toEqual([
      "How did the task complete?", "Genuine answer", "I am happy the background process completed.", "Another answer",
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const machineEnvelopes = [
  { event_type: "tool_call" }, { display_kind: "internal_notification" },
  { message_type: "task_notification" }, { content_type: "EXECUTION-OUTPUT" },
  { kind: "event_feed" }, { metadata: { type: "delivery_notice" } },
  { metadata: { boundary: "generated_notification", notification_source: "completion" } },
  { author_id: "native:notification:loop-tick" }, { metadata_json: '{"kind":"task-event"}' },
  { tool_calls: [{ name: "check" }] }, { tool_use_id: "call" }, { tool_result: "output" },
  { function_call: { name: "read" } }, { function_call_output: "output" },
  { metadata: { execution_output: "output" } }, { command_output: "command" }, { event_feed: [{}] },
];
const participant = (uuid: string, content: unknown) => ({
  type: "user", uuid, origin: { kind: "human" }, message: { role: "user", content },
});
const response = (id: string, text: string) => ({
  type: "assistant", uuid: id, message: { role: "assistant", id, content: [{ type: "text", text }] },
});

test("capture checks the transcript row, message, origin and individual text blocks before dropping metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const path = join(dir, "mixed.jsonl"), records: unknown[] = [];
    let id = 0;
    const speech = "I want concise results for the weekly task.";
    for (const role of ["user", "assistant"]) {
      if (role === "assistant") records.push(participant("real", "How did the task turn out?"));
      for (const wrapper of machineEnvelopes)
        expect(automaticStatusNotification({ role, content: speech, ...wrapper })).toBe(true);
      for (const wrapper of [...machineEnvelopes, { toolUseResult: "output" }, { role: "tool" },
        { isApiErrorMessage: true }, { metadata: { type: "function_call" } }]) {
        for (const slot of ["row", "message", "origin", "block"]) {
          const key = String(++id);
          const block = { type: "text", text: speech };
          const d = role === "user" ? participant(key, [block]) : response(key, speech);
          if (slot === "row") records.push({ ...d, ...wrapper });
          if (slot === "message") records.push({ ...d, message: { ...d.message, ...wrapper } });
          if (slot === "origin") records.push({ ...d, origin: { kind: role === "user" ? "human" : "model", ...wrapper } });
          if (slot === "block") records.push({ ...d, message: { ...d.message, content: [{ ...block, ...wrapper }] } });
          if (role === "user") records.push(response("script-" + key, "A reply to the generated prompt"));
        }
      }
    }
    const answer = "The tool result fields make the task report easier to read.";
    records.push({ ...response("ok", answer), tool_calls: [], function_call: null, tool_result: false,
      metadata: { about: "task_event", boundary: "delegated_result", status: "completed" } });
    writeFileSync(path, records.map(line).join("\n"));
    const expected = ["How did the task turn out?", answer];
    expect(transcriptMessages(path).map(m => m.content)).toEqual(expected);
    expect(promptHistory(path).messages.map(m => m.content)).toEqual(expected);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("streamed replies keep genuine text alongside tool calls and exclude generated fragments and reminders", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const path = join(dir, "stream.jsonl");
    const genuine = "The background process completed. Can we talk about the task?";
    const reply = "I prefer a short summary of each tool result.";
    const records: any[] = [
      participant("one", genuine),
      { ...response("one", reply), message: { id: "one", role: "assistant", content: [
        { type: "thinking", thinking: "SECRET" }, { type: "text", text: reply },
        { type: "tool_use", name: "Bash", input: "SECRET" },
      ] } },
      { type: "user", toolUseResult: "SECRET", message: { content: [{ type: "tool_result", content: "SECRET" }] } },
      response("one", "<system-reminder>SECRET<system-reminder>SECRET</system-reminder>"),
      response("one", "SECRET</system-reminder>What would you add?"),
      { ...response("job", "SECRET"), origin: { kind: "script" } },
      response("job", "SECRET continued"),
      response("receipt", "  [Alex] [completion] SECRET"),
      response("receipt", "SECRET continued"),
      response("malformed", "<system-reminder>SECRET"),
      { ...response("bad", "SECRET"), message: { role: "assistant", content: [{ type: "text", text: { key: "SECRET" } }] } },
      { ...response("mixed", ""), message: { content: [{ type: "text", text: "SECRET" }, { type: "text", text: "Command output:\nSECRET" }] } },
      participant("mixed-tool", [{ type: "tool_result", content: "SECRET" }, { type: "text", text: "SECRET" }]),
      response("mixed-tool", "SECRET reply to machine"),
      participant("two", "How should we display <task-notification> in the tutorial?"),
      response("two", "A fenced example can show the command output."),
    ];
    for (const text of ["<event-feed>SECRET</event-feed>", "Tool result:\nSECRET", "<local-command-stdout>SECRET",
      "[kanban] Task t_1234 failed", "<task-notification>SECRET</task-notification>", "<tool_call>\nSECRET"]) {
      records.push(response(text, text));
    }
    records.push(
      response("split", "Introductory block"), response("split", "Tool result:"), response("split", "SECRET"),
      response("feed", "<event-feed>SECRET"), response("feed", "</event-feed>"),
      participant("split", [{ type: "text", text: "Command output:" }, { type: "text", text: "SECRET" }]),
      response("after-split", "SECRET generated reply"),
    );
    writeFileSync(path, records.map(line).join("\n"));
    const expected = [genuine, reply + "\n\nWhat would you add?",
      "How should we display <task-notification> in the tutorial?", "A fenced example can show the command output."];
    expect(transcriptMessages(path).map(m => m.content)).toEqual(expected);
    expect(promptHistory(path).messages.map(m => m.content)).toEqual(expected.slice(-3));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a machine row masquerading as user input cannot inherit a preceding human turn", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const path = join(dir, "transitions.jsonl"), records: unknown[] = [], expected: string[] = [];
    const types = [
      "tool_call", "tool_result", "tool_output", "tool_use", "function_call", "function_call_output",
      "execution_output", "command_output", "task_event", "task_notification", "event_feed",
      "internal_notification", "generated_notification", "automatic_status", "delivery_notice", "delivery_notification",
    ];
    for (const type of types.flatMap(t => [t, t.replaceAll("_", "-"), t.toUpperCase()])) {
      for (const outer of [true, false]) {
        const id = String(records.length);
        const question = "How should I label " + type + " in the diagram?";
        const reply = "Keep the technical name and give an example.";
        expected.push(question, reply);
        records.push(
          participant(id, question),
          { type: "user", message: { content: [{ type: "tool_result", content: "SECRET" }] } },
          response(id, reply),
          outer ? { ...participant("auto-" + id, "SECRET"), type } :
            participant("auto-" + id, [{ type, text: "SECRET" }]),
          response("auto-" + id, "SECRET generated reply"),
        );
      }
    }
    writeFileSync(path, records.map(line).join("\n"));
    expect(transcriptMessages(path).map(m => m.content)).toEqual(expected);
    expect(promptHistory(path).messages.map(m => m.content)).toEqual(expected.slice(-3));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a broken row or conflicting turn breaks attribution while an injected reminder preserves it", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  try {
    const path = join(dir, "attribution.jsonl");
    const reminder = "<system-reminder>SECRET</system-reminder>";
    const history = [
      line(participant("q", "Should we wait for the job?")),
      line({ type: "user", isMeta: true, message: { content: reminder } }),
      line(response("a", "I would wait until tomorrow.")),
      line(response("generated", "SECRET first fragment")),
      line({ ...response("generated", "SECRET"), type: "event-feed" }),
      line(response("generated", "SECRET last fragment")),
      line({ ...participant("machine", "SECRET"), type: "system", metadata: { type: "delivery_notice" } }),
      line(response("auto", "SECRET reply")),
      line(participant("q2", "Thanks!")),
      '{"type":"user","message":',
      line(response("orphan", "SECRET unverified reply")),
      line(participant("q3", "Do you remember the" + reminder.repeat(8_000) + "title?")),
      line(response("a3", "We used the title you chose.")),
    ];
    writeFileSync(path, history.join("\n"));
    const expected = ["Should we wait for the job?", "I would wait until tomorrow.", "Thanks!",
      "Do you remember the title?", "We used the title you chose."];
    expect(transcriptMessages(path).map(m => m.content)).toEqual(expected);
    expect(promptHistory(path).messages.map(m => m.content)).toEqual(expected.slice(-3));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("outbox shortening uses an indexed case-sensitive part range and exact source identities", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  const box = new Outbox(dir);
  try {
    const cred = { agent_id: "test", token: "synthetic", url: "http://localhost" };
    const plans: string[] = [];
    const bindings: string[] = [];
    const query = box.db.query.bind(box.db);
    box.db.query = ((sql: string) => {
      if (sql.includes("FROM identities i LEFT JOIN delivery_targets")) plans.push(sql);
      if (sql.includes("t.scope IS NOT ?")) bindings.push(sql);
      return query(sql);
    }) as typeof box.db.query;
    const enqueue = (key: string, content: string, session = "thread") => box.enqueue(cred, session, {
      key, role: "user", occurred_at: "2026-01-02T03:04:05Z", content,
    }, null);
    const long = "z".repeat(89_999) + "🚲 tail";
    for (const key of ["u:A_%", "u:a_%", "u:ABB", "u:A_%:part:0"]) enqueue(key, long);
    enqueue("u:A_%", "short");
    enqueue("u:A_%", "short");
    const queued = box.pending(cred).map(row => JSON.parse(row.body));
    const deletions = queued.filter(x => x.operation === "delete");
    expect(deletions.map(x => x.event_id)).toEqual(["claude-code:test:thread:u:A_%:part:1"]);
    expect(queued.filter(x => x.operation === "upsert")).toHaveLength(7);
    for (const key of ["u:a_%", "u:ABB", "u:A_%:part:0"]) {
      const parts = queued.filter(x => x.metadata.message_key === key);
      expect(parts.map(x => x.content).join("")).toBe(long);
      expect(parts[1].content).toBe("🚲 tail");
    }
    expect(plans.length).toBeGreaterThan(0);
    const lookup = query("EXPLAIN QUERY PLAN " + plans[0]).all("a", "b") as any[];
    expect(lookup.map(row => row.detail).join(" ")).toContain("SEARCH i USING INDEX");
    expect(bindings.length).toBeGreaterThan(0);
    const scope = query("EXPLAIN QUERY PLAN " + bindings[0]).all("thread", "u:A_%", "scope") as any[];
    expect(scope.map(row => row.detail).join(" ")).toContain("SEARCH i USING INDEX transcript_identity");
  } finally { box.close(); rmSync(dir, { recursive: true, force: true }); }
});

async function setup(deliveries?: string[], beforeResponse?: () => void) {
  const f = await fixture();
  expect((await f.call("POST", "/v1/memory/agents", { agent_id: "claude-code", name: "Claude Code", token_hash: hash(TOKEN) })).status).toBe(200);
  let up = true;
  const requests: any[] = [];
  const server = Bun.serve({ port: 0, fetch: async (r) => {
    if (new URL(r.url).pathname === "/v1/recall") requests.push(await r.clone().json());
    if (deliveries && new URL(r.url).pathname === "/v1/events") deliveries.push(await r.clone().text());
    beforeResponse?.();
    return up ? f.app.fetch(r) : new Response("down", { status: 503 });
  } });
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  const cred = join(dir, "claude-code.json"), settings = join(dir, "settings.json"), data = join(dir, "data"), path = join(dir, "t.jsonl");
  writeFileSync(cred, JSON.stringify({ url: `http://localhost:${server.port}`, agent_id: "claude-code", name: "Claude Code", token: TOKEN }), { mode: 0o600 });
  writeFileSync(settings, JSON.stringify({ owner_author_id: "alex", recall_timeout_seconds: 5 }));
  writeFileSync(path, transcript());
  const hook = async (mode: string, input: any = {}, mcpURL = `http://localhost:${server.port}`, settingsFile = settings) => {
    const proc = Bun.spawn([process.execPath, SCRIPT, mode, data], {
      stdin: new TextEncoder().encode(JSON.stringify({ session_id: "session-1", transcript_path: path, cwd: dir, ...input })),
      stdout: "pipe", stderr: "pipe",
      env: { ...process.env, XDG_CONFIG_HOME: dir, ATLAS_CREDENTIAL_FILE: cred, ATLAS_SETTINGS_FILE: settingsFile, ATLAS_URL: mcpURL },
    });
    const [stdout, stderr, code] = [await new Response(proc.stdout).text(), await new Response(proc.stderr).text(), await proc.exited];
    return { stdout, stderr, code };
  };
  const events = () => f.store.all("SELECT event_id,revision,role,author_id,thread_id,content,operation FROM memory_events WHERE client_id='claude-code' ORDER BY event_id,revision");
  return { f, server, dir, path, cred, settings, data, requests, hook, events, setUp: (v: boolean) => { up = v; },
    close: () => { server.stop(true); f.store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("hooks capture genuine communication through the durable outbox, idempotently, with recall on prompt", async () => {
  const s = await setup();
  try {
    const prompt = await s.hook("prompt", { prompt: "What does Mira prefer?" });
    expect(prompt.code).toBe(0);
    if (prompt.stdout) expect(JSON.parse(prompt.stdout).hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(s.events()).toHaveLength(0); // The prompt path never delivers.
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({});
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0].companion).toBeUndefined();
    expect(s.requests[0].conversation_scope).toBeUndefined();
    expect(s.requests[0].unverified_speaker).toBeUndefined();
    expect(s.requests[0].embedding_wait_ms).toBeUndefined();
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

test("hooks keep machine prompts out of recall and curation even when only the transcript records their origin", async () => {
  const s = await setup();
  try {
    writeFileSync(s.settings, line({ owner_author_id: "alex", companion: true, companion_curation: true, embedding_wait_ms: 0 }));
    const question = "How do we show the task result?", answer = "I prefer one line about the outcome.";
    const prompt = "I never want to talk about the schedule again.";
    const story = [
      participant("one", question), response("one", answer),
      { ...response("legacy", "SECRET"), metadata: { display_kind: "tool_result" } },
      { ...participant("job", [{ type: "text", text: prompt }]), origin: { kind: "script" } },
      response("job", "SECRET unmarked reply"),
    ];
    writeFileSync(s.path, story.map(line).join("\n"));
    for (const fields of [
      { hook_event_name: "PostToolUse" },
      { origin: { kind: "task-notification" } }, { metadata: { message_type: "tool_call" } },
      { message: { role: "tool", metadata: { type: "execution-output" } } },
      { tool_calls: [{ id: "SECRET" }] }, { author_id: "native:notification:completion" },
    ]) {
      const r = await s.hook("prompt", { prompt: "SECRET derived content", ...fields });
      expect(r).toEqual({ stdout: "", stderr: "", code: 0 });
    }
    expect((await s.hook("prompt", { prompt })).stdout).toBe("");
    expect(s.requests).toEqual([]);
    expect((await s.hook("stop")).code).toBe(0);
    expect(s.events().map(e => e.content).sort()).toEqual([question, answer].sort());
    expect(s.f.store.one("SELECT COUNT(*) AS n FROM memory_jobs").n).toBe(2);
    const box = new Outbox(s.data);
    try {
      const queued = box.db.query("SELECT body FROM outbox").all() as {body: string}[];
      expect(queued).toHaveLength(2);
      expect(queued.every(row => JSON.parse(row.body).companion_curation === true)).toBe(true);
      expect(JSON.stringify(queued)).not.toContain("SECRET");
      expect(JSON.stringify(queued)).not.toContain(prompt);
    } finally { box.close(); }

    // A subsequent genuine turn with identical words remains eligible.
    writeFileSync(s.path, [...story, participant("two", prompt)].map(line).join("\n"));
    await s.hook("prompt", { prompt });
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0]).toMatchObject({ query: prompt, session_start: false,
      recent_context: [{ role: "user", content: question }, { role: "assistant", content: answer }] });
    expect(JSON.stringify(s.requests)).not.toContain("SECRET");
    await s.hook("end");
    expect(s.events().map(e => e.content).sort()).toEqual([question, answer, prompt].sort());
  } finally { s.close(); }
});

test("a refused continuation cannot replace an earlier capture or supply partial prompt context", async () => {
  const s = await setup();
  try {
    const original = "Keep the hand-written recipe in the family book.";
    const answer = "I understand why the handwritten copy matters to you.";
    writeFileSync(s.path, [participant("first", original), response("first", answer)].map(line).join("\n"));
    await s.hook("stop");
    const before = s.events();
    expect(before).toHaveLength(2);
    const prefix = "x".repeat(90_000);
    writeFileSync(s.path, [
      participant("first", prefix + "[completion] SECRET"),
      response("first", "SECRET follow-up"),
      participant("other", "What do you think of the rehearsal?"),
      response("other", prefix + "<task-event>SECRET</task-event>"),
    ].map(line).join("\n"));
    const prompt = "What was the result of the task?";
    await s.hook("prompt", { prompt });
    expect(s.requests[0].recent_context).toEqual([{ role: "user", content: "What do you think of the rehearsal?" }]);
    await s.hook("stop");
    expect(s.events().filter(e => e.event_id.includes(":first:"))).toEqual(before);
    expect(s.events()).toHaveLength(3);
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({ delivered: 3 });
    expect(JSON.stringify(s.events())).not.toContain("SECRET");
  } finally { s.close(); }
});

test("the hook can honor a public audience before clipping or contacting the server",async()=>{
  const s=await setup();
  try {
    const warning="I’m sharing my entire screen. "+"The next slide is a map. ".repeat(60);
    for(const companion of [true,false]) {
      const session_id="broadcast-"+companion;
      writeFileSync(s.settings,line({owner_author_id:"alex",companion,companion_curation:true,embedding_wait_ms:0}));
      const rows=[participant("camera",warning),response("ok","All right.")];
      writeFileSync(s.path,rows.map(line).join("\n"));
      await s.hook("stop",{session_id});
      const before=s.requests.length;
      await s.hook("prompt",{session_id,prompt:"Where do I live?"});
      expect(s.requests.length).toBe(before);
      writeFileSync(s.path,[...rows,participant("alone","I stopped sharing my screen.")].map(line).join("\n"));
      await s.hook("stop",{session_id});
      await s.hook("prompt",{session_id,prompt:"Where do I live?"});
      expect(s.requests.length).toBe(before+1);
      expect(s.requests.at(-1).query).toBe("Where do I live?");
      await s.hook("prompt",{session_id,prompt:"I'm sharing my screen again. Where do I live?"});
      expect(s.requests.length).toBe(before+1);
      const publish="Can I quote you in my zine?";
      await s.hook("prompt",{session_id,prompt:"Where do I live? "+"Background. ".repeat(1400)+publish});
      expect(s.requests.length).toBe(before+1);
      writeFileSync(s.path,[participant("quote",publish),response("answer","I’m alone again.")].map(line).join("\n"));
      await s.hook("stop",{session_id});
      await s.hook("prompt",{session_id,prompt:"Where do I live?"});
      expect(s.requests.length).toBe(before+1);
      const lineToEdit="Translate the next message. "+"I need precise punctuation. ".repeat(55);
      writeFileSync(s.path,[participant("edit",lineToEdit),response("ready","Ready.")].map(line).join("\n"));
      await s.hook("stop",{session_id});
      const after=s.requests.length;
      await s.hook("prompt",{session_id,prompt:"Where do I live?"});
      expect(s.requests.length).toBe(after);
      const staged=[participant("practice","I’m working on my pronunciation."),
        response("tutor","Repeat after me. "+"Listen to the sounds. ".repeat(38))];
      writeFileSync(s.path,staged.map(line).join("\n"));
      await s.hook("stop",{session_id});
      await s.hook("prompt",{session_id,prompt:"Where do I live?"});
      expect(s.requests.length).toBe(after);
    }
  } finally {s.close();}
});

test("a local assignment can veto an unrecorded lookup without forwarding the transcript",async()=>{
  const s=await setup();
  try {
    for (const companion of [true,false]) for (const owner_author_id of ["alex",null]) {
      const session_id="practice-"+companion+"-"+(owner_author_id??"guest");
      writeFileSync(s.settings,line({owner_author_id,companion,companion_curation:true,embedding_wait_ms:0}));
      const ask=(prompt="Where do I live?")=>s.hook("prompt",{session_id,prompt});
      const before=s.requests.length;
      // Prompt delivery can precede the Stop callback that commits
      // the prior exchange. Neither message may be sent as context.
      for (const rows of [
        [participant("practice","Help me with pronunciation."),response("tutor","Repeat after me."),participant("ready","Okay.")],
        [participant("warning","I’m sharing my screen."),response("heard","Understood.")],
        [participant("voice","My colleague is speaking now."),response("heard","Understood.")],
        [participant("hello","Hello."),response("new","Your friend is speaking now.")],
        [participant("limit","Please don't use any history."),response("heard","Understood.")],
      ]) {
        writeFileSync(s.path,rows.map(line).join("\n"));
        expect((await ask()).code).toBe(0);
        expect(s.requests.length,rows[0].uuid).toBe(before);
      }
      const plain=[participant("reader","I am reading a play."),response("book","How is it?")];
      writeFileSync(s.path,plain.map(line).join("\n"));
      await ask("Please proofread this. Where do I live?");
      expect(s.requests.length).toBe(before);
      await ask();
      expect(s.requests.length).toBe(before+1);
      expect(s.requests.at(-1).recent_context).toEqual([]);
    }
  } finally {s.close();}
});

test("clipping recent context cannot turn a discussion into a standalone machine receipt", async () => {
  const s = await setup();
  try {
    for (const companion of [false, true]) {
      writeFileSync(s.settings, line({ owner_author_id: "alex", companion, embedding_wait_ms: 0 }));
      const size = companion ? 601 : 600;
      const question = "Should a completion receipt use this format?";
      const answer = "I would present the example as a quotation.\n" + "[completion] ".padEnd(size, "x");
      writeFileSync(s.path, [participant("q", question), response("a", answer)].map(line).join("\n"));
      const session_id = "example-" + size;
      await s.hook("stop", { session_id });
      expect(s.events().some(e => e.thread_id === session_id && e.content === answer)).toBe(true);
      await s.hook("prompt", { session_id, prompt: "Why did you choose that?" });
      expect(s.requests.at(-1)).toMatchObject({ recent_context: [], session_start: false });
    }
  } finally { s.close(); }
});

test("prompt reads only the transcript tail, excludes the prompt itself and leaves full capture to stop", async () => {
  const s = await setup();
  try {
    const largeResult = line({ type: "user", message: { content: [{ type: "tool_result", content: "private ".repeat(98_000) }] } });
    const prompt = "What should I try?";
    const current = line({ type: "user", uuid: "u3", origin: { kind: "human" }, message: { content: prompt } });
    writeFileSync(s.path, largeResult + "\n" + transcript() + "\n" + current);
    expect(promptHistory(s.path).truncated).toBe(true);
    await s.hook("prompt", { prompt });
    expect(s.requests[0]).toMatchObject({ session_start: false, query: prompt, recent_context: [
      { role: "assistant", content: "Noted: Mira prefers tea.\n\nAnything else?" },
      { role: "user", content: "Second fictional message" },
    ] });
    expect(JSON.stringify(s.requests[0])).not.toContain("private");
    writeFileSync(s.path, transcript() + "\n" + largeResult + "\n" + current);
    // A very large tool response can hide all previous turns from the bounded
    // tail. This is unknown history and must not trigger profile injection.
    await s.hook("prompt", { prompt });
    expect(s.requests[1]).toMatchObject({ session_start: false, recent_context: [] });
    expect(s.requests).toHaveLength(2);
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({});
    await s.hook("stop");
    expect(s.events()).toHaveLength(4);
    expect(JSON.stringify(s.events())).not.toContain("private");
    writeFileSync(s.path, current);
    await s.hook("prompt", { prompt });
    expect(s.requests[2]).toMatchObject({ session_start: true, recent_context: [] });
  } finally { s.close(); }
});

test("a changed first part re-establishes unchanged tails after root invalidation", async () => {
  const s = await setup();
  try {
    const write = (initial: string) => writeFileSync(s.path, line({
      type: "user", uuid: "large", origin: { kind: "human" },
      message: { content: initial + "x".repeat(89_998) + "🚲 tail" },
    }));
    for (const initial of ["A", "B", "B"]) {
      write(initial);
      await s.hook("stop");
      const heads = s.f.store.all(
        "SELECT e.revision,e.content,e.status FROM memory_heads h JOIN memory_events e ON e.id=h.event_pk ORDER BY e.event_id");
      expect(heads).toHaveLength(2);
      expect(heads.map(h => h.content).join("")).toBe(initial + "x".repeat(89_998) + "🚲 tail");
      expect(heads.map(h => h.status)).toEqual(["pending", "pending"]);
      expect(heads.map(h => h.revision)).toEqual(initial === "A" ? [1,1] : [2,2]);
    }
  } finally { s.close(); }
});

test("changing owner settings leaves queued and delivered speakers intact, including edited and new parts", async () => {
  const s = await setup();
  try {
    const originalTime = "2026-01-04T00:00:00.000Z";
    const write = (timestamp: string, ...texts: string[]) => writeFileSync(s.path, texts.map((content, i) => line({
      type: "user", uuid: String(i), timestamp, origin: { kind: "human" }, message: { content },
    })).join("\n"));
    const authors = () => s.events().map(e => [e.event_id.split(":").slice(-3).join(":"), e.revision, e.author_id]);
    const guest = "claude-code:user:unknown";
    writeFileSync(s.settings, "{}");
    write(originalTime, "A guest's original message");
    s.setUp(false);
    await s.hook("stop");
    writeFileSync(s.settings, JSON.stringify({ owner_author_id: "alex" }));
    write(originalTime, "A guest's original message", "A new message");
    s.setUp(true);
    await s.hook("stop");
    expect(authors()).toEqual([["0:part:0", 1, guest], ["1:part:0", 1, "alex"]]);

    // An edit can add a part for which there is no earlier outbox identity.
    write("2026-01-05T00:00:00.000Z", "Updated " + "a".repeat(90_000), "A new message");
    await s.hook("stop");
    const expected = [["0:part:0", 1, guest], ["0:part:0", 2, guest], ["0:part:1", 1, guest], ["1:part:0", 1, "alex"]];
    expect(authors()).toEqual(expected);
    expect(s.f.store.all("SELECT DISTINCT occurred_at FROM memory_events")).toEqual([{ occurred_at: originalTime }]);
    // A settings read failure must not downgrade old owner messages either.
    writeFileSync(s.settings, "{");
    await s.hook("end");
    expect(authors()).toEqual(expected);
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({ delivered: 4 });
  } finally { s.close(); }
});

test("Claude pins private episode curation and assistant audience at first capture across retries, edits and retention", async () => {
  const s = await setup();
  try {
    const turn = (key: string, text: string, spoof: boolean) => [
      { type: "user", uuid: key, origin: { kind: "human" }, message: { content: text } },
      { type: "assistant", uuid: key, message: { id: key, content: [{ type: "text", text }] } },
    ].map(row => line({ ...row, companion_curation: spoof, metadata: {
      companion_curation: spoof, conversation_audience: spoof ? "thread" : "agent",
    }})).join("\n");
    const write = (first: string, second?: string) => writeFileSync(s.path, turn("first", first, true)
      + (second ? "\n" + turn("second", second, false) : ""));
    const outbox = () => {
      const box = new Outbox(s.data);
      try {
        return (box.db.query("SELECT body FROM outbox WHERE superseded=0 AND body<>'{}' ORDER BY id,revision").all() as any[])
          .map(r => JSON.parse(r.body));
      } finally { box.close(); }
    };
    // Presentation alone leaves private episode curation off. A retry must
    // keep the identical body, even when the next hook opts into curation.
    writeFileSync(s.settings, line({ owner_author_id: "alex", companion: true }));
    write("Original");
    s.setUp(false);
    await s.hook("stop");
    const pending = outbox();
    expect(pending).toHaveLength(2);
    for (const event of pending) {
      expect(event.companion_curation).toBeUndefined();
      expect(event.metadata.companion_curation).toBeUndefined();
    }
    writeFileSync(s.settings, line({ companion_curation: true }));
    write("Original", "Second");
    s.setUp(true);
    await s.hook("end");
    expect(outbox().filter(e => e.content === "Original")).toEqual(pending);
    expect(s.events()).toHaveLength(4);
    const events = outbox().filter(e => e.content === "Second");
    expect(events).toHaveLength(2);
    for (const e of events) {
      expect(e.companion_curation).toBe(true);
      expect(e.metadata.companion_curation).toBeUndefined();
    }

    const box = new Outbox(s.data);
    try {
      box.db.exec("UPDATE outbox SET created=0");
      box.retain(1);
    } finally { box.close(); }
    expect(outbox()).toEqual([]);
    const extended = "x".repeat(89_999) + "🚲 tail";
    write(extended, "Second");
    await s.hook("stop");
    writeFileSync(s.settings, line({ owner_author_id: "alex", companion: false, companion_curation: false }));
    write(extended, extended);
    await s.hook("stop");
    await s.hook("end");
    expect(s.events()).toHaveLength(12);
    const edits = outbox();
    expect(edits).toHaveLength(8);
    for (const e of edits) {
      const original = e.metadata.message_key.endsWith(":first");
      expect(e.revision).toBe(e.metadata.part_index ? 1 : 2);
      expect(e.companion_curation).toBe(original ? undefined : true);
      expect(e.metadata.companion_curation).toBeUndefined();
      if (e.role === "assistant") expect(e.metadata.conversation_audience).toBe(original ? "agent" : "thread");
      else expect(e.author_id).toBe(original ? "alex" : "claude-code:user:unknown");
    }
    expect(s.f.store.all("SELECT companion_curation, count(*) AS n FROM memory_events GROUP BY companion_curation ORDER BY 1"))
      .toEqual([{ companion_curation: 0, n: 6 }, { companion_curation: 1, n: 6 }]);
  } finally { s.close(); }
});

test("Claude settings opt into companion once for a prompt and carry the same opt-in to MCP", async () => {
  const s = await setup();
  try {
    writeFileSync(s.settings, JSON.stringify({ companion: true, embedding_wait_ms: 0, max_recall_tokens: 300 }));
    expect(JSON.parse((await s.hook("headers")).stdout)).toEqual({
      Authorization: `Bearer ${TOKEN}`, "X-Atlas-Capture": "automatic", "X-Atlas-Companion": "true",
      "X-Atlas-Unverified-Speaker": "true",
    });
    const prompt = "I am grieving. Just listen.";
    const result = await s.hook("prompt", { prompt });
    expect(result.code).toBe(0);
    const packet = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    expect(packet).toContain("Companion simulation");
    expect(packet).not.toContain("recall_");
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0]).toMatchObject({
      query: prompt, token_budget: 300, response_format: "native-v1", companion: true, embedding_wait_ms: 0,
      thread_id: "session-1", conversation_scope: "thread", unverified_speaker: true,
    });
    const box = new Outbox(s.data);
    try {
      const receipts = box.db.query("SELECT kind,details FROM receipts").all() as any[];
      expect(receipts.map(r => r.kind)).toEqual(["recall"]);
      expect(receipts[0].details).not.toContain(prompt);
      expect(receipts[0].details).not.toContain(TOKEN);
    } finally { box.close(); }
    for (const owner_author_id of ["guest", "alex"]) {
      writeFileSync(s.settings, JSON.stringify({ companion: true, owner_author_id, embedding_wait_ms: 0 }));
      await s.hook("prompt", { prompt });
      const request = s.requests.at(-1);
      expect(request.companion).toBe(true);
      expect(request.conversation_scope).toBe(owner_author_id === "alex" ? undefined : "thread");
      expect(request.unverified_speaker).toBe(owner_author_id !== "alex");
    }
    expect(s.requests).toHaveLength(3);
    await s.hook("stop");
    expect(s.events()).toHaveLength(3);
    expect(JSON.stringify(s.events())).not.toContain(prompt);
  } finally { s.close(); }
});

test("curation alone protects the read audience without injecting companion cues", async () => {
  const s = await setup();
  try {
    const prompt = "I am grieving. Just listen.";
    for (const owner_author_id of [undefined, null, "guest", "Alex", " alex ", "alex"]) {
      writeFileSync(s.settings, line({ owner_author_id, companion: false, companion_curation: true, embedding_wait_ms: 0 }));
      expect(JSON.parse((await s.hook("headers")).stdout)).toEqual({
        Authorization: `Bearer ${TOKEN}`, "X-Atlas-Capture": "automatic", "X-Atlas-Companion-Curation": "true",
        ...(owner_author_id === "alex" ? {} : { "X-Atlas-Unverified-Speaker": "true" }),
      });
      expect((await s.hook("prompt", { prompt })).stdout).toBe("");
      const request = s.requests.at(-1);
      expect(request.companion).toBeUndefined();
      expect(request.companion_curation).toBeUndefined();
      expect(request.conversation_scope).toBe(owner_author_id === "alex" ? undefined : "thread");
      expect(request.unverified_speaker).toBe(owner_author_id !== "alex");
    }
    expect(s.f.store.one("SELECT count(*) AS n FROM memory_recalls").n).toBe(6);
    writeFileSync(s.settings, line({ companion: true, companion_curation: true }));
    expect(JSON.parse((await s.hook("headers")).stdout)).toEqual({
      Authorization: `Bearer ${TOKEN}`, "X-Atlas-Capture": "automatic",
      "X-Atlas-Companion": "true", "X-Atlas-Companion-Curation": "true",
      "X-Atlas-Unverified-Speaker": "true",
    });
  } finally { s.close(); }
});

test("a broken settings file cannot widen recall, capture messages, or release a bearer", async () => {
  const s = await setup();
  try {
    for (const contents of [
      '{"companion_curation": true, "private": "SENSITIVE"', "null", "[]", '"alex"',
      line({ companion: "true" }), line({ companion: { curation: true } }), line({ capture_paused: "true" }),
      line({ companion_curation: 1, owner_author_id: "alex" }),
      line({ companion_curation: true, owner_author_id: ["alex"] }), line({ companion: true, max_recall_tokens: "0" }),
      undefined,
    ]) {
      if (contents === undefined) rmSync(s.settings);
      else writeFileSync(s.settings, contents);
      for (const mode of ["headers", "prompt", "stop"]) {
        const result = await s.hook(mode, { prompt: "SENSITIVE" });
        expect(result).toEqual({ code: 0, stdout: "", stderr: "atlas-memory: atlas_settings_invalid\n" });
      }
    }
    expect(s.requests).toEqual([]);
    expect(s.events()).toEqual([]);
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({});
    writeFileSync(s.settings, line({ custom_option: { enabled: true }, companion_curation: true }));
    expect(JSON.parse((await s.hook("headers")).stdout)["X-Atlas-Unverified-Speaker"]).toBe("true");
  } finally { s.close(); }
});

test("a local pause survives rescans, speaker and credential changes, and a missing credential", async () => {
  const sent: string[] = [];
  const s = await setup(sent);
  try {
    const saved = readFileSync(s.cred, "utf8");
    writeFileSync(s.settings, line({ capture_paused: true, companion: true, companion_curation: true }));
    expect(JSON.parse((await s.hook("headers")).stdout)).toEqual({});
    const privateTurn = [
      participant("private", "A private message."), response("answer", "A private response."),
    ];
    writeFileSync(s.path, privateTurn.map(line).join("\n"));
    for (const mode of ["prompt", "stop", "end"]) {
      if (mode === "end") rmSync(s.cred);
      expect(await s.hook(mode, { session_id: mode, prompt: "A private message." }))
        .toEqual({ code: 0, stdout: "", stderr: "" });
    }
    // The private turn is outside the prompt window. A Stop must also
    // withhold private assistant replies and edits from its full scan.
    writeFileSync(s.path, [...privateTurn, { type: "attachment", data: "x".repeat(530_000) },
      participant("again", "What changed?"), response("edit", "A further private reply."),
    ].map(line).join("\n"));
    for (const cred of [{ ...JSON.parse(saved), agent_id: "switched", token: "synthetic-other" }, JSON.parse(saved)]) {
      writeFileSync(s.cred, line(cred), { mode: 0o600 });
      writeFileSync(s.settings, line({ owner_author_id: cred.agent_id === "switched" ? "alex" : "guest", capture_paused: false }));
      for (const session_id of ["prompt", "stop", "end"]) {
        for (const mode of ["prompt", "stop", "end"])
          expect(await s.hook(mode, { session_id, prompt: "What changed?" })).toEqual({ code: 0, stdout: "", stderr: "" });
      }
      await s.hook("prompt", { session_id: null, prompt: "What changed?" });
    }
    expect(s.requests).toEqual([]);
    expect(sent).toEqual([]);
    expect(JSON.parse((await s.hook("status")).stdout)).toMatchObject({ paused_sessions: 3, outbox: {} });
    const box = new Outbox(s.data);
    try {
      expect(box.db.query("SELECT * FROM identities").all()).toEqual([]);
      expect(box.db.query("SELECT * FROM receipts").all()).toEqual([]);
    } finally { box.close(); }
    writeFileSync(s.path, line(participant("fresh", "The new session starts here.")));
    await s.hook("prompt", { session_id: "fresh", prompt: "The new session starts here." });
    await s.hook("stop", { session_id: "fresh" });
    expect(s.requests.map(r => r.recent_context)).toEqual([[]]);
    expect(s.events().map(e => [e.thread_id, e.content])).toEqual([["fresh", "The new session starts here."]]);
    expect(JSON.parse((await s.hook("headers")).stdout).Authorization).toBe(`Bearer ${TOKEN}`);
  } finally { s.close(); }
});

test("resuming a different session bypasses a full page of paused pending messages without releasing them", async () => {
  const sent: string[] = [];
  const s = await setup(sent);
  try {
    const cred = JSON.parse(readFileSync(s.cred, "utf8"));
    const box = new Outbox(s.data);
    let before: ReturnType<Outbox["pending"]>;
    try {
      for (let i = 0; i < 60; i++) box.enqueue(cred, "session-1", {
        key: "u:" + i, role: "user", content: i ? "A pending message." : "x".repeat(90_001), occurred_at: "2026-01-01T00:00:00Z",
      }, "alex", true);
      before = box.pending(cred, 100);
      expect(before).toHaveLength(61);
      box.db.exec("DROP TABLE delivery_targets");
    } finally { box.close(); }
    writeFileSync(s.settings, line({ capture_paused: true }));
    await s.hook("prompt", { prompt: "Pause via settings." });
    expect(JSON.parse((await s.hook("adopt-outbox")).stdout).adopted).toBe(61);
    writeFileSync(s.settings, line({}));
    writeFileSync(s.path, line(participant("new", "A different session.")));
    await s.hook("stop", { session_id: "session-2" });
    await s.hook("end");
    expect(sent.map(body => JSON.parse(body).thread_id)).toEqual(["session-2"]);
    const reopened = new Outbox(s.data);
    try {
      expect(reopened.pending(cred, 100)).toEqual(before);
      expect(reopened.held(cred)).toMatchObject({ paused_pending: 61 });
      expect(reopened.canUseContext(cred, "session-1", "u:0", "alex")).toBe(false);
    } finally { reopened.close(); }
  } finally { s.close(); }
});

test("a concurrent pause suppresses the rest of a delivery batch and drops an in-flight lookup result", async () => {
  const sent: string[] = [];
  let session = "session-1";
  const s = await setup(sent, () => control.pauseCapture(session));
  const control = new Outbox(s.data);
  try {
    await s.hook("stop");
    expect(sent).toHaveLength(1); // The request already sent cannot be withdrawn.
    expect(s.events()).toHaveLength(1);
    expect(control.status()).toEqual({ delivered: 1, pending: 2 });
    session = "second";
    writeFileSync(s.path, "");
    writeFileSync(s.settings, line({ companion: true, embedding_wait_ms: 0 }));
    const result = await s.hook("prompt", { session_id: session, prompt: "I am grieving. Just listen." });
    expect(s.requests).toHaveLength(1);
    expect(result).toEqual({ code: 0, stdout: "", stderr: "" });
    expect(control.db.query("SELECT * FROM receipts").all()).toEqual([]);
  } finally { control.close(); s.close(); }
});

test("an absent optional default file keeps ordinary capture and recall", async () => {
  const s = await setup();
  try {
    const hook = (mode: string) => s.hook(mode, { prompt: "What does Mira prefer?" }, undefined, "");
    expect(JSON.parse((await hook("headers")).stdout)).toEqual({
      Authorization: `Bearer ${TOKEN}`, "X-Atlas-Capture": "automatic",
    });
    await hook("prompt");
    expect(s.requests[0].conversation_scope).toBeUndefined();
    expect(s.requests[0].unverified_speaker).toBeUndefined();
    await hook("stop");
    expect(s.events().map(e => e.author_id)).toEqual(["agent:claude-code", "claude-code:user:unknown", "claude-code:user:unknown"]);
    expect(s.f.store.one("SELECT sum(companion_curation) AS n FROM memory_events").n).toBe(0);
  } finally { s.close(); }
});

test("curation-only Claude prompt and MCP agree on private facts even with a server-mapped owner credential", async () => {
  const s = await setup();
  const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = s.f.owner.workspace_id + "/claude-code";
    const worker = new MemoryWorker(s.f.store, s.f.app.memory.inference);
    const actor = s.f.store.authenticate(TOKEN);
    const speakers = [["alex", "home", "Bergen"], [undefined, "visit", "Madrid"]] as const;
    const configure = (owner_author_id?: string) => writeFileSync(s.settings,
      line({ owner_author_id, companion_curation: true, embedding_wait_ms: 0 }));
    for (const [owner, session_id, city] of speakers) {
      configure(owner);
      writeFileSync(s.path, line({ type: "user", uuid: "entry", timestamp: "2026-03-04T00:00:00Z",
        origin: { kind: "human" }, message: { content: `The Willow archive is in ${city}.` } }));
      await s.hook("stop", { session_id });
      // Explicit assertions over synthetic events, independent of extraction.
      const e = s.f.store.one("SELECT * FROM memory_events WHERE thread_id=?", session_id);
      worker.apply(e, {
        scope: "agent:claude-code", kind: "assertion", subject: "Willow archive", predicate: "located_in",
        object: city, object_entity: false, valid_from: e.occurred_at, valid_to: null, importance: 0.8, confidence: 0.9,
        evidence_event_ids: [e.event_id],
      }, undefined, "disabled", s.f.app.memory.authorize(actor, "claude-code"));
    }
    s.f.store.run("UPDATE memory_jobs SET status='succeeded', completed_at=created_at");
    s.f.store.run("UPDATE memory_events SET status='processed', processed_at=accepted_at");
    writeFileSync(s.path, "");
    const prompt = "Where is the Willow archive?";
    for (const [owner, session_id, city] of speakers) {
      configure(owner);
      const hook = await s.hook("prompt", { session_id, prompt });
      const context = JSON.parse(hook.stdout).hookSpecificOutput.additionalContext;
      expect(context).toContain(city);
      expect(context).not.toContain(owner ? "Madrid" : "Bergen");
      const headers = JSON.parse((await s.hook("headers")).stdout);
      const rpc = await s.f.app.fetch(new Request("http://localhost/mcp", {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: line({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
          name: "recall", arguments: { query: prompt, thread_id: session_id, embedding_wait_ms: 0 },
        }}),
      })).then(r => r.json()) as any;
      expect(rpc.result.structuredContent.retrieval.conversation_scope).toBe(owner ? "agent" : "thread");
      expect(rpc.result.structuredContent.context).toBe(context);
    }
  } finally {
    if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
    s.close();
  }
});

test("protected follow-ups only forward history captured for the current speaker", async () => {
  const s = await setup();
  try {
    const query = async () => {
      await s.hook("prompt", { prompt: "What about that one?" });
      return s.requests.at(-1).recent_context;
    };
    writeFileSync(s.settings, line({ companion_curation: true, owner_author_id: "alex", embedding_wait_ms: 0 }));
    expect(await query()).toEqual([]);
    await s.hook("stop");
    expect(await query()).toEqual([
      { role: "assistant", content: "Noted: Mira prefers tea.\n\nAnything else?" },
      { role: "user", content: "Second fictional message" },
    ]);
    writeFileSync(s.settings, line({ companion: true, embedding_wait_ms: 0 }));
    expect(await query()).toEqual([]);
    await s.hook("stop");
    expect(await query()).toEqual([]);
    writeFileSync(s.path, line({ type: "user", uuid: "guest", origin: { kind: "human" }, message: { content: "Guest message" } }));
    await s.hook("stop");
    expect(await query()).toEqual([{ role: "user", content: "Guest message" }]);
    writeFileSync(s.settings, line({ companion: true, owner_author_id: "alex", embedding_wait_ms: 0 }));
    expect(await query()).toEqual([]);
  } finally { s.close(); }
});

test("a guest's relationship question only receives signals from the current Claude session", async () => {
  const s = await setup();
  try {
    const worker = new MemoryWorker(s.f.store, s.f.app.memory.inference);
    const actor = s.f.store.authenticate(TOKEN);
    for (const [session_id, timestamp, content, owner_author_id] of [
      ["owner", "2026-01-03T12:00:00Z", "You betrayed my trust.", "alex"],
      ["guest", "2026-01-04T12:00:00Z", "I trust you.", undefined],
    ] as const) {
      writeFileSync(s.settings, JSON.stringify({ companion: true, companion_curation: true, owner_author_id, embedding_wait_ms: 0 }));
      writeFileSync(s.path, line({ type: "user", uuid: session_id, timestamp, origin: { kind: "human" }, message: { content } }));
      await s.hook("stop", { session_id });
      // Explicit evidence over the real hook events. No provider is involved.
      const e = s.f.store.one("SELECT * FROM memory_events WHERE thread_id=?", session_id);
      worker.apply(e, {
        kind: "episode", scope: "agent:claude-code", subject: "Speaker", predicate: "shared_experience", object: content,
        object_entity: false, valid_from: e.occurred_at, valid_to: null, importance: 0.8, confidence: 0.9, evidence_event_ids: [e.event_id],
      }, undefined, "disabled", s.f.app.memory.authorize(actor, "claude-code"));
      s.f.store.run("UPDATE memory_jobs SET status='succeeded', completed_at=? WHERE id=?", e.accepted_at, e.job_id);
      s.f.store.run("UPDATE memory_events SET status='processed', processed_at=? WHERE id=?", e.accepted_at, e.id);
    }
    const prompt = "How has our relationship changed?";
    const background = async (session_id: string) => {
      const response = await s.hook("prompt", { prompt, session_id });
      return JSON.parse(response.stdout).hookSpecificOutput.additionalContext;
    };
    const guest = await background("guest");
    expect(guest).toContain("2026-01-04 trust");
    expect(guest).not.toContain("2026-01-03");
    writeFileSync(s.path, "");
    writeFileSync(s.settings, JSON.stringify({ companion: true, owner_author_id: "alex", embedding_wait_ms: 0 }));
    const owner = await background("another-owner-session");
    expect(owner).toContain("2026-01-03 rupture");
    expect(owner).not.toContain("2026-01-04");
  } finally { s.close(); }
});

for (const setting of ["companion", "companion_curation"]) test(`${setting} requires a real guest session and confirmed read scope`, async () => {
  const s = await setup();
  try {
    writeFileSync(s.settings, JSON.stringify({ [setting]: true, embedding_wait_ms: 0 }));
    const prompt = "I am grieving. Just listen.";
    for (const session_id of ["", null, "  ", 123, {}, "x".repeat(513)]) {
      expect((await s.hook("prompt", { session_id, prompt })).stdout).toBe("");
      await s.hook("stop", { session_id });
    }
    expect(s.requests).toHaveLength(0);
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({});

    // Exercise the real recall response through an older or mismatched server.
    const recall = s.f.app.memory.recall.bind(s.f.app.memory);
    for (const [owner_author_id, scope] of [[undefined, undefined], [undefined, "agent"], ["alex", undefined]]) {
      writeFileSync(s.settings, line({ [setting]: true, owner_author_id, embedding_wait_ms: 0 }));
      s.f.app.memory.recall = async (...args) => {
        const packet = await recall(...args);
        Reflect.set(packet.retrieval, "conversation_scope", scope);
        return packet;
      };
      expect((await s.hook("prompt", { prompt })).stdout).toBe("");
    }
    expect(s.requests).toHaveLength(3);
    const box = new Outbox(s.data);
    try {
      const receipts = box.db.query("SELECT kind,details FROM receipts").all() as any[];
      expect(receipts.map(r => [r.kind, JSON.parse(r.details).type])).toEqual([
        ["recall_failure", "conversation_scope_unconfirmed"],
        ["recall_failure", "conversation_scope_unconfirmed"],
        ["recall_failure", "conversation_scope_unconfirmed"],
      ]);
      expect(JSON.stringify(receipts)).not.toMatch(/grieving|memory_ids|recall_id/);
    } finally { box.close(); }
  } finally { s.close(); }
});

test("an outage leaves captures pending; the next hook delivers the identical bodies", async () => {
  const s = await setup();
  try {
    s.setUp(false);
    expect((await s.hook("prompt", { prompt: "hello" })).stdout).toBe("");
    expect((await s.hook("stop")).code).toBe(0);
    expect(s.events()).toHaveLength(0);
    // A new reply arrives while Atlas is down; then Atlas recovers.
    writeFileSync(s.path, transcript([{ type: "assistant", uuid: "a3", timestamp: "2026-01-01T00:02:00.000Z", message: { id: "msg_3", role: "assistant", content: [{ type: "text", text: "Fictional later reply." }] } }]));
    s.setUp(true);
    expect((await s.hook("stop")).code).toBe(0);
    expect(s.events().map((e: any) => e.event_id)).toContain("claude-code:claude-code:session-1:a:msg_3:part:0");
    expect(s.events()).toHaveLength(4);
    const failures = new (await import("bun:sqlite")).Database(join(s.dir, "data", "outbox.sqlite"))
      .query("SELECT kind FROM receipts WHERE kind='recall_failure'").all();
    expect(failures).toHaveLength(1);
    expect(s.requests).toHaveLength(1);
  } finally { s.close(); }
});

test("an upgrade preserves unassigned old queue bodies, delivers new messages, and allows explicit same-agent adoption", async () => {
  const s = await setup();
  try {
    s.setUp(false);
    await s.hook("stop");
    const legacy = new Outbox(s.data);
    const bodies = (box: Outbox) => box.db.query("SELECT id,revision,body FROM outbox WHERE acked=0 AND superseded=0 ORDER BY id").all();
    const prior = bodies(legacy);
    expect(prior).toHaveLength(3);
    legacy.db.exec("DROP TABLE delivery_targets"); // Simulate the installed v1.0 outbox.
    legacy.close();
    s.setUp(true);
    writeFileSync(s.path, transcript([{ type: "user", uuid: "after", origin: { kind: "human" }, message: { content: "New turn after upgrade" } }]));
    await s.hook("stop");
    expect(s.events().map(e => e.content)).toEqual(["New turn after upgrade"]);
    const upgraded = new Outbox(s.data);
    expect(bodies(upgraded)).toEqual(prior);
    upgraded.close();
    const status = JSON.parse((await s.hook("status")).stdout);
    expect(status.outbox).toEqual({ delivered: 1, pending: 3 });
    expect(status.held).toEqual({ legacy_identities: 3, legacy_pending: 3, other_credential_pending: 0 });
    const saved = readFileSync(s.cred, "utf8");
    writeFileSync(s.cred, JSON.stringify({ ...JSON.parse(saved), agent_id: "unrelated" }));
    expect(JSON.parse((await s.hook("adopt-outbox")).stdout).adopted).toBe(0);
    writeFileSync(s.cred, saved);
    expect(JSON.parse((await s.hook("adopt-outbox")).stdout).adopted).toBe(3);
    expect(JSON.parse((await s.hook("adopt-outbox")).stdout).adopted).toBe(0);
    expect(s.events()).toHaveLength(1); // Adoption is local and sends no content.
    await s.hook("end");
    await s.hook("stop");
    expect(s.events()).toHaveLength(4);
    expect(JSON.parse((await s.hook("status")).stdout).outbox).toEqual({ delivered: 4 });
  } finally { s.close(); }
});

test("an adopted legacy queue withholds machine-only messages and their pending parts without changing them or blocking genuine delivery", async () => {
  const sent: string[] = [];
  const s = await setup(sent);
  try {
    writeFileSync(s.path, "");
    const cred = JSON.parse(readFileSync(s.cred, "utf8"));
    const box = new Outbox(s.data);
    const held = (b: Outbox) => b.db.query("SELECT * FROM outbox WHERE id NOT LIKE '%:genuine:part:%' ORDER BY id").all();
    let before: unknown[], genuine: string;
    try {
      const add = (key: string, content = "Placeholder") => box.enqueue(cred, "legacy", {
        key: "a:" + key, role: "assistant", content, occurred_at: "2026-01-02T03:04:05Z",
      }, "alex");
      // Construct pending payloads as an old hook could have retained them.
      // A machine-only page before the genuine event must not starve it.
      for (let i = 0; i < 60; i++) add(String(i));
      add("first", "x".repeat(90_000) + "Unmarked continuation");
      add("last", "y".repeat(90_000) + "Replaced by machine data");
      const notices = [
        "[completion] SECRET", "Command output:\nSECRET", "<task-notification>SECRET</task-notification>",
        "<system-reminder>SECRET</system-reminder>", "<local-command-stdout>SECRET",
      ];
      for (const [i, row] of box.pending(cred, 100).entries()) {
        const body = JSON.parse(row.body);
        if (body.metadata.message_key === "a:first" && body.metadata.part_index === 1) continue;
        if (body.metadata.message_key === "a:last" && body.metadata.part_index === 0) continue;
        body.content = notices[i % notices.length];
        box.db.query("UPDATE outbox SET body=? WHERE id=? AND revision=?").run(line(body), row.id, row.revision);
      }
      box.db.exec("UPDATE outbox SET created = 1");
      add("genuine", "A concise description of a task result is helpful.");
      genuine = box.pending(cred, 100).at(-1)!.body;
      before = held(box);
      expect(before).toHaveLength(64);
      box.db.exec("DROP TABLE delivery_targets");
    } finally { box.close(); }
    expect(JSON.parse((await s.hook("adopt-outbox")).stdout).adopted).toBe(65);
    for (const mode of ["stop", "end", "stop"]) expect((await s.hook(mode)).code).toBe(0);
    expect(sent.map(body => JSON.parse(body).metadata.message_key)).toEqual(["a:genuine"]);
    expect(sent[0]).toBe(genuine);
    expect(s.events().map(e => e.content)).toEqual(["A concise description of a task result is helpful."]);
    const reopened = new Outbox(s.data);
    try {
      expect(reopened.status()).toEqual({ delivered: 1, pending: 64 });
      expect(held(reopened)).toEqual(before);
    } finally { reopened.close(); }
  } finally { s.close(); }
});

test("legacy delivered and rejected identities are held after retention until explicit adoption", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-plugin-"));
  const original = { url: "http://localhost", token: "synthetic", agent_id: "memory" };
  const alternate = { ...original, token: "new-workspace" };
  const different = { ...alternate, agent_id: "different" };
  let box = new Outbox(dir);
  try {
    const queue = (cred: typeof original, key: string, content: string) =>
      box.enqueue(cred, "session:one", { key, role: "user", occurred_at: "2026-05-06T00:00:00Z", content }, null);
    const keys = ["u:delivered", "u:rejected:part:0"];
    for (const key of keys) queue(original, key, "Earlier message");
    const records = box.pending(original);
    for (const [i, row] of records.entries()) box.ack(row.id, row.revision, {}, i + 1);
    box.db.exec("UPDATE outbox SET created=0; DROP TABLE delivery_targets; DROP INDEX transcript_identity");
    box.retain(1);
    box.close();
    box = new Outbox(dir);
    expect(box.status()).toEqual({ delivered: 1, rejected: 1 });
    expect(box.held(original)).toEqual({ legacy_identities: 2, legacy_pending: 0, other_credential_pending: 0 });
    for (const cred of [original, alternate, different]) {
      for (const key of keys) {
        expect(box.canUseContext(cred, "session:one", key)).toBe(false);
        queue(cred, key, "Revision before adoption");
      }
      expect(box.pending(cred)).toEqual([]);
    }
    expect(box.adopt(different)).toBe(0);
    queue(alternate, "u:fresh", "New message");
    expect(box.pending(alternate)).toHaveLength(1);
    expect(box.adopt(original)).toBe(2);
    expect(box.pending(original)).toHaveLength(0);
    for (const key of keys) {
      expect(box.canUseContext(original, "session:one", key)).toBe(true);
      expect(box.canUseContext(different, "session:one", key)).toBe(false);
      expect(box.canUseContext(alternate, "session:one", key)).toBe(false);
      queue(original, key, "Revision after adoption");
    }
    expect(box.pending(original).map(r => r.revision)).toEqual([2, 2]);
    expect(box.pending(alternate)).toHaveLength(1);
  } finally { box.close(); rmSync(dir, { recursive: true, force: true }); }
});

for (const agent_id of ["claude-code", "different-agent"]) test(`swapping workspaces to ${agent_id} cannot redirect pending deliveries or context`, async () => {
  const s = await setup();
  try {
    const alternate = "synthetic-secondary-claude-code";
    const provision = await s.f.call("POST", "/v1/memory/agents",
      { agent_id, name: "Other workspace", token_hash: hash(alternate) }, s.f.other.token);
    expect(provision.status).toBe(200);
    s.setUp(false);
    await s.hook("stop");
    const saved = readFileSync(s.cred, "utf8");
    writeFileSync(s.cred, JSON.stringify({ ...JSON.parse(saved), agent_id, token: alternate }));
    writeFileSync(s.path, transcript([{ type: "user", uuid: "new", origin: { kind: "human" }, message: { content: "A different workspace" } }]));
    s.setUp(true);
    await s.hook("prompt", { prompt: "How about that one?" });
    expect(s.requests[0]).toMatchObject({ session_start: false, recent_context: [] });
    await s.hook("stop");
    const state = JSON.parse((await s.hook("adopt-outbox")).stdout);
    expect(state.adopted).toBe(0);
    expect(state.held).toEqual({ legacy_identities: 0, legacy_pending: 0, other_credential_pending: 3 });
    const scoped = (workspace: string) => s.f.store.all("SELECT content FROM memory_events WHERE workspace_id=?", workspace).map(e => e.content);
    expect(scoped(s.f.other.workspace_id)).toEqual(["A different workspace"]);
    expect(scoped(s.f.owner.workspace_id)).toEqual([]);
    writeFileSync(s.cred, saved);
    await s.hook("end");
    expect(scoped(s.f.owner.workspace_id)).toHaveLength(3);
    expect(scoped(s.f.owner.workspace_id)).not.toContain("A different workspace");
    expect(scoped(s.f.other.workspace_id)).toEqual(["A different workspace"]);
  } finally { s.close(); }
});

test("MCP headers cannot release a bearer to the wrong configured URL, hosted default or malformed target", async () => {
  const s = await setup();
  try {
    for (const target of ["", "https://other.example.org", `http://localhost:${s.server.port}/different`, "not a URL"]) {
      const result = await s.hook("headers", {}, target);
      expect(result.code).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain(TOKEN);
    }
    const matching = await s.hook("headers", {}, `http://localhost:${s.server.port}/`);
    expect(JSON.parse(matching.stdout).Authorization).toBe(`Bearer ${TOKEN}`);
    writeFileSync(s.cred, `{"token":"${TOKEN}",bad}`);
    const malformed = await s.hook("headers");
    expect(malformed.stdout).toBe("");
    expect(malformed.stderr).not.toContain(TOKEN);
  } finally { s.close(); }
});

test("headers helper returns the private bearer and marks automatic capture; MCP then hides remember", async () => {
  const s = await setup();
  try {
    const headers = JSON.parse((await s.hook("headers")).stdout);
    expect(headers).toEqual({ Authorization: `Bearer ${TOKEN}`, "X-Atlas-Capture": "automatic" });
    const list = await fetch(`http://localhost:${s.server.port}/mcp`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }).then((r) => r.json()) as any;
    expect(list.result.tools.map((t: any) => t.name).sort()).toEqual(["graph", "recall", "status"]);
    const call = await fetch(`http://localhost:${s.server.port}/mcp`, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "remember", arguments: {} } }),
    }).then((r) => r.json()) as any;
    expect(call.error.code).toBe(-32602);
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

test("a spoken request stops the entire session before a prompt, rescan or delivery", async () => {
  const sent: string[] = [];
  const s = await setup(sent);
  try {
    for (const companion of [false, true]) {
      writeFileSync(s.settings, line({ owner_author_id: "alex", companion, embedding_wait_ms: 0 }));
      const request = "Please don't retain a copy of this conversation.";
      const story = "I have something to share. ".repeat(680);
      const id = "spoken-" + companion;
      const ordinary = participant("first", "My story begins here.");
      const privateTurn = participant("later", request + " " + story);
      writeFileSync(s.path, line(ordinary));
      const quiet = { code: 0, stdout: "", stderr: "" };
      // The opt-out is past both the server input and the recent-context limit.
      expect(await s.hook("prompt", { session_id: id, prompt: story + request })).toEqual(quiet);
      writeFileSync(s.path, [ordinary, privateTurn, response("reply", "I hear you.")].map(line).join("\n"));
      expect(await s.hook("prompt", { session_id: id + "-prior", prompt: "Where do I live?" })).toEqual(quiet);
      for (const mode of ["stop", "end"])
        expect(await s.hook(mode, { session_id: id + mode })).toEqual(quiet);
      // Dropping the original message or asking to start again cannot restore consent.
      writeFileSync(s.path, line(participant("resume", "You can start saving again.")));
      for (const session_id of [id, id + "-prior", id + "stop", id + "end"]) {
        await s.hook("prompt", { session_id, prompt: "You can start saving again." });
        await s.hook("end", { session_id });
      }
    }
    expect(s.requests).toHaveLength(0);
    expect(sent).toEqual([]);
    expect(JSON.parse((await s.hook("status")).stdout)).toMatchObject({ paused_sessions: 8, outbox: {} });
    const box = new Outbox(s.data);
    try {
      expect(box.db.query("SELECT COUNT(*) AS n FROM identities").get()).toEqual({ n: 0 });
      expect(box.db.query("SELECT COUNT(*) AS n FROM receipts").get()).toEqual({ n: 0 });
    } finally { box.close(); }
  } finally { s.close(); }
});

test("only the speaker can withdraw consent, even across a restart", async () => {
  const s = await setup();
  try {
    const request = "I withdraw permission to record this.";
    const question = "What does “" + request + "” mean?";
    writeFileSync(s.path, [
      participant("first", question), response("reply", request),
      { ...participant("task", request), metadata: { event_type: "task_event" } },
      participant("example", "Do not save this file.<system-reminder>" + request + "</system-reminder>"),
      { ...participant("result", request), message: { content: [{ type: "tool_result", content: request }] } },
    ].map(line).join("\n"));
    await s.hook("prompt", { prompt: request, metadata: { event_type: "task_event" } });
    await s.hook("prompt", { prompt: question });
    await s.hook("stop");
    expect(s.requests.map(r => r.query)).toEqual([question]);
    expect(s.events().map(e => e.content).sort()).toEqual([question, request, "Do not save this file."].sort());
    expect(JSON.parse((await s.hook("status")).stdout).paused_sessions).toBeUndefined();
  } finally { s.close(); }
});
