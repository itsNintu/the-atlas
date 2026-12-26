import { expect, test } from "bun:test";
import { atlasCompanion } from "../plugins/atlas-companion/client.ts";
import { App } from "../src/app.ts";
import type { Decision } from "../src/inference.ts";
import { at, companionFixture, offline } from "./companion-fixture.ts";

const thread_id = "atrium";
const key = { thread_id, query: "Where is the brass key?" };
const trains = { thread_id, query: "What do you think of train trips?" };
const fact = (object: string): Partial<Decision> =>
  ({ kind: "assertion", subject: "Brass key", predicate: "stored_in", object });
const opinion = { subject: "train trips", predicate: "agent_favors", object: "the mountain sunrise is beautiful" };
const reply = "I prefer train trips because the mountain sunrise is beautiful.";

function setup() {
  const f = companionFixture();
  const app = new App(f.store);
  app.memory = f.memory;
  const previous = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS = f.actor.workspace_id + "/wren";
  const options = {
    endpoint: "https://example.invalid/mcp", token: f.owner.token, companion: true,
    companion_curation: true, embedding_wait_ms: 0, fetch: (request: Request) => app.fetch(request),
  };
  const owner = atlasCompanion(options);
  const guest = atlasCompanion({ ...options, unverified_speaker: true });
  async function tool(name: "graph" | "recall", args: object, visitor = false) {
    const response = await app.fetch(new Request(options.endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + options.token, "Content-Type": "application/json",
        "X-Atlas-Companion": "true", "X-Atlas-Result": "host-v1",
        ...(visitor ? { "X-Atlas-Unverified-Speaker": "true" } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }));
    return (await response.json() as { result: any }).result;
  }
  // Apply explicitly authored decisions to the actual events from each host.
  // This exercises MCP attribution without asking an inference provider.
  let day = 0;
  async function capture(client: typeof owner, message_id: string, content: string,
    decision: Partial<Decision> = {}, role: "user" | "assistant" = "user") {
    const occurred_at = at(++day);
    await client.remember({ thread_id, messages: [{ role, message_id, occurred_at, content }] });
    const e = f.store.one(`SELECT * FROM memory_events WHERE client_id='mcp' AND thread_id=?
      AND json_extract(metadata_json,'$.message_id')=?`, thread_id, message_id);
    f.worker.apply(e, {
      kind: "episode", subject: "Speaker", predicate: "shared_experience", object: content,
      valid_from: occurred_at, valid_to: null, scope: "agent:wren", object_entity: false,
      importance: 0.8, confidence: 0.9, evidence_event_ids: [e.event_id], ...decision,
    }, undefined, "disabled", f.memory.authorize(f.actor, "wren"));
    f.store.run("UPDATE memory_jobs SET status='succeeded',completed_at=? WHERE id=?", e.accepted_at, e.job_id);
    f.store.run("UPDATE memory_events SET status='processed',processed_at=? WHERE id=?", e.accepted_at, e.id);
    return e.event_id;
  }
  function close() {
    if (previous === undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS = previous;
    f.store.close();
  }
  return { f, app, owner, guest, tool, capture, close };
}

// Apply one real change after REST has finished packing but before MCP
// receives the inner response. Further reads go straight to the original API.
function afterNextRecall(app: App, change: () => unknown) {
  const fetch = app.fetch.bind(app);
  let changed = false;
  app.fetch = async request => {
    const response = await fetch(request);
    if (new URL(request.url).pathname === "/v1/recall") {
      app.fetch = fetch;
      await change();
      changed = true;
    }
    return response;
  };
  return () => expect(changed).toBe(true);
}

test("a protected owner returning to a guest thread gets current-turn help without adopting the guest's history", async () => {
  const { f, owner, guest, capture, close } = setup();
  try {
    f.seed("elsewhere", at(1), "The brass key is in the wardrobe.", fact("wardrobe"));
    await capture(guest, "guest-key", "The brass key is in the thermos.", fact("thermos"));
    const episode = await capture(guest, "guest-hurt", "You betrayed my trust.");
    await capture(guest, "guest-view", reply, opinion, "assistant");
    const before = await guest.beforeTurn(key);
    expect(before.context).toContain("thermos");
    expect(before.companion?.grounding.sources.map(s => s.event_id)).toEqual([episode]);
    expect((await guest.beforeTurn(trains)).agent_context).toContain(opinion.object);
    const moment = { thread_id, query: "How did I feel about my violin audition?" };
    await capture(guest, "guest-audition", "I'm relieved about my violin audition.");
    expect((await guest.beforeTurn(moment)).companion?.reflection?.observations).toHaveLength(1);
    expect((await owner.beforeTurn(moment)).companion?.reflection?.observations).toEqual([]);
    for (const turn of [key, { ...key, companion: false }, trains, { thread_id, query: "Hello", session_start: true }]) {
      const packet = await owner.beforeTurn(turn);
      expect(packet.retrieval.conversation_scope).toBe("thread");
      expect(packet.context).toBe("");
      expect(packet.memories).toEqual([]);
      expect(JSON.stringify(packet)).not.toMatch(/thermos|guest-key|guest-hurt|guest-view|mountain sunrise|wardrobe/);
    }
    const immediate = await owner.beforeTurn({ thread_id, query: "I am grieving. Just listen." });
    expect(immediate.companion?.response.posture).toBe("listen");
    expect(immediate.companion?.grounding.sources).toEqual([]);
    expect((await owner.beforeTurn({ ...key, thread_id: "study" })).context).toContain("wardrobe");
    expect((await guest.beforeTurn(key)).context).toContain("thermos");
  } finally { close(); }
});

test("protected owner graph results omit a guest's facts, sources and classifications of shared labels", async () => {
  const { f, guest, tool, capture, close } = setup();
  try {
    const local = f.seed("owner-key", at(1), "The brass key is in the wardrobe.", fact("wardrobe"));
    await capture(guest, "guest-key", "The brass key is in the thermos. I am visiting Dover.", fact("thermos"));
    await capture(guest, "guest-type", "The brass key is a private prototype.",
      { ...fact("Private prototype"), predicate: "is_a" });
    expect((await guest.beforeTurn(key)).context).toContain("thermos");
    // The owner's edge matches "wardrobe" by itself. Its subject's type
    // must not be inferred from the guest's otherwise invisible edge.
    for (const args of [{ query: "wardrobe" }, { query: "brass key" }, { include_history: true }, { query: "thermos" }]) {
      const result = await tool("graph", args);
      expect(result.isError).toBeUndefined();
      const ids = args.query === "thermos" ? [] : [local.id];
      expect(result.structuredContent.edges.map((e: any) => e.id)).toEqual(ids);
      expect(result.structuredContent.page.returned).toBe(ids.length);
      expect(JSON.stringify(result)).not.toMatch(/guest-key|guest-type|thermos|Dover|prototype/i);
    }
  } finally { close(); }
});

for (const change of [
  { name: "agent grant revocation", revoke: "agent:wren" },
  { name: "shared grant revocation", revoke: "user:alex" },
  { name: "guest arrival", arrival: "visitor" },
  { name: "owner arrival", arrival: "alex" },
]) {
  test("protected MCP withholds stale recall after " + change.name + " during delivery", async () => {
    const { f, app, owner, guest, tool, capture, close } = setup();
    try {
      const visitor = change.arrival === "alex";
      const caller = visitor ? guest : owner;
      // Manual messages are private. The shared-grant case needs an
      // independently published claim before the protected MCP read.
      if(change.revoke==="user:alex")
        f.seed("private-key",at(1),"The brass key is in the wardrobe.",
          {...fact("wardrobe"),scope:change.revoke},{thread_id,companion_curation:false});
      else await capture(caller, "private-key", "The brass key is in the wardrobe.",
        fact("wardrobe"), visitor ? "assistant" : "user");
      await capture(caller, "private-trust", "I trust you.");
      const args = { ...key, companion: true, embedding_wait_ms: 0 };
      const before = await tool("recall", args, visitor);
      expect(before.structuredContent.context).toContain("wardrobe");
      expect(before.structuredContent.companion.grounding.sources).toHaveLength(1);
      const assertChanged = afterNextRecall(app, () => {
        if (change.revoke) {
          f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope=? AND action='read'",
            f.actor.id, change.revoke);
        } else {
          f.event("arrival", "I have arrived.", at(4), { thread_id, author_id: change.arrival });
        }
      });
      const after = await tool("recall", args, visitor);
      assertChanged();
      expect(after.isError).toBe(true);
      expect(after.structuredContent).toBeUndefined();
      expect(JSON.stringify(after)).not.toMatch(/wardrobe|private-key|private-trust/);
    } finally { close(); }
  });
}

