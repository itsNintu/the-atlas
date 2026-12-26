import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true};
// The initial scene and requested action remain the same. Changing
// only the time, activity or companion must not license either route.
for(const text of [
  "I visited the autumn festival with my cousin Cian. A marble rolled into the fountain.",
  "Cian and I visited the autumn festival. A marble rolled into the fountain.",
]) test("bare qualifications survive a compound question about "+text,async()=>{
  const f=companionFixture();
  const read=async(extra:string)=>{
    const query="Cian and I were at the autumn festival"+extra+". What rolled into the fountain?";
    return (await f.recall(query,at(15),owner)).companion?.recollections?.map(r=>r.source.event_id) ?? [];
  };
  const calls:ReadRequest[]=[];
  f.memory.reader={enabled:()=>true,async score(request){calls.push(request);return [20];}};
  try {
    const {decision,e}=f.seed("day",at(4),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    for(const extra of [" after lunch"," before dawn"," in town"," while cycling"," during practice",
        " with my cousin"," during a rehearsal"," on Tuesday"," before midnight"," in 1985"])
      expect(await read(extra),extra).toEqual([]);
    expect(calls).toEqual([]);
    expect(await read("")).toEqual(["day"]);
  } finally {f.store.close();}
});

// Matching the nouns in a scene is insufficient for a different field,
// direction, event or condition. Even a confident score cannot help.
for(const [text,query,variants] of [
  ["At the theatre I picked up my velvet ribbon. It had been folded into a star.",
    "Remember my velvet ribbon at the theatre? What shape had it been folded into?",
    [["shape","material"],["shape","colour"],["at the","under the"],["at the","behind the"]]],
  ["I climbed the lighthouse stairs with my cousin Jo to see the bonfire. The first burst set off a bunch of sirens in the gravel yard below us.",
    "Jo and I were up the lighthouse for the bonfire. What went off down in the yard at the first bang?",
    [["bang","whistle"],["first","last"],["down","up"],["went off","went out"]]],
  ["Cora gave me the glass bead she made in art class. In the sun the inside reminds me of a planet.",
    "The glass bead Cora made reminds me of something when it's bright inside. What is it?",
    [["bright","dark"],["bright","raining"],["bright","full"],["inside","outside"]]],
] as const) test("hold the requested detail fixed for "+text,async()=>{
  const f=companionFixture();
  const calls:ReadRequest[]=[];
  const read=async(q:string)=>(await f.recall(q,at(15),owner)).companion?.recollections?.map(r=>r.source.event_id) ?? [];
  f.memory.reader={enabled:()=>true,async score(request){calls.push(request);return [20];}};
  try {
    const {decision,e}=f.seed("episode",at(4),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e)).toBe(true);
    for(const [from,to] of variants) {
      const q=query.replace(from,to);
      expect(await read(q),q).toEqual([]);
    }
    expect(calls).toEqual([]);
    expect(await read(query)).toEqual(["episode"]);
  } finally {f.store.close();}
});
