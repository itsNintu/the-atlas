import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import variations from "../scripts/fixtures/companion-retellings.json";
import {passages,tests} from "../scripts/fixtures/companion-neighbor-questions.ts";

const settings={unverified_speaker:false,companion_details:true};

test("a retelling can use new wording without changing the person, qualifier or direction",async()=>{
  let total=0;
  for (const item of passages) {
    const variant=variations.find(v=>v.id===item.id)!;
    const query=tests.find(t=>t.id===item.id+".direct")!.query;
    const replacements=[variant.identity,variant.qualifier,...("direction" in variant && variant.direction?[variant.direction]:[])];
    const texts=[item.text,variant.retold,...replacements.map(([a,b])=>item.text.replace(a,b))];
    for (const [index,text] of texts.entries()) {
      const f=companionFixture();
      try {
        const {id}=f.seed(item.id,at(item.day),text,{predicate:"personal_moment"});
        const {agent_context="",...response}=await f.recall(query,at(30),settings);
        const rows=response.companion?.recollections??[];
        expect(rows.map(r=>r.source.memory_id),text).toEqual(index<2?[id]:[]);
        expect(agent_context.includes(JSON.stringify(text)),query).toBe(index<2);
        expect(JSON.stringify(response).toLowerCase()).not.toContain(item.marker);
        if (index===1 && item.id.startsWith("crossing")) expect(rows[0].via).toBe("association");
        total++;
      } finally { f.store.close(); }
    }
  }
  expect(total).toBe(66);
},15_000);

test("a travel association requires the same journey, a named place and a matching ticket",async()=>{
  const query="What do you remember about my first night train to Wolf Point?";
  const trip="The first time I rode overnight to Wolf Point, I couldn't stop smiling.";
  const ticket="I pinned the train ticket next to my map of Montana.";
  for(const [line,related] of [
    [trip+" "+ticket,true],
    [trip+" I borrowed my friend's train ticket for a drawing.",false],
    [trip+" I borrowed her train ticket for a drawing.",false],
    [trip+" I never had the train ticket.",false],
    [trip+" The train ticket from a different trip was hard to find.",false],
    [trip+" The first train ticket was a prop for my photos.",false],
    [trip+" "+ticket.replace("train","bus"),false],
    [trip.replace("rode","flew")+" "+ticket,false],
    [trip.replace("I rode","my cousin rode")+" "+ticket,false],
    [trip.replace("Wolf Point","Wolf Bay")+" "+ticket,false],
    [trip.replace("first","third")+" "+ticket,false],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("journey",at(1),line,{predicate:"personal_moment"});
      const p=await f.recall(query,at(2),settings);
      expect(p.companion?.recollections?.[0]?.via,line).toBe(related?"association":undefined);
    } finally { f.store.close(); }
  }
});
