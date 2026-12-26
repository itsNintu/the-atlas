import {expect, test} from "bun:test";
import {at, companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {Review,type Reader,type ReadRequest} from "../src/companion-reader.ts";

// An intentionally overconfident scorer must still respect the speaker,
// object, direction and requested quantity. These are local score callbacks.
// The rest of the pipeline uses the same store, grants and support checks.
const owner={valid_at:undefined,unverified_speaker:false,companion_details:true};
const strongest:Reader={enabled:()=>true,async score(r){return r.texts.map((_,i)=>i===0?20:-20)}};
const contrasts=[
  ["What did I use to heat the greenhouse for Nolan while he replaced the glass?",
    "I sat in the heat of the greenhouse with Nolan while he replaced the glass.",
    "I heated the greenhouse for Nolan with an old stove while he replaced the glass."],
  ["How did I get my lost bracelet back?",
    "I put my bracelet back in the drawer after dancing.",
    "I found my lost bracelet under a bench at the old station."],
  ["Why did I ring the courtyard bell twice after supper?",
    "I rang the courtyard bell after supper because I liked the sound.",
    "I rang the courtyard bell twice after supper to call the dogs."],
  ["Where did I take the four paintings after the exhibition?",
    "I took the painting to the garage after the exhibition.",
    "I took the four paintings to a friend's flat after the exhibition."],
  ["What did Tess use to decorate the apron I made her?",
    "I made Tess an apron pattern. She decorated it with red ink.",
    "I made Tess a yellow apron. She embroidered a violet on it."],
  ["What did I see on the train back from my sister's graduation?",
    "I caught the train for my sister's graduation. I saw a barn owl.",
    "I took the train home from my sister's graduation. I saw an otter by a stream."],
] as const;

for (const [question,other,answer] of contrasts) {
  test("a reader score needs an eligible incident for "+question,async()=>{
    const f=companionFixture();
    const calls:ReadRequest[]=[];
    const reader:Reader={...strongest,score:(r,allow)=>{calls.push(r);return strongest.score(r,allow);}};
    const read=async()=> (await f.recall(question,at(12),owner)).companion?.recollections?.map(r=>r.source.event_id)??[];
    const add=(key:string,n:number,text:string)=>{
      const {decision,e}=f.seed(key,at(n),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    try {
      add("other",1,other);
      expect(await read()).toEqual([]);
      f.memory.reader=reader;
      expect(await read()).toEqual([]);
      expect(calls).toEqual([]);
      add("answer",2,answer);
      expect(await read()).toEqual(["answer"]);
      expect(calls.flatMap(r=>r.texts)).not.toContain(other);
      calls.length=0;
      f.remove("answer");
      expect(await read()).toEqual([]);
      expect(calls).toEqual([]);
      f.memory.reader=undefined;
      expect(await read()).toEqual([]);
    } finally {f.store.close();}
  });
}

test("a single weak clue needs a larger margin and a matching second projection",async()=>{
  const text="I found a very old field guide in a basket by the pond.";
  for(const score of [2,4,5.99,6,12]){
    const r=new Review("Who handed me the book near the pond?",{...strongest,score:async()=>[score]});
    const clues=[true];
    r.account([text],false,clues);
    clues[0]=false;
    expect(await r.score(()=>true)).toBe(score>=6);
    expect(r.account([text],false,[true])).toBe(score>=6?0:-1);
    expect(r.account([text],false,[false])).toBeUndefined();
    expect(r.ambiguous).toBe(true);
  }
});
