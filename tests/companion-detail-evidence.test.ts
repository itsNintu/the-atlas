import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {missingAnswerDetail} from "../src/companion-constraints.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:300};
const cases=[
  ["Which station did I leave from for the paper fair?",
    "I left from the station for the paper fair. I met Charlie.",
    "I left from Union Station for the paper fair."],
  ["Which piano piece did I play at our club recital?",
    "I played a piano piece at our club recital.",
    "I played the piano piece Sun in Winter at our club recital."],
  ["Which way did I turn at the fountain?",
    "I turned at the fountain. I left my bag there.",
    "I turned left at the fountain."],
  ["Who did I sit beside during my flight to Paris?",
    "I sat by the window during my flight to Paris.",
    "I sat beside a beekeeper during my flight to Paris."],
  ["Who was standing beside Dad at my birthday party?",
    "I danced with Dad at my birthday party.",
    "My uncle was standing beside Dad at my birthday party."],
  ["What kind of flower did I see by the railway station?",
    "I saw a flower by the railway station. It was beautiful.",
    "I saw a daffodil by the railway station."],
] as const;

for(const [query,scene,answer] of cases) {
  test("the event alone leaves a detail open for "+query,async()=>{
    const f=companionFixture();
    const offered:string[]=[];
    const put=(name:string,day:number,text:string)=>{
      const {decision,e}=f.seed(name,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    const read=async(expected:string[],extra={})=>{
      const p=await f.recall(query,at(10),{...options,...extra});
      expect(p.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(expected);
      expect(p.agent_context).not.toContain(scene);
      expect(p.tokens_used).toBe(memoryTokens(p.agent_context!));
      expect(p.tokens_used).toBeLessThanOrEqual(300);
      if (!expected.length) expect(p.agent_context).not.toContain(answer);
      return p;
    };
    try {
      put("scene",3,scene);
      await read([]);
      f.memory.reader={enabled:()=>true,async score(req){offered.push(...req.texts);return undefined;}};
      await read([]);
      expect(offered).not.toContain(scene);
      f.remove("scene");
      f.memory.reader=undefined;
      put("answer",1,answer);
      expect((await read(["answer"])).agent_context).toContain(answer);
      await read([],{withhold_history:true});
      await read([],{unverified_speaker:true,thread_id:"other",conversation_scope:"thread"});
      await read([],{companion_details:false});
      f.remove("answer");
      await read([]);
    } finally {f.store.close()}
  });
}

test("direction must belong to the same movement and person",()=>{
  for(const [action,past] of [["turn","turned"],["head","headed"],["run","ran"],["drive","drove"],["dive","dove"]]){
    const q="which way did i "+action+" at the crossing";
    for(const direction of ["southwest","toward the old mill","uphill","slightly left","to the right"])
      expect(missingAnswerDetail(q,"At the crossing I "+past+" "+direction+".")).toBe(false);
    for(const text of ["We "+past+" north at the crossing.","I "+past+" right after the bell.",
        "I "+past+" at the crossing and Mia turned left.","I "+past+" with my left foot raised."])
      expect(missingAnswerDetail(q,text)).toBe(true);
  }
});

test("a description of a place or work can be enough without a formal title",()=>{
  const items=[
    ["which gallery did i visit during the fair","I visited the gallery opposite the harbor during the fair."],
    ["which bridge did i cross after the race","I crossed the one behind the mill after the race."],
    ["which film did i see on my birthday","I saw the film about an architect on my birthday."],
    ["which book did we read at the club","We read a book by a local artist at the club."],
    ["what kind of tea did i buy at the market","I bought jasmine tea at the market."],
    ["what kind of cake did we cut at the event","We cut a wedding cake at the event."],
    ["who sat beside me at the match","I sat next to a geography teacher at the match."],
  ];
  for(const [q,text] of items) expect(missingAnswerDetail(q,text),text).toBe(false);
  for(const [q,text] of [
    ["who sat beside my sister in the picture","My sister stood by the gate and Sara sat beside my aunt."],
    ["who stood beside me at graduation","Someone stood beside me at graduation."],
    ["which hotel did i visit during the fair","I visited a hotel during the fair. My brother Rui came too."],
    ["what kind of food did i eat at work","I was eating food at work."],
    ["which poem did i recite after lunch","I recited a poem after lunch. I met a dog called Muffin."],
  ]) expect(missingAnswerDetail(q,text),text).toBe(true);
});

test("a fronted setting must still belong to the exact counted action",async()=>{
  for(const [question,answer,competitor,others] of [
    ["How many ceramic bowls did I buy at the island market?",
      "At the island market, I bought four ceramic bowls.","I bought seven ceramic bowls at the island market.",
      ["At the island market I sold four ceramic bowls.","At the island market we bought four ceramic bowls.",
       "At the covered market I bought four ceramic bowls.","At the island market I bought four ceramic plates."]],
    ["How many spoons did we have in the picnic basket?",
      "In the picnic basket we had twelve spoons.","In the picnic basket we had six spoons.",
      ["In the picnic basket I had six spoons.","In the basket we had six spoons.","We thought we had eight spoons in the picnic basket."]],
    ["How many prints did I sell during the open day at my sister's new pottery studio?",
      "During the open day at my sister's new pottery studio, I sold nine prints.",
      "I sold ten prints during the open day at my sister's new pottery studio.",
      ["During the open day at my sister's new pottery studio, I bought ten prints.",
       "I sold ten prints during the open day at my sister's old pottery studio."]],
  ] as const){
    const f=companionFixture();
    let comparisons=0;
    const read=async(expected:string[],more={})=>{
      const p=await f.recall(question,at(18),{...options,...more});
      expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],question).toEqual(expected);
      if(expected.length) expect(p.agent_context).toContain(answer);
      else expect(p.agent_context).not.toContain(answer);
    };
    const put=(id:string,day:number,text:string)=>{
      const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
    };
    try {
      f.memory.reader={enabled:()=>true,async score(){comparisons++;return undefined;}};
      for(const [i,other]of others.entries()) put("decoy"+i,i+1,other);
      await read([]);
      put("count",6,answer);
      await read(["count"]);
      await read([],{withhold_history:true});
      await read([],{companion_details:false});
      put("other",7,competitor);
      await read([]);
      f.remove("other");
      await read(["count"]);
      f.remove("count");
      await read([]);
      expect(comparisons).toBe(0);
    } finally {f.store.close()}
  }
});
