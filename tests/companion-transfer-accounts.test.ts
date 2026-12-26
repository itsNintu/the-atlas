import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};
const transfers=[
  ["Who did I give the brass lantern to?","I gave Jo that brass lantern.",
    "The brass lantern was given to Chris by my brother.",
    "I never packed, wrapped and gave the brass lantern to Chris.",
    "I packed a brass lantern, then gave a brass lantern cover to Chris."],
  ["Who did I send the brass lantern to?","Jo was the one I sent the brass lantern to.",
    "My brother put the brass lantern in the mail to Chris.",
    "I kept the brass lantern and put a letter in the post to Chris.",
    "I held the brass lantern. Chris received the letter I sent him."],
  ["Who did I hand the atlas to?","I handed the atlas to Jo.",
    "I went to the park on Tuesday. I handed him the atlas.",
    "Marie was leaving. I handed her the dictionary."],
  ["Who did I give my compass to at the fair?","I gave my compass to Jo at the fair.",
    "Ali received my compass from me before the fair.",
    "I arrived at the fair. I presented Ali with my compass at the shop."],
] as const;

for (const [query,answer,...others] of transfers) {
  test("only the matching transfer identifies the recipient for "+query,async()=>{
    for (const other of others) for (const answerFirst of [true,false]) {
      const f=companionFixture();
      try {
        const add=(right:boolean,day:number)=>{
          const text=right?answer:other;
          const {decision,e}=f.seed(right?"answer":"other",at(day),text,{predicate:"personal_moment"});
          expect(companionEpisodeAllowed(decision,e),text).toBe(true);
        };
        const check=async(hit:boolean)=>{
          const offered:string[]=[];
          for (const reader of [false,true]) {
            if (reader) f.memory.reader={enabled:()=>true,async score(r){
              offered.push(...r.texts);
              return r.texts.map(s=>s===answer?12:30);
            }};
            const p=await f.recall(query,at(20),owner);
            expect(p.companion?.recollections?.map(r=>r.source.event_id)??[],other).toEqual(hit?["answer"]:[]);
            expect(p.agent_context!.includes(answer),other).toBe(hit);
            expect(p.agent_context).not.toContain(other);
          }
          f.memory.reader=undefined;
          expect(offered,other).not.toContain(other);
        };
        add(answerFirst,3);
        await check(answerFirst);
        add(!answerFirst,5);
        await check(true);
        f.remove("answer");
        await check(false);
      } finally {f.store.close()}
    }
  });
}
