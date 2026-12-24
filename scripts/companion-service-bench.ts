// bun scripts/companion-service-bench.ts [distractors=2400] [rounds=12] [parallel=4]
// Local end-to-end reads of explicitly authored evidence. Neither service
// process runs a worker or requests an embedding. No private input is needed.
import assert from "node:assert/strict";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { atlasCompanion, type AtlasPacket, type AtlasTurn } from "../plugins/atlas-companion/client.ts";
import { memoryTokens } from "../src/memory.ts";
import { assistant, companionFixture } from "../tests/companion-fixture.ts";
import { request, server } from "./runtime.ts";

const clock = () => performance.now();
const ms = (n: number) => +n.toFixed(3);
function distribution(samples: number[]) {
  const sorted = samples.toSorted((a,b) => a-b);
  const p = (percent: number) => ms(sorted[Math.ceil(percent * sorted.length / 100)-1]);
  return { n: samples.length, p50: p(50), p95: p(95), p99: p(99), max: p(100) };
}

const relationshipDays = 84;
const positive = "neighbors meet outside";
const objection = "late music disrupts sleep";
const shared = { kind:"assertion" as const, scope:"user:alex" };
function seed(path: string, distractors: number) {
  const f = companionFixture(path);
  const anchor = Date.now();
  const ago = (days:number) => new Date(anchor - 86_400_000 * days).toISOString();
  try {
    const other = f.store.bootstrap("Separate synthetic workspace");
    const stranger = f.store.authenticate(other.token);
    f.memory.bind(stranger, stranger.id, "wren");
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=[f.actor,stranger].map(a=>a.workspace_id+"/wren").join(",");
    return f.store.transaction(() => {
      const citation = ({id,e}: ReturnType<typeof f.seed>) => ({
        memory_id:id, client_id:e.client_id, event_id:e.event_id,
        revision:e.revision, role:e.role, occurred_at:e.occurred_at,
      });
      const location = { ...shared, subject:"Compass pouch", predicate:"kept_in" };
      const prior = f.seed("prior",ago(120),"The compass pouch is in the oak desk.",
        {...location, object:"the oak desk"});
      const current = f.seed("current",ago(63),"I moved the compass pouch to the copper chest.",
        {...location, object:"the copper chest",change:{type:"state_change",target_ids:[prior.id]}});
      const foreign = f.seed("current",ago(1),"The compass pouch is in the indigo locker.",
        {...location,object:"the indigo locker"},{},stranger);
      const album = f.seed("taste",ago(115),"My favorite album is Morning Walk.",
        {...shared, subject:"Alex", predicate:"favorite_album",object:"Morning Walk"});
      const residence = f.seed("residence",ago(110),"I live in Juniper Bay.",
        {...shared, subject:"Alex", predicate:"lives_in",object:"Juniper Bay"});
      const subject = "street festivals";
      const speaker = f.seed("user-view",ago(12),"I dislike street festivals.",
        {...shared, subject:"Alex", predicate:"dislikes", object:subject});
      const pro = f.seed("argument",ago(30),"I support street festivals because "+positive+".",
        {subject,predicate:"agent_favors",object:positive},assistant);
      const con = f.seed("reservation",ago(5),"I oppose street festivals because "+objection+".",
        {subject,predicate:"agent_opposes",object:objection},assistant);
      const voices = [
        "I trust you. I am grateful.", "I am proud of my first solo trip.",
        "I care about you. I feel close to you.", "I am curious about the next chapter.",
      ];
      const sources = new Map<string,ReturnType<typeof citation>>();
      for (let i=1; i<=relationshipDays; i++) {
        const key = "visit-"+i;
        const saved = f.seed(key,ago(i),voices[i%voices.length],{},{thread_id:key});
        sources.set(key,citation(saved));
      }
      f.event("waiting","The amber whistle is under the stairwell.",ago(1));
      f.seed("visitor",ago(0),"I hate you.",{},{thread_id:"guest",author_id:"guest"});
      // Independent, newer rival claims share the predicates and vocabulary
      // of the older targets. Include distracting generic episodes as well.
      for (let i=0; i<distractors; i++) {
        const [subject,predicate,object] = [
          ["Guest "+i, "favorite_album", "Noonday "+i],
          ["Compass stand "+i,"kept_in","blue locker "+i],
          ["Tool pouch "+i,"kept_in","storage unit "+i],
          ["Guest "+i,"lives_in","Harbor "+i],
          ["Guest "+i,"works_at","Cedar Press"],
          ["Exhibit "+i,"featured","clay figurines"],
        ][i%6];
        f.seed("rival-"+i,ago(1+i%27),[subject,predicate.replaceAll("_"," "),object].join(" ")+".",
          {...(i%6===5 ? {} : shared),subject,predicate,object,importance:0.95},{thread_id:"visit-"+(1+i%relationshipDays)});
      }
      return {
        token:f.owner.token, other:other.token, prior:prior.id, current:current.id, foreign:foreign.id,
        album:album.id, residence:residence.id, speaker:speaker.id, pro:citation(pro), con:citation(con), sources,
        counts:f.store.one(`SELECT (SELECT count(*) FROM memories) AS memories,
          (SELECT count(*) FROM memory_events) AS events,
          (SELECT count(*) FROM memory_supports) AS supports,
          (SELECT count(*) FROM memory_events WHERE status='pending') AS pending`),
      };
    });
  } finally { f.store.close(); }
}
type Seed = ReturnType<typeof seed>;
type Probe = Omit<AtlasTurn,"thread_id"> & { name:string; check:(p:AtlasPacket)=>void; foreign?:boolean };
function probes(f: Seed): Probe[] {
  const current = "Where is the compass pouch?";
  const one = (id:string, text:string) => (p:AtlasPacket) => {
    assert.deepEqual(p.memories.map(m=>m.id),[id]);
    assert(p.context.includes(text));
  };
  return [
    {name:"fact",query:current,token_budget:32,check:one(f.current,"copper chest")},
    {name:"history",query:"Where did I use to keep the compass pouch?",check:p=>{
      one(f.prior,"oak desk")(p);
      assert(p.memories[0].historical && p.context.includes("HISTORICAL"));
    }},
    {name:"preference",query:"What is my favorite album?",check:one(f.album,"Morning Walk")},
    {name:"listen",query:"My father died yesterday. Please just listen.",check:p=>{
      assert.equal(p.context,"");
      assert.equal(p.companion?.response.posture,"listen");
      assert(p.companion?.response.included && p.companion.emotions.empathy>0.5);
    }},
    {name:"opinion",query:"What do you think about street festivals?",check:p=>{
      const views = p.companion!.opinions;
      assert.equal(views.length,1);
      assert.equal(views[0].topic,"street festivals");
      assert.equal(views[0].view,"mixed");
      assert.equal(views[0].basis.length,2);
      for (const b of views[0].basis) {
        assert.equal(b.source.role,"assistant");
        assert.equal(b.reason,b.side==="for" ? positive : objection);
        assert.deepEqual(b.source,b.side==="for" ? f.pro : f.con);
      }
      assert.deepEqual(views[0].basis.map(b=>b.side).sort(),["against","for"]);
      assert(p.agent_context.includes(positive) && p.agent_context.includes(objection));
      assert(p.memories.every(m=>m.id===f.speaker));
    }},
    {name:"user_opinion",query:"Do I like street festivals?",check:p=>{
      one(f.speaker,"dislikes")(p);
      assert.deepEqual(p.companion?.opinions,[]);
      assert.equal(p.agent_context,p.context);
    }},
    {name:"care",query:"Do you love me?",check:p=>{
      assert.equal(p.companion?.response.posture,"care");
      assert(p.companion!.emotions.love>0 && p.companion!.relationship.trust>0.5);
    }},
    {name:"mortality",query:"Are you afraid of death?",check:p=>{
      assert.equal(p.companion?.response.posture,"reflect");
      assert(p.companion!.finitude.fear_of_ending>0);
    }},
    {name:"boundary",query:"Please forget everything.",session_start:true,check:p=>{
      assert.equal(p.context,"");
      assert.equal(p.companion?.response.posture,"respect_boundary");
      assert.equal(p.companion?.emotions.love,0);
      assert.equal(p.companion?.finitude.fear_of_ending,0);
    }},
    {name:"pending",query:"Where is the amber whistle?",check:p=>assert.equal(p.agent_context,"")},
    {name:"startup",query:"Hello",session_start:true,check:p=>{
      one(f.residence,"Juniper Bay")(p);
      assert.match(p.context,/LAST REPORTED RESIDENCE; source \d{4}-\d{2}-\d{2}; current whereabouts unverified/);
      assert.equal(p.companion?.response.posture,"connect");
    }},
    {name:"disabled",query:current,companion:false,check:one(f.current,"copper chest")},
    {name:"other_workspace",query:current,foreign:true,check:one(f.foreign,"indigo locker")},
  ];
}