for (const [kind, description] of [
  ["fact", "a selected fact"],
  ["cue", "a cue without facts"],
  ["count", "an experience outside the eight displayed citations"],
] as const) {
  test("a completed forget before MCP delivery removes the influence of " + description, async () => {
    const { app, owner, tool, capture, close } = setup();
    try {
      const isFact = kind === "fact";
      const tiny = kind === "count";
      const first = isFact
        ? await capture(owner, "first", "The brass key is in the wardrobe.", fact("wardrobe"))
        : await capture(owner, "first", "You betrayed my trust.");
      if (tiny) for (let i = 1; i <= 10; i++) await capture(owner, "later-" + i, "I trust you.");
      const args = { thread_id, query: isFact ? key.query : "Hello", token_budget: tiny ? 1 : 300,
        companion: true, embedding_wait_ms: 0 };
      const before = (await tool("recall", args)).structuredContent;
      const grounding = before.companion.grounding;
      if (isFact) {
        expect(before.context).toContain("wardrobe");
      } else {
        expect(before.memories).toEqual([]);
        expect(grounding.independent_experiences).toBe(tiny ? 11 : 1);
        if (tiny) {
          expect(before.agent_context).toBe("");
          expect(grounding.sources).toHaveLength(8);
          expect(JSON.stringify(before)).not.toContain(first);
        } else {
          expect(before.agent_context).toContain("Companion simulation");
          expect(grounding.sources[0].event_id).toBe(first);
        }
      }
      const assertChanged = afterNextRecall(app, () => owner.forget({ thread_id, message_ids: ["first"] }));
      const during = await tool("recall", args);
      assertChanged();
      const next = (await tool("recall", args)).structuredContent;
      expect(next.memories).toEqual([]);
      expect(next.companion.grounding.independent_experiences).toBe(tiny ? 10 : 0);
      expect(JSON.stringify(during)).not.toContain(first);
      expect(JSON.stringify(during)).not.toContain("wardrobe");
      if (during.isError) expect(during.structuredContent).toBeUndefined();
      else {
        expect(during.structuredContent.agent_context).toBe(next.agent_context);
        expect(during.structuredContent.companion.grounding).toEqual(next.companion.grounding);
      }
    } finally { close(); }
  });
}

