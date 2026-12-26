import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const options={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};
const cases=[
  ["Who brought my sketchbook back when I left it on the ferry?",
    "I left my sketchbook on the ferry and a ticket inspector brought it back to my door.",
    "I left my sketchbook on the ferry. My neighbor brought it back.",
    "I left my sketchbook on the ferry and my neighbor found it.",
    "I left my sketchbook on the ferry and a passenger brought my suitcase back.",
    "I left my sketchbook in a taxi and a driver brought it back on the ferry."],
  ["Who gave our goggles back after we dropped them at the pool?",
    "We dropped our goggles at the pool and a lifeguard gave them back to us.",
    "We dropped our goggles at the pool and Ash gave our goggles back.",
    "We dropped our goggles at the pool and a lifeguard gave them away.",
    "We lost our goggles at the pool and a volunteer gave them back.",
    "We dropped our goggles at the pool and a lifeguard gave it back."],
  ["Who picked up my scarf when I dropped it on the platform?",
    "I dropped my scarf on the platform, and Inés picked it up.",
    "I dropped my scarf on the platform and a passenger picked up my scarf.",
    "I dropped my scarf on the platform and an inspector picked it apart.",
    "I dropped my scarf and an inspector picked it up on the platform.",
    "I dropped my scarf on the platform and someone picked it up."],
  ["Who fixed my glasses when I broke them in the gym?",
    "When I broke my glasses in the gym, my sister fixed them.",
    "My father fixed my glasses when I broke them in the gym.",
    "I broke my glasses in the gym. I had them fixed.",
    "I broke my glasses case in the gym and a volunteer fixed it.",
    "When I broke my glasses in the gym, a volunteer fixed her glasses."],
] as const;

for (const [query,first,second,...alternatives] of cases) {
  test("keep the actor, antecedent and setting together for "+query,async()=>{
    const f=companionFixture();
    try {
      const seed=(id:string,text:string,day:number)=>{
        const {e,decision}=f.seed(id,at(day),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      };
      const read=async(expected:string[]=[],extra={})=>{
        const p=await f.recall(query,at(18),{...options,...extra});
        expect(p.companion?.recollections?.map(x=>x.source.event_id)??[]).toEqual(expected);
        const text=p.agent_context??"";
        expect(text.includes(first)).toBe(expected.includes("first"));
        expect(text.includes(second)).toBe(expected.includes("second"));
        for (const other of alternatives) expect(text).not.toContain(other);
        expect(memoryTokens(text)).toBe(p.tokens_used);
      };
      const check=async(expected:string[]=[],allowed:string[]=[])=>{
        await read(expected);
        const offered:string[]=[];
        f.memory.reader={enabled:()=>true,async score(req){
          offered.push(...req.texts);
          return req.texts.map(()=>30);
        }};
        await read(expected);
        f.memory.reader=undefined;
        for (const text of offered) expect(allowed).toContain(text);
      };
      alternatives.forEach((text,i)=>seed("other"+i,text,8+i));
      await check();
      seed("first",first,3);
      await check(["first"],[first]);
      await read([],{companion_details:false});
      await read([],{withhold_history:true});
      await read([],{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      await read([],{token_budget:1});
      seed("second",second,4);
      await check([],[first,second]);
      f.remove("first");
      await check(["second"],[second]);
      f.remove("second");
      await check();
    } finally {f.store.close();}
  });
}

test("a pronoun cannot borrow an item, an answer or a voice from an unrelated clause",()=>{
  const question=cases[0][0];
  for (const story of [
    "I left my sketchbook and my camera on the ferry and a guard brought it back.",
    "I left my sketchbook on the ferry and dropped a purse and Ana brought it back.",
    "I left my sketchbook on the ferry and a guard brought it to a desk and went back.",
    "My friend left my sketchbook on the ferry and Ana brought it back.",
    "I left her sketchbook on the ferry and Ana brought it back.",
    "I left my sketchbook on the ferry and a stranger brought it back.",
    "I left my sketchbook on the ferry and they brought it back.",
    "I left my sketchbook on the ferry and the train brought it back.",
    "I left my sketchbook on the ferry and a guard said Ben brought it back.",
    "I left my sketchbook on the ferry and maybe Ana brought it back.",
    "I left my sketchbook on the ferry and Ana brought it back. I was mistaken.",
    "My sister said, “I left my sketchbook on the ferry and Ana brought it back.”",
    "In my script I left my sketchbook on the ferry and Ana brought it back.",
  ]) expect(passageRelevant(question,story),story).toBe(false);
});