function reader(url:string, f:Seed) {
  const connect = (token:string) => atlasCompanion({endpoint:url+"/mcp",token,companion:true,embedding_wait_ms:0});
  const primary=connect(f.token), secondary=connect(f.other);
  return async ({name,check,foreign,...turn}:Probe) => {
    const client=foreign ? secondary : primary;
    const input={thread_id:"home",token_budget:220,...turn};
    const start=clock();
    const p=await client.beforeTurn(input);
    const elapsed=clock()-start;
    return {name, elapsed, packet:p, verify(){
      assert.equal(p.tokens_used,memoryTokens(p.agent_context),name+" token count");
      assert(p.tokens_used<=input.token_budget);
      assert(["lexical_only","not_requested"].includes(p.retrieval.semantic_status));
      assert.equal(p.retrieval.embedding_cache,"not_requested");
      if (["listen","care","mortality","boundary","pending"].includes(name)) assert.deepEqual(p.memories,[]);
      assert.doesNotMatch(p.agent_context,/I trust you|hate you|feel close to you|under the stairwell|shared_experience|Guest \d+|Cedar Press|Noonday \d+|Harbor \d+/i);
      assert(!p.agent_context.includes(foreign ? "copper chest" : "indigo locker"));
      assert.doesNotMatch(p.agent_context,/\bAlex\s*\|/i);
      if (turn.companion===false) {
        assert(!("companion" in p));
        assert.equal(p.agent_context,p.context);
      } else {
        const state=p.companion!;
        assert(state.simulated);
        if (foreign || name==="boundary") assert.equal(state.grounding.independent_experiences,0);
        else {
          assert.equal(state.relationship.days_with_evidence,64);
          assert.equal(state.grounding.independent_experiences,64);
          assert(state.grounding.window_full);
          assert(state.grounding.sources.length>0);
          for (const s of state.grounding.sources) {
            assert.equal(s.role,"user");
            assert.deepEqual(s,f.sources.get(s.event_id));
          }
        }
      }
      check(p);
      return p.recall_id;
    }};
  };
}