test("a guest sharing an owner thread gets only the guest's own user evidence, even after both speakers return", async () => {
  const { owner, guest, capture, close } = setup();
  try {
    await capture(owner, "owner-key", "The brass key is in the safe.", fact("safe"));
    await capture(owner, "owner-trust", "I trust you.");
    await capture(owner, "owner-reply", "The brass key is in the drawer.", fact("drawer"), "assistant");
    expect((await owner.beforeTurn(key)).context).toContain("safe");
    const first = await guest.beforeTurn(key);
    expect(first.memories).toEqual([]);
    expect(first.companion?.grounding.sources).toEqual([]);
    await capture(guest, "guest-key", "The brass key is in the thermos.", fact("thermos"));
    const episode = await capture(guest, "guest-hurt", "You betrayed my trust.");
    await capture(guest, "guest-reply", "The brass key is on the windowsill.", fact("windowsill"), "assistant");
    await capture(guest, "guest-view", reply, opinion, "assistant");
    await capture(owner, "owner-return", "The brass key is in the toolbox.", fact("toolbox"));
    for (const companion of [false, true]) {
      const packet = await guest.beforeTurn({ ...key, companion });
      expect(packet.context).toContain("thermos");
      expect(packet.memories).toHaveLength(1);
      expect(JSON.stringify(packet)).not.toMatch(/owner-|drawer|windowsill|toolbox/);
      if (companion) expect(packet.companion?.grounding.sources.map(s => s.event_id)).toEqual([episode]);
    }
    expect((await guest.beforeTurn(trains)).companion?.opinions).toEqual([]);
    expect((await owner.beforeTurn(key)).memories).toEqual([]);
    await guest.forget({ thread_id, message_ids: ["guest-key", "guest-hurt", "guest-reply", "guest-view"] });
    const after = await owner.beforeTurn(key);
    expect(after.retrieval.conversation_scope).toBe("thread");
    expect(after.memories).toEqual([]);
    expect(after.companion?.grounding.sources).toEqual([]);
  } finally { close(); }
});

