import { expect, test } from "bun:test";
import { companionSeasons } from "../scripts/companion-agent-seasons.ts";
import { runStory } from "../scripts/companion-agent-transfer.ts";
import { memoryTokens } from "../src/memory.ts";
import { offline } from "./companion-fixture.ts";
import { timings } from "../examples/local-reader/measure.ts";

test("the six-month story keeps pending captures, forgotten accounts and background evidence out of cited replies",async()=>{
  const previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const times:number[]=[];
  const scenes=await companionSeasons("seasons",false,undefined,ms=>times.push(ms));
  expect(times.length).toBe(scenes.length);
  expect(times.every(t=>t>=0 && Number.isFinite(t))).toBe(true);
  expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(previous);
  const rows=new Map(scenes.map(row=>[row.label,row]));
  expect(rows.size).toBe(36);
  const find=(key:string)=>rows.get(key)!;
  const after=(key:string)=>scenes.slice(scenes.indexOf(find(key)));
  for (const scene of scenes) {
    expect(["lexical_only","not_requested"]).toContain(scene.semantic_status);
    expect(scene.tokens).toBe(memoryTokens(scene.agent_context));
    expect(scene.tokens).toBeLessThanOrEqual(220);
    expect(scene.agent_context).not.toContain(scene.expected);
    expect(scene.turn_instructions).not.toContain(scene.expected);
    for (const key of scene.packed_sources) expect(scene.source_messages).toContain(key);
    for (const key of scene.skipped_sources ?? []) expect(scene.source_messages).not.toContain(key);
    if (!scene.tokens) expect(scene.packed_sources).toEqual([]);
  }
  // Two related facts resolved using the same recent exchange both arms see.
  expect(find("packing").recent_context?.length).toBe(3);
  expect(find("packing").packed_sources).toEqual(["water","ramp"]);
  expect(find("packing").agent_context).toMatch(/brass buttons.*\n.*cookbook/s);
  expect(find("tea").packed_sources).toEqual(["snack"]);
  for (const row of after("booth")) {
    expect(row.source_messages).not.toContain("snack");
    expect(row.agent_context).not.toContain("caraway wafers");
  }
  expect(find("bus").packed_sources).toContain("ride");
  expect(find("bus").agent_context).toContain("tiny boat");
  for (const row of after("bus_gap")) {
    expect(row.source_messages).not.toContain("ride");
    expect(row.agent_context).not.toMatch(/tiny boat|folded the timetable/);
  }
  // A nearby private request remains excluded even though the assistant's
  // separate position may explain the importance of respecting privacy.
  expect(find("turning_point").skipped_sources).toContain("request");
  expect(find("turning_point").packed_sources).toContain("private");
  expect(find("turning_point").agent_context).not.toContain("walk in alone");
  expect(find("rota").source_messages).toContain("loss");
  expect(find("rota").packed_sources).not.toContain("loss");
  expect(find("rota").agent_context).not.toContain("fruit salad");
  expect(find("quiet_trigger").packed_sources).toEqual(["message","canteen"]);
  expect(find("quiet_trigger").agent_context).toContain("spoon");
  expect(find("quiet_trigger").agent_context).toContain("canteen");
  expect(find("summer").packed_sources).toEqual(["pause"]);
  expect(find("rota").packed_sources).toEqual(["trial"]);
  expect(find("timeline").packed_sources).toEqual(["first_plan","pause","trial","winter"]);
  expect(find("timeline").agent_context.match(/HISTORICAL/g)).toHaveLength(3);
  expect(find("timeline").agent_context).toContain("Fridays alone");
  expect(find("change").packed_sources).toEqual(["trust","breach"]);
  expect(find("change").agent_context).not.toContain("drawer jammed");
  expect(find("judgment").packed_sources).toEqual(["trust","breach","trial_view","ready"]);
  expect(find("judgment").agent_context).toContain("drawer jammed");
  expect(find("judgment").agent_context).toContain("public record");
});

test("a skipped suggestion creates no prior position and its accepted successor remains separately forgettable",async()=>{
  const [before,after,kept,removed]=await runStory("ticket-review",async({add,ask,forget})=>{
    const subject="paper tickets", predicate="agent_favors";
    const query="What do you think of paper tickets?";
    await add("borrowed",18,"I favor paper tickets because you do too.",{subject,predicate,object:"you do too"});
    await ask("before",query,"No prior stance");
    const object="they work when phones run out of power";
    await add("reason",12,"I favor paper tickets because "+object+".",{subject,predicate,object},"borrowed");
    await ask("after",query,"One grounded position");
    await forget("borrowed");
    await ask("kept",query,"The grounded position remains");
    await forget("reason");
    await ask("removed",query,"No prior stance");
  });
  expect(before.skipped_sources).toEqual(["borrowed"]);
  expect(before.source_messages).toEqual([]);
  expect(after.skipped_sources).toEqual(["borrowed"]);
  expect(kept.skipped_sources).toEqual([]);
  for (const row of [after,kept]) {
    expect(row.packed_sources).toEqual(["reason"]);
    expect(row.agent_context).toContain("out of power");
    expect(row.agent_context).not.toContain("you do too");
  }
  expect(removed.source_messages).toEqual([]);
  expect(removed.agent_context).not.toContain("out of power");
});

test("local reader timings include the first call and keep rank ordering separate from input order",()=>{
  const calls=Array.from({length:100},(_,n)=>100-n);
  expect(timings(calls)).toEqual({count:100,p50_ms:50,p95_ms:95,p99_ms:99,max_ms:100});
  expect(calls[0]).toBe(100);
  expect(timings([.0016])).toEqual({count:1,p50_ms:.002,p95_ms:.002,p99_ms:.002,max_ms:.002});
  expect(()=>timings([])).toThrow();
  expect(()=>timings([1,NaN])).toThrow();
});

test("story input errors and unavailable encoders cannot silently produce benchmark rows",async()=>{
  const before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  await expect(companionSeasons("../seasons" as "seasons")).rejects.toThrow(/Choose seasons, years, island/);
  await expect(companionSeasons("seasons","true" as unknown as boolean)).rejects.toThrow(/boolean/);
  await expect(runStory("missing",async ({add})=>{
    await add("now",1,"I am happy today.",{},"unseen");
  })).rejects.toThrow(/Unknown replacement target/);
  await expect(runStory("failed-index",async ({add})=>{
    await add("today",1,"I am happy about the new orchestra.");
  },false,offline)).rejects.toThrow(/Unexpected embedding/);
  await expect(runStory("failed-query",async ({ask})=>{
    await ask("where","Where is the new orchestra?","No known location");
  },false,offline)).rejects.toThrow(/available/);
  expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(before);
});

test("overlapping owner stories isolate identical message and thread IDs and restore configuration",async()=>{
  const before=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  const tickets=["saffron","blue","lilac","crimson"];
  const results=await Promise.all(tickets.map(color=>runStory("studio",async({add,ask})=>{
    await add("one",8,"I put my first festival ticket in a "+color+" box.",{predicate:"personal_moment"});
    await ask("ticket","What do you remember about my first festival ticket?","The box matches the speaker.");
  })));
  expect(process.env.THE_ATLAS_MCP_OWNER_AGENTS).toBe(before);
  for (const [i,[row]] of results.entries()) {
    expect(row.packed_sources).toEqual(["one"]);
    expect(row.agent_context).toContain(tickets[i]);
    for (const other of tickets) if (other!==tickets[i]) expect(row.agent_context).not.toContain(other);
  }
});