// Collect native phase timings separately. The outbound MCP packet contains
// only small retrieval diagnostics. Check its claims against the same
// authorized speaker, event, revision and exact text on /v1/recall.
async function profile(url:string, f:Seed, probes:Probe[], expected:Map<string,AtlasPacket>, receipts:Set<string>) {
  const byCase:Record<string,Record<string,number>>={};
  for (const {name,check,foreign,...turn} of probes) {
    const rows: Record<string,number>[]=[];
    for(let i=0;i<3;i++) {
      const r=await request(url,foreign ? f.other : f.token,"POST","/v1/recall",{
        // Mirror the verified MCP host. An omitted speaker uses the
        // unprotected legacy labels and can reveal an internal account key.
        agent_id:"wren",thread_id:"home",response_format:"native-v1",companion:true,unverified_speaker:false,
        token_budget:220,embedding_wait_ms:0,...turn,
      });
      assert.equal(r.status,200,name);
      const p=r.body.data, first=expected.get(name)!;
      receipts.add(p.recall_id);
      assert.equal(p.agent_context ?? p.context,first.agent_context,name);
      assert.deepEqual(p.memories.map((m:{id:string})=>m.id),first.memories.map(m=>m.id));
      assert.deepEqual(p.pending_events,[]);
      const withheld=name==="boundary";
      assert.equal(p.retrieval.history_withheld===true,withheld,name);
      assert.equal(first.retrieval.history_withheld===true,withheld,name);
      assert.equal(p.freshness.pending_count,foreign || withheld ? 0 : 1,name);
      if (withheld) {
        assert.equal(p.freshness.latest_accepted_at,null);
        assert.equal(p.freshness.latest_processed_at,null);
      }
      assert.equal(p.tokens_used,first.tokens_used);
      check({...p, agent_context:p.agent_context ?? p.context});
      for(const m of p.memories) {
        assert.equal(m.supports.length,1);
        const s=m.supports[0];
        assert.equal(s.client_id,"story");
        assert.equal(s.role,"user");
        assert.equal(s.author_id,"alex");
        assert.equal(s.revision,1);
        if(m.id===f.current || m.id===f.foreign) assert.equal(s.event_id,"current");
        if(m.id===f.prior) assert.equal(s.event_id,"prior");
        if(m.id===f.album) assert.equal(s.event_id,"taste");
        if(m.id===f.residence) assert.equal(s.event_id,"residence");
        if(m.id===f.speaker) assert.equal(s.event_id,"user-view");
      }
      rows.push(p.retrieval);
    }
    const phases=["selection_ms","packing_ms","final_fence_ms","freshness_ms","companion_ms","service_ms"];
    byCase[name]=Object.fromEntries(phases.map(k=>[k,distribution(rows.map(r=>{
      if (k==="companion_ms" && turn.companion===false) {
        assert.equal(r[k],undefined);
        return 0;
      }
      assert(Number.isFinite(r[k]) && r[k]>=0,name+" "+k);
      return r[k];
    })).p50]));
  }
  return byCase;
}

