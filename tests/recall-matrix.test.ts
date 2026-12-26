import {test,expect} from "bun:test";
import {matrix,recallMatrix} from "./recall-matrix.ts";
import {memoryTokens} from "../src/memory.ts";

test("authorized evidence stays specific across ordinary questions, tentative plans, conflict, episodes and near misses",async()=>{
  const {f,run}=await recallMatrix();
  try{
    const missing:any[]=[],unrelated:any[]=[];
    for(const [index,item] of matrix.entries()){
      const {packet,selected,rows}=await run(item);
      expect(packet.tokens_used).toBeLessThanOrEqual(700);
      expect(memoryTokens(packet.context)).toBe(packet.tokens_used);
      for(const [n,row] of rows.entries()){
        expect(row.source).toMatchObject({client:"hermes",speaker:"alex",role:"user",revision:1});
        if(selected[n]==="tentative"){
          expect(row.kind).toBe("hypothesis");
          expect(row.fact).toContain("tentative");
          expect(row.confidence).toBeCloseTo(.42);
        }
        if(selected[n]==="demo")expect(row.fact).toContain("episode reported");
        if(["atrium","terrace"].includes(selected[n]))expect(row.conflict).toBe(true);
      }
      const absent=item.want.filter(key=>!selected.includes(key));
      const noise=selected.filter(key=>!item.want.includes(key));
      if(absent.length)missing.push([index,absent]);
      if(noise.length)unrelated.push([index,noise]);
      expect(selected).not.toContain("private");
    }
    expect({missing,unrelated}).toEqual({missing:[],unrelated:[]});
  }finally{f.close()}
},12000);

test("explicit question slots accept grounded predicates, synonyms, numeric values and typed relationships",async()=>{
  const {lab,at}=await import("./connect-lab.ts");
  const f=await lab(),a=await f.bind("hermes"),b=await f.bind("portable");
  const corpus=[
    ["Birch notebook","unit_price","six credits","How much does the Birch notebook cost?"],
    ["Acorn lecture","scheduled_for","09:30 UTC","What time does the Acorn lecture start?"],
    ["Shell Works","founder","Tenzin","Who founded Shell Works?"],
    ["Arun","based_in","Busan","Where does Arun live?"],
    ["Cypress project","typography","Junco Sans","Which font does the Cypress project use?"],
    ["Cedar training","paid_by","Jules","Who paid for the Cedar training?"],
    ["Cyclone press","belongs_to","Zara","Who owns the Cyclone press?"],
    ["Autumn postcards","shade","ochre","What color are the Autumn postcards?"],
    ["Oriole laboratory","managed_by","Sawyer","Who leads the Oriole laboratory?"],
    ["Canopy history","author","Ari","Who wrote Canopy history?"],
    ["Lakewood print","purchased_from","Regent Market","Where did I buy the Lakewood print?"],
    ["Holly delivery","usual_day","Monday","Which day is the Holly delivery?"],
  ];
  try{
    for(const [subject,predicate,object] of corpus){
      const text=subject+" "+predicate.replaceAll("_"," ")+" "+object+".";
      f.decisions.set(text,{subject,predicate,object});
      a.client.capture({producer:"owner_input",session:"grounded",source:subject,occurred_at:at,visibility:"shared",text});
    }
    expect(await a.client.box.flush()).toBe(corpus.length);
    await f.drain();
    const missing:string[]=[];
    for(const [subject,,object,query] of corpus){
      const answer=await b.client.packet({session:"reader",turn:subject,query});
      if(!answer.context.includes(object)||answer.count!==1)missing.push(subject);
    }
    expect(missing).toEqual([]);
  }finally{f.close()}
});
