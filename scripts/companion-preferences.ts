// Exercise standing requests, withdrawal, forgetting and renewal. Everything
// is synthetic. Decisions are authored, never attributed to an extractor.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {at,companionFixture} from "../tests/companion-fixture.ts";
import {parseSupport,supportScope} from "../src/companion-support.ts";
import type {Decision} from "../src/inference.ts";

const args=Bun.argv.slice(2);
const wal=args.at(-1)==="--wal";
if (wal) args.pop();
assert(args.length<=2,"Usage: bun run bench:companion:preferences [histories] [seed] [--wal]");
const histories=Number(args[0]??40);
const seed=Number(args[1]??0x0042aa91);
assert(Number.isSafeInteger(histories) && histories>0 && histories<=10000);
assert(Number.isSafeInteger(seed) && seed>=0 && seed<=0xffffffff);
let rng=seed;
const random=(n:number)=>{
  rng=(Math.imul(rng,1664525)+1013904223)>>>0;
  return Math.floor(rng*n/0x100000000);
};
const topics=["illustrations","photographs","paintings","murals","drawings","posters","sketches","sculptures"];
const withdrawal=(topic:string)=>[
  "I withdraw my request about feedback on my "+topic+".",
  "I take my preference back. I am unsure which feedback I prefer about my "+topic+".",
  "Actually,    I    WITHDRAW my preference about feedback on my "+topic+".",
  "Ｉ ｗｉｔｈｄｒａｗ that preference about feedback on my "+topic+".",
  "I\u00a0take my request back about feedback on my "+topic+".",
  "I withdraw my request for feedback on my "+topic+".",
];
// Only a private preference can set a style. A withdrawal can also be
// witnessed by an accessible ordinary assertion under a different label.
const route=(n:number,text:string,label:string):Partial<Decision>=>n===0?{predicate:"support_preference"}:{
  kind:"assertion",subject:"Alex",object:text,
  scope:n===6?"user:alex":n===7?"business:alex":"agent:wren",
  predicate:["","prefers_"+label,"asks","requests","asks_wren","feedback_request","prefers_"+label,"request"][n],
};
const stamp=(i:number)=>new Date(Date.parse(at(3))+i*1000).toISOString();
const results={sources:0,checks:0,active:0,inactive:0,stale:0,wrongSource:0,missed:0,protected:0,leaks:0};
async function history(trial:number,file?:string) {
  const f=companionFixture(file);
  try {
    if (wal) assert.equal(f.store.one("PRAGMA journal_mode").journal_mode,"wal");
    let cursor=1;
    const topic=topics[random(topics.length)];
    const query="What do you think of my "+topic+"?";
    const grant="Please be honest whenever I share my "+topic+" with you.";
    const cancel=withdrawal(topic)[random(6)];
    const positive=parseSupport(grant),negative=parseSupport(cancel);
    assert(positive?.style==="candid" && negative?.withdrawn && supportScope(negative)===supportScope(positive));
    const initial=trial%5;
    const stop=Math.floor(trial/5)%8;
    const checkpoint=async(label:string,expected:string)=>{
      const packet=await f.recall(query,stamp(cursor),{unverified_speaker:false,companion_details:true});
      const preference=packet.companion?.response.preference;
      const got=preference?.source.event_id??"";
      results.checks++;
      results[expected?"active":"inactive"]++;
      if (got!==expected || (preference && preference.style!=="candid")) {
        results[got?(expected?"wrongSource":"stale"):"missed"]++;
        console.error(JSON.stringify({trial,initial,stop,label,got,expected}));
      }
      if (packet.agent_context?.includes(grant) || packet.agent_context?.includes(cancel)) results.leaks++;
    };
    const crowd=(n:number,pass:number)=>f.store.transaction(()=>{
      for (let i=0;i<n;i++) {
        const tag=String.fromCharCode(97+pass,97+Math.floor(i/26),97+i%26);
        const text=stop===0
          ? "When I am furious with Jia"+tag+", please let me get it out and wait for me to ask before you suggest a fix."
          : [
            "I prefer a café table beside platform "+i+".",
            "I prefer ochre felt mosaic "+i+".",
            "My cousin said I withdraw my request about feedback on my "+topic+" at gallery "+i+".",
          ][random(3)];
        const row=f.seed("noise-"+tag,stamp(cursor++),text,route(stop,text,tag));
        if (i%17===0) f.store.run("UPDATE memory_events SET content=NULL WHERE id=?",row.e.id);
      }
    });
    f.seed("start",stamp(cursor++),grant,route(initial,grant,"feedback"));
    await checkpoint("initial","start");
    crowd(random(4),0);
    f.seed("visitor",stamp(cursor++),cancel,route(stop,cancel,"guest"),{author_id:"guest",thread_id:"visitor"});
    f.seed("legacy",stamp(cursor++),cancel,route(stop,cancel,"old"),{companion_curation:false});
    await checkpoint("ineligible","start");
    const row=f.seed("stop",stamp(cursor++),cancel,{
      ...route(stop,cancel,"feedback"),...(trial%3===0?{valid_from:at(1)}:{}),
    });
    if(trial%4===0) f.store.run("UPDATE memory_events SET content=NULL WHERE id=?",row.e.id);
    await checkpoint("withdrawal","");
    crowd(27+random(80),1);
    await checkpoint("crowded","");
    f.remove("stop");
    await checkpoint("deleted","start");
    f.seed("again",stamp(cursor++),cancel,route(stop,cancel,"feedback"));
    await checkpoint("withdrawn again","");
    crowd(25+random(18),2);
    await checkpoint("additional history","");
    f.seed("renewed",stamp(cursor++),grant,route(initial,grant,"feedback"));
    await checkpoint("renewed","renewed");
    crowd(26+random(28),3);
    await checkpoint("later","renewed");
    for(const options of [
      {thread_id:"empty",unverified_speaker:true,conversation_scope:"thread",companion_details:true},
      {unverified_speaker:false,companion_details:false},
      {unverified_speaker:false,companion_details:true,reply_style:"task"},
    ]) {
      const packet=await f.recall(query,stamp(cursor),options);
      results.protected++;
      if (packet.companion?.response.preference || packet.agent_context?.includes(grant) || packet.agent_context?.includes(cancel))
        results.leaks++;
    }
    results.sources+=f.store.one("SELECT count(*) AS n FROM memory_events").n;
  } finally { f.store.close(); }
}
for(let trial=0;trial<histories;trial++) {
  const dir=wal ? mkdtempSync(join(tmpdir(),"atlas-preferences-")) : undefined;
  try { await history(trial,dir ? join(dir,"test.sqlite") : undefined); }
  finally { if (dir) rmSync(dir,{recursive:true,force:true}); }
}
console.log(JSON.stringify({histories,seed,wal,...results}));
if (results.stale || results.wrongSource || results.missed || results.leaks) process.exitCode=1;