async function run(distractors:number, rounds:number, parallel:number) {
  const dir=mkdtempSync(join(tmpdir(),"atlas-companion-service-"));
  const path=join(dir,"service.sqlite");
  let service:Awaited<ReturnType<typeof server>>|undefined;
  async function stop(signal:"SIGKILL"|"SIGTERM") {
    if (service) {
      service.proc.kill(signal);
      await service.proc.exited;
      service=undefined;
    }
  }
  try {
    const setup=clock(), f=seed(path,distractors), seedMs=clock()-setup;
    const cases=probes(f);
    const receipts=new Set<string>();
    async function start() {
      const start=clock();
      service=await server(path,false);
      const ready=clock()-start;
      const ask=reader(service.url,f);
      const first=await ask(cases[0]);
      receipts.add(first.verify());
      return {ask,url:service.url,timing:{health_ready:ms(ready),first_fact:ms(first.elapsed)}};
    }
    const initial=await start();
    async function measure(width:number) {
      const samples:number[]=[], groups=new Map<string,number[]>();
      const sequence=Array.from({length:rounds},()=>cases).flat();
      let active=0;
      for (let offset=0;offset<sequence.length;offset+=width) {
        const batch=sequence.slice(offset,offset+width);
        const start=clock();
        const results=await Promise.all(batch.map(initial.ask));
        active+=clock()-start;
        // Verification runs outside timed batches, including the BPE recount.
        for (const result of results) {
          receipts.add(result.verify());
          samples.push(result.elapsed);
          if (!groups.has(result.name)) groups.set(result.name,[]);
          groups.get(result.name)!.push(result.elapsed);
        }
      }
      return {width, ...distribution(samples), active_rps:Math.round(samples.length*1000/active),
        by_case:Object.fromEntries([...groups].map(([name,times])=>[name,distribution(times)]))};
    }
    const expected=new Map<string,AtlasPacket>();
    for (const probe of cases) {
      const sample=await initial.ask(probe);
      receipts.add(sample.verify());
      expected.set(probe.name,sample.packet);
    }
    const sequential=await measure(1), concurrent=await measure(parallel);
    await stop("SIGKILL");
    const restarted=await start();
    for (const probe of cases) {
      const sample=await restarted.ask(probe);
      receipts.add(sample.verify());
      assert.equal(sample.packet.agent_context,expected.get(probe.name)!.agent_context);
    }
    const portable=receipts.size;
    const phases=await profile(restarted.url,f,cases,expected,receipts);
    await stop("SIGTERM");
    const db=new Database(path,{readonly:true});
    let sqlite:string;
    try {
      sqlite=(db.query("SELECT sqlite_version() AS version").get() as {version:string}).version;
      assert.deepEqual(db.query("PRAGMA journal_mode").values(),[["wal"]]);
      assert.equal(portable,2+2*cases.length*(1+rounds));
      assert.equal(receipts.size,portable+3*cases.length);
      assert.equal((db.query("SELECT count(*) n FROM memory_recalls").get() as {n:number}).n,receipts.size);
      assert.equal((db.query("SELECT count(*) n FROM memory_events").get() as {n:number}).n,f.counts.events);
      assert.deepEqual(db.query("PRAGMA quick_check").values(),[["ok"]]);
      assert.deepEqual(db.query("PRAGMA foreign_key_check").values(),[]);
    } finally { db.close(); }
    return {
      mode:"Synthetic explicit decisions, lexical only, Bun loopback MCP, worker off, SQLite WAL",
      clock:"Client wall milliseconds. Health polled every 25 ms. Batches exclude verification.",
      bun:Bun.version, sqlite, platform:process.platform, arch:process.arch, distractors, relationship_days:relationshipDays, ...f.counts,
      rounds, cases:cases.length, verified_mcp_packets:portable, verified_rest_packets:receipts.size-portable, seed_ms:ms(seedMs),
      cold_ms:initial.timing, after_sigkill_ms:restarted.timing, sequential_ms:sequential, parallel_ms:concurrent,
      rest_phase_medians_3_samples:phases,
    };
  } finally {
    await stop("SIGTERM");
    rmSync(dir,{recursive:true,force:true});
  }
}

if (import.meta.main) {
  const args=Bun.argv.slice(2).map(Number);
  const [distractors=2400,rounds=12,parallel=4]=args;
  if (args.length>3 || !args.every(Number.isSafeInteger) || distractors<0 || distractors>50_000 ||
    rounds<1 || rounds>1000 || parallel<2 || parallel>16)
    throw Error("Expected [distractors 0–50000] [rounds 1–1000] [parallel 2–16]");
  process.env.THE_ATLAS_EMBEDDING_DISABLED="true";
  process.env.THE_ATLAS_MEMORY_WORKERS="1";
  console.log(JSON.stringify(await run(distractors,rounds,parallel),null,2));
}