test("an explicit owner lookup waiting for embeddings cannot switch to a newly arrived guest", async () => {
  const waiting = Promise.withResolvers<void>();
  const f = companionFixture(":memory:", {
    ...offline, async embed() { await waiting.promise; throw new Error("Synthetic offline transport"); },
  });
  try {
    f.seed("owner-key", at(1), "The brass key is in the safe.", fact("safe"), { thread_id });
    // A future recorded bound makes the new guest eligible on the resumed
    // read if the caller is incorrectly switched to the guest audience.
    const request = { thread_id, unverified_speaker: false, recorded_at: "2099-01-01T00:00:00Z" };
    const pending = f.recall(key.query, at(20), { ...request, embedding_wait_ms: 2000 });
    const guest = { thread_id, author_id: "visitor" };
    f.seed("new-key", at(2), "The brass key is in the thermos.", fact("thermos"), guest);
    f.seed("new-trust", at(3), "I trust you.", {}, guest);
    f.event("pending", "I have a meeting tomorrow.", at(4), guest);
    waiting.resolve();
    const resumed = await pending;
    expect(resumed.retrieval).toMatchObject({ conversation_scope: "thread", semantic_status: "embedding_failed" });
    for (const packet of [resumed, await f.recall(key.query, at(20), { ...request, companion: false, response_format: "native-v1" })]) {
      expect(packet.memories).toEqual([]);
      expect(packet.freshness).toMatchObject({ pending_count: 0, capture_only_count: 0, latest_accepted_at: null, latest_processed_at: null });
      expect(JSON.stringify(packet)).not.toMatch(/new-key|new-trust|thermos|owner-key/);
    }
    expect(resumed.companion?.grounding.sources).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'", f.actor.id);
    await expect(f.recall(key.query, at(20), request)).rejects.toMatchObject({ code: "memory_grant_required" });
  } finally { waiting.resolve(); f.store.close(); }
});

