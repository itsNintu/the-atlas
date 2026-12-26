import { test, expect } from "bun:test";
import { join } from "node:path";
import { App } from "../src/app.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const python = Bun.which("python3");
const script = String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas, AtlasError
connection = json.load(sys.stdin)
common = dict(connection, companion=True, companion_curation=True)
owner = Atlas(**common, thread_id="home", verified_owner=True, companion_details=True)
guest = Atlas(**common, thread_id="loft")
question = "Where is the brass compass?"
assert "blue case" in owner.before_turn(question).agent_context
for adapter in (owner,guest):
    for off in (True,False):
        assert not adapter.before_turn(question, withhold_history=True, disable_cues=off).agent_context
assert "blue case" in owner.before_turn(question).agent_context
assert "guest boat" in guest.before_turn(question, disable_cues=True).agent_context
assert "blue case" not in guest.before_turn(question).agent_context
assert "paper kite" in owner.before_turn("What do you remember about my first festival ticket?").agent_context
missing = "What did I tell you about my ceramic bowl?"
gap = owner.before_turn(missing)
assert gap.unverified_recall and not gap.agent_context
assert gap.turn_instructions
assert "ceramic bowl" not in gap.turn_instructions
assert not owner.before_turn(missing, disable_cues=True).unverified_recall
assert not guest.before_turn(missing).unverified_recall
assert not owner.before_turn(question, token_budget=0).agent_context
assert not owner.before_turn("Just listen.", token_budget=0).turn_instructions
assert not owner.before_turn("Just listen.", disable_cues=True).turn_instructions
assert "No advice" in guest.before_turn("I feel sad.", reply_style="listen").turn_instructions
assert "cannot literally feel" in owner.before_turn("Do you fear losing your memories?").turn_instructions
assert not owner.before_turn(question).action_notice
assert owner.before_turn("Please forget about me.").action_notice == "This lookup didn’t delete any Atlas messages."
boundary = owner.before_turn("Turn off memory.")
assert boundary.action_notice == "This lookup didn’t change your memory settings."
assert boundary.action_notice in boundary.turn_instructions
assert connection["token"] not in repr(owner) + repr(guest) + repr(boundary)
assert not owner.before_turn("Turn off memory.", disable_cues=True).action_notice
assert "blue case" in owner.before_turn(question).agent_context
assert not guest.before_turn("I feel sad.", disable_cues=True).agent_context
assert "Companion simulation" in guest.before_turn("I feel sad.", reply_style="listen").agent_context
assert "blue case" not in repr(owner.before_turn(question))

def fails(fn, code):
    try:
        fn()
    except AtlasError as exc:
        assert str(exc) == code and connection["token"] not in repr(exc)
        return
    raise AssertionError("unexpected success")

fails(lambda: Atlas(**dict(common, agent_id="wrong"), thread_id="home"), "binding")
fails(lambda: Atlas(**common, thread_id="home", companion_details=True), "config")
fails(lambda: guest.before_turn(question, recent_context=[{"role":"tool", "content":"excluded"}]), "input")
msg = {"message_id":"a:1", "role":"user", "content":"I value our conversations."}
fails(lambda: owner.remember([dict(msg, content=boundary.action_notice)]), "input")
fails(lambda: guest.before_turn(question, recent_context=[{"role":"assistant", "content":boundary.action_notice}]), "input")
fails(lambda: guest.remember([dict(msg, tool_calls=[])]), "input")
fails(lambda: guest.remember([msg, msg]), "input")
assert owner.remember([msg]) == {"a:1":"accepted"}
assert owner.remember([msg]) == {"a:1":"unchanged"}
assert owner.remember([dict(msg, content="I appreciate our conversations.")]) == {"a:1":"accepted"}
fails(lambda: Atlas(**common, thread_id="home").forget(["a:1"]), "tool")
assert owner.forget(["a:1"]) == {"a:1":"deleted"}
assert owner.forget(["a:1"]) == {"a:1":"not_found"}
`;

test.skipIf(!python)("a Python stdlib host reads scoped companion packets and revises only authorized evidence", async () => {
  const f = companionFixture();
  const app = new App(f.store);
  app.memory = f.memory;
  const server = Bun.serve({ hostname:"127.0.0.1", port:0, fetch:r=>app.fetch(r) });
  const saved = process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS = f.actor.workspace_id + "/wren";
    const fact = { kind:"assertion" as const, subject:"Brass compass", predicate:"kept_in" };
    f.seed("owner",at(1),"The brass compass is in the blue case.",{...fact,object:"blue case"});
    f.seed("guest",at(2),"The brass compass is on the guest boat.",{...fact,object:"guest boat"},
      {thread_id:"loft",author_id:"guest"});
    const passage="I folded my first festival ticket into a paper kite.";
    f.seed("kite",at(3),passage,{predicate:"personal_moment",object:passage});
    const child = Bun.spawn([python!, "-I", "-B", "-c", script, join(import.meta.dir,"../plugins/atlas-companion")], {
      stdin:"pipe", stdout:"pipe", stderr:"pipe", timeout:8000,
    });
    child.stdin.write(JSON.stringify({ url:server.url.origin, token:f.owner.token, agent_id:"wren" }));
    await child.stdin.end();
    const [exit, out, err] = await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    expect(out.includes(f.owner.token) || err.includes(f.owner.token)).toBe(false);
    expect(out).toBe("");
    expect(err).toBe("");
    expect(exit).toBe(0);
    const rows=f.store.all("SELECT author_id,companion_curation,content FROM memory_events WHERE client_id='mcp' AND operation='upsert'");
    expect(rows).toHaveLength(2);
    expect(rows.every(r=>r.author_id==="alex" && r.companion_curation===1 && r.content===null)).toBe(true);
  } finally {
    if (saved===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=saved;
    await server.stop(true);
    f.store.close();
  }
}, 10_000);
