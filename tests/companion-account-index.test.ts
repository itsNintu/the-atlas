import { expect, test } from "bun:test";
import { smallAudience } from "../src/companion-audience.ts";
import { personalAccounts, type CompanionRead } from "../src/companion-evidence.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const moment = {predicate:"personal_moment"};
const story = "I lost my scarf in the walnut orchard. It landed on a chipped wheelbarrow.";
const access = (workspace:string):CompanionRead => ({
  workspace, agent:"wren", thread:"home", details:true, validAt:at(72), recordedAt:at(1000),
  query:"Where did my scarf land in the walnut orchard?",
});

test("a small audience uses one range search and returns the same eligible accounts as the full index",()=>{
  const f=companionFixture();
  try {
    const read=access(f.actor.workspace_id);
    const original=f.seed("original",at(1),story,moment);
    f.store.transaction(()=>{
      for(let i=0;i<40;i++) {
        f.seed("visit-"+i,at(2),"I wore my scarf at the orchard on visit "+i+".",moment,
          {thread_id:i%2 ? "away" : "home"});
        f.seed("visitor-"+i,at(3),"I found a scarf in walnut orchard row "+i+".",moment,
          {thread_id:"guest",author_id:"visitor"});
      }
      f.seed("no-consent",at(3),"I washed my scarf near the walnut orchard.",moment,{companion_curation:false});
      f.seed("future",at(80),"I tied my scarf in the walnut orchard.",moment);
    });
    const ids=smallAudience(f.store,read.workspace,read.agent);
    expect(ids).toBeDefined();
    const all=f.store.all.bind(f.store);
    const plans:string[]=[];
    f.store.all=(sql,...args)=>{
      if (sql.includes("bm25(memory_search)"))
        plans.push(...all("EXPLAIN QUERY PLAN "+sql,...args).map(row=>row.detail));
      return all(sql,...args);
    };
    const accounts=(extra:Partial<CompanionRead>,terms=["scarf","orchard","walnut"],exact=false)=>
      personalAccounts(f.memory,f.actor,{...read,...extra},terms,exact ? "statement" : "lexical");
    const ranked=accounts({audienceIds:ids});
    expect(plans.filter(p=>p.includes("memory_search VIRTUAL TABLE"))).toEqual([
      expect.stringMatching(/INDEX \d+:M\d+[<>]{2}$/),
    ]);
    expect(plans.some(p=>p.includes("USING COVERING INDEX memory_support_event"))).toBe(true);
    // A retelling can be supported by one earlier event in a large scope.
    // Find that event's supports first, then each original memory by ID.
    expect(plans.some(p=>p.includes("SEARCH os USING COVERING INDEX memory_support_event"))).toBe(true);
    expect(plans.some(p=>p.startsWith("SEARCH om ") && p.includes("(id=?)"))).toBe(true);
    expect(plans.some(p=>/^SCAN (?:m|s|e)\b/.test(p))).toBe(false);
    expect(ranked).toHaveLength(24);
    expect(ranked[0].source.memory_id).toBe(original.id);
    expect(ranked).toEqual(accounts({}));
    const thread={threadOnly:true,audienceIds:smallAudience(f.store,read.workspace,read.agent,read.thread)};
    expect(accounts(thread)).toHaveLength(21);
    expect(accounts(thread)).toEqual(accounts({threadOnly:true}));
    const phrase=["walnut","orchard"];
    expect(accounts({audienceIds:ids},phrase,true)).toEqual([ranked[0]]);
    expect(accounts({audienceIds:ids,validAt:at(1)},phrase,true)).toEqual([]);
    const recorded=f.store.one("SELECT recorded_from FROM memories WHERE id=?",original.id).recorded_from;
    const recordedAt=new Date(Date.parse(recorded)-1).toISOString();
    expect(accounts({audienceIds:ids,recordedAt},phrase,true)).toEqual([]);
    f.remove("original");
    expect(accounts({audienceIds:ids},phrase,true)).toEqual([]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    expect(()=>accounts({audienceIds:ids})).toThrow("Agent graph grant required");
  } finally { f.store.close(); }
});

test("a matching memory never brings along another support outside the given audience",()=>{
  const f=companionFixture();
  try {
    const read=access(f.actor.workspace_id);
    const first=f.seed("first",at(1),story,moment);
    const second=f.seed("second",at(2),story,{...moment,valid_from:at(1)});
    expect(first.id).toBe(second.id);
    const ids=(sources:string[])=>personalAccounts(f.memory,f.actor,
      {...read,audienceIds:JSON.stringify(sources)},["scarf"]).map(r=>r.source.event_id);
    expect(ids([second.e.id,first.e.id])).toEqual(["first"]);
    expect(ids([second.e.id])).toEqual(["second"]);
    expect(ids(["missing"])).toEqual([]);
  } finally { f.store.close(); }
});

test("a crowded report can reject early only with a full extra eligible support",()=>{
  const f=companionFixture();
  try {
    const read=access(f.actor.workspace_id);
    const allowed:string[]=[];
    f.store.transaction(()=>{
      for (let i=0;i<540;i++) {
        // The first 24 qualify immediately. One more becomes valid late
        // in the posting list, then another inside the short probe.
        const when=at(i===24 ? 6 : i===530 ? 4 : 1);
        const options=i<=24 || i===530 ? {} : i%2 ? {companion_curation:false}
          : {thread_id:"guest",author_id:"visitor"};
        const row=f.seed("orchard-"+i,when,"I am proud of my first solo trip. I wore my scarf to the walnut orchard on visit "+i+".",{},options);
        if (i<24) allowed.push(row.id);
      }
    });
    const all=f.store.all.bind(f.store), one=f.store.one.bind(f.store);
    let probes=0, ranked=0;
    f.store.one=(sql,...args)=>{
      if (sql.includes("memory_search MATCH") && sql.includes("LIMIT 256")) probes++;
      return one(sql,...args);
    };
    f.store.all=(sql,...args)=>{
      if (sql.includes("bm25(memory_search)")) ranked++;
      return all(sql,...args);
    };
    const search=(day:number, mode:Parameters<typeof personalAccounts>[4]="feedback", extra:Partial<CompanionRead>={})=>{
      probes=ranked=0;
      return personalAccounts(f.memory,f.actor,{...read,validAt:at(day),...extra},["scarf"],mode)
        .map(row=>row.source.memory_id).sort();
    };
    expect(search(3)).toEqual(allowed.sort());
    expect(probes).toBe(1);
    expect(ranked).toBeGreaterThan(0);
    expect(search(5,"complete")).toEqual([]);
    expect(probes).toBe(1);
    expect(ranked).toBeGreaterThan(0);
    for (const mode of ["feedback","sequence","statement","complete","chronological"] as const) {
      expect(search(7,mode)).toEqual([]);
      expect({probes,ranked}).toEqual({probes:1,ranked:0});
    }
    expect(search(7,"lexical")).toHaveLength(24);
    expect(probes).toBe(0);
    expect(ranked).toBeGreaterThan(0);
    const reported={terms:["scarf"],followup:false,matches:()=>true};
    expect(search(7,"related",{reported})).toEqual([]);
    expect(probes).toBe(0);
    expect(search(7,"complete",{threadOnly:true})).toEqual([]);
    expect(probes).toBe(0);
    f.remove("orchard-24");
    f.remove("orchard-530");
    expect(search(70)).toEqual(allowed);
    expect(probes).toBe(1);
    expect(ranked).toBeGreaterThan(0);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND action='read' AND scope='agent:wren'",f.actor.id);
    expect(()=>search(70)).toThrow("Agent graph grant required");
    expect(probes).toBe(0);
  } finally { f.store.close(); }
},15_000);