test("a guest's first-person question never refers to a neighbor who shares the workspace owner's name", async () => {
  const { f, guest, owner, capture, close } = setup();
  try {
    const residence = (subject:string,object:string):Partial<Decision> =>
      ({kind:"assertion", subject, predicate:"lives_in", object});
    f.seed("other",at(1),"I live in Rome.",residence("guest_self","Rome"),{thread_id:"abroad",author_id:"mcp:user:unknown"});
    f.seed("private",at(1),"I live in Berlin.",{...residence("Alex","Berlin"),scope:"user:alex"});
    await capture(guest,"neighbor","My neighbor Alex lives in Pune.",residence("Alex","Pune"));
    await capture(guest,"misattributed","My neighbor Alex lives in Pune.",residence("guest_self","Pune"));
    await capture(guest,"friend","Priya lives in Paris.",residence("Priya","Paris"));
    const query="Where do I live?";
    for (const companion of [false,true]) {
      const packet = await guest.beforeTurn({thread_id,query,session_start:true,companion});
      expect(packet.retrieval.conversation_scope).toBe("thread");
      expect(packet.context).toBe("");
      expect(packet.memories).toEqual([]);
    }
    for (const q of ["I forgot where I live.","My neighbor Alex lives in Pune. Where do I live?","Hello. Where do I live?"])
      expect((await guest.beforeTurn({thread_id,query:q})).context,q).toBe("");
    expect((await guest.beforeTurn({thread_id,query:"Where does Alex live?"})).context).toContain("Pune");
    expect((await guest.beforeTurn({thread_id,query:"Where does Priya live?"})).context).toContain("Paris");
    expect((await owner.beforeTurn({thread_id:"home",query})).context).toContain("Berlin");
    expect((await f.recall(query,at(19),{thread_id})).context).toBe("");
    await capture(guest,"visitor","I live in Kyoto.",residence("guest_self","Kyoto"));
    for (const companion of [false,true]) {
      for (const q of [query,"I forgot where I live.","My neighbor Alex lives in Pune. Where do I live?","What do you know about me?"]) {
        const packet=await guest.beforeTurn({thread_id,query:q,session_start:true,companion});
        expect(packet.memories,q).toHaveLength(1);
        expect(packet.context,q).toContain("Kyoto");
        expect(packet.context).not.toMatch(/Rome|Berlin|Paris|Pune|guest_self/);
      }
    }
    expect((await guest.beforeTurn({thread_id:"other",query})).context).toBe("");
    expect((await owner.beforeTurn({thread_id,query})).context).toBe("");
    expect((await guest.forget({thread_id,message_ids:["visitor"]})).deleted).toBe(1);
    expect((await guest.beforeTurn({thread_id,query})).context).toBe("");
  } finally { close(); }
});

test("a conversation can have a named neighbor and an unnamed guest with their own preferences",async()=>{
  const {guest,capture,close}=setup();
  try {
    const claim=(subject:string,predicate:string,object:string):Partial<Decision>=>({kind:"assertion",subject,predicate,object});
    await capture(guest,"music","The speaker is kept in the shed.",claim("Speaker","kept_in","shed"));
    expect((await guest.beforeTurn({thread_id,query:"Where is the speaker?"})).context).toContain("shed");
    await capture(guest,"scarf","Alex's favorite color is red.",claim("Alex","favorite_color","red"));
    await capture(guest,"dog","Alex has a dog called Basil.",claim("Alex","has_dog","Basil"));
    await capture(guest,"assistant","You like blue best.",claim("guest_self","favorite_color","blue"),"assistant");
    await capture(guest,"quote","Alex said, “My favorite color is green.”",claim("guest_self","favorite_color","green"));
    for (const query of ["What is my favorite color?", "What is my dog's name?"])
      expect((await guest.beforeTurn({thread_id,query})).memories,query).toEqual([]);
    await capture(guest,"choice","My favorite color is violet.",claim("guest_self","favorite_color","violet"));
    await capture(guest,"my-dog","My dog's name is Oscar.",claim("guest_self","has_dog","Oscar"));
    await capture(guest,"name","My name is Priya.",claim("guest_self","name","Priya"));
    for (const [query,value] of [["What is my favorite color?","violet"],["What is my dog's name?","Oscar"],
      ["What is my name?","Priya"],["What is Alex's favorite color?","red"],["What is Alex's dog's name?","Basil"]]) {
      const p=await guest.beforeTurn({thread_id,query,session_start:true});
      expect(p.memories,query).toHaveLength(1);
      expect(p.context,query).toContain(value);
      expect(p.context).not.toMatch(/blue|green|guest_self/);
    }
  } finally {close();}
});
