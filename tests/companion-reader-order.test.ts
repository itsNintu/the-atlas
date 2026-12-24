import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Inspect only the texts made available for comparison. An unavailable
// reader must leave ordinary recall unchanged, even if the older source
// fits the question better than a more recent account of the same place.
const examples=[
  ["What did I leave in the box at the marina?",
    "I reached the marina and left my map in the mailbox.",
    "I reached the marina and left my watch in a locker."],
  ["What did I bring for the drummer at the festival?",
    "I got to the festival with a paper crane for the drum player.",
    "I got to the festival with a paper ticket."],
  ["What did I notice about the debut at the carnival?",
    "At the carnival I saw the first performance of the new opera and heard a pop.",
    "I was at the carnival and my coffee went cold."],
] as const;
const audience={companion_details:true,unverified_speaker:false,valid_at:undefined};
function stage(target:string,other:string) {
  const f=companionFixture(),calls:ReadRequest[]=[];
  const texts=[target,...["mother","uncle","cousin","brother"].map(noun=>"I bumped into my "+noun+". "+other)];
  for (const [i,text] of texts.entries()) {
    const {decision,e}=f.seed("s"+i,at(i+1),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
  }
  const observe=()=>{f.memory.reader={enabled:()=>true,async score(r){calls.push(r);return undefined;}}};
  const read=(q:string,extra:Record<string,unknown>={})=>f.recall(q,at(9),{...audience,...extra});
  return {f,calls,texts,observe,read};
}

for(const [query,target,other] of examples) {
  test("a secondary clue can replace only the last candidate for "+query,async()=>{
    const {f,calls,texts,observe,read}=stage(target,other);
    try {
      const original=await read(query);
      observe();
      const p=await read(query);
      expect(p.agent_context).toBe(original.agent_context);
      expect(p.retrieval.reader_status).toBe("unavailable");
      expect(calls).toEqual([{kind:"account",query,texts:[texts[4],texts[3],target]}]);
      calls.length=0;
      await read(query,{withhold_history:true});
      await read(query,{valid_at:at(8)});
      await read(query,{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      expect(calls).toEqual([]);
      f.remove("s0");
      await read(query);
      expect(calls).toEqual([{kind:"account",query,texts:[texts[4],texts[3],texts[2]]}]);
    } finally {f.store.close();}
  });
}

test("initial letters alone cannot displace a stronger reader option",async()=>{
  const {f,calls,texts,observe,read}=stage("I was at the festival and I saw an instrument by the window.",
    "I was at the festival and my coffee went cold.");
  try {
    observe();
    const query="What did I notice about the instructor at the festival?";
    await read(query);
    expect(calls).toEqual([{kind:"account",query,texts:[texts[4],texts[3],texts[2]]}]);
    calls.length=0;
    await read("What did I notice about the instructor at the stadium?");
    expect(calls).toEqual([]);
  } finally {f.store.close();}
});
