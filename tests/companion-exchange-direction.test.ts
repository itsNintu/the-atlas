import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {requestedExchange} from "../src/companion-bindings.ts";

const settings={companion_details:true,unverified_speaker:false};
const cases=[
  ["a lesson",
    "How did Doreen teach me to control the wind on our sailboat?",
    "I showed Doreen how to steer the sailboat. My instructor taught me how to steer at lunch.",
    "Doreen showed me how to trim the sailboat in strong wind. I could do it without help by dusk."],
  ["a gift I received",
    "How did Ellis get that shine on the badge he gave me?",
    "I made a silver badge for Ellis. I polished it with lemon juice.",
    "Ellis gave me a copper badge. I could see he had buffed it to a shine with old cloth."],
  ["a gift I made",
    "What did Mara use to decorate the blanket I made her?",
    "Mara made a wool blanket for me. I still keep it on my sofa.",
    "I made a wool blanket for my daughter Mara. She stitched tiny sails along one edge."],
  ["an intended recipient",
    "What did my aunt do with the birthday card intended for my brother?",
    "I sent my brother the birthday card intended for my aunt. He passed it on.",
    "I sent my aunt a birthday card intended for my brother. She read it over lunch."],
  ["a loan",
    "What did I like about the ladder I borrowed for the spring festival?",
    "I carried my own ladder into the spring festival. I thought it was too short.",
    "The mechanic lent me a wooden ladder for the spring festival. I liked how light it was."],
];

for (const [label,query,other,target] of cases) {
  test("the direction of "+label+" survives competition and withdrawal",async()=>{
    const f=companionFixture();
    const seed=(key:string,text:string,day:number)=>{
      const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    const read=async(options={})=>{
      const packet=await f.recall(query,at(20),{...settings,...options});
      expect(packet.agent_context).not.toContain(other);
      return packet.companion?.recollections?.map(r=>[r.source.event_id,r.via])??[];
    };
    try {
      seed("reverse",other,4);
      expect(await read()).toEqual([]);
      seed("requested",target,2);
      expect(await read()).toEqual([["requested","association"]]);
      expect(await read({companion_details:false})).toEqual([]);
      expect(await read({unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"})).toEqual([]);
      expect(await read({valid_at:at(1)})).toEqual([]);
      f.remove("requested");
      expect(await read()).toEqual([]);
      expect(await read({valid_at:at(3)})).toEqual([]);
    } finally { f.store.close(); }
  });
}

test("a different gift, a quoted exchange or two equally plausible gifts cannot settle a tie",async()=>{
  const f=companionFixture();
  const read=async()=>{
    const packet=await f.recall("What did Mara use to decorate the blanket I made her?",at(25),settings);
    return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
  };
  try {
    const add=(text:string,day:number)=>{
      const {decision,e}=f.seed("gift"+day,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    add("Mara made a wool blanket for me. I keep it on the sofa.",1);
    add("I gave Mara a book and made a blanket for my sister.",2);
    add("I made a blanket for Mara's dog. I stitched little paws on it.",3);
    add("I saw Mara wearing a blanket. The shop sign read 'I made a blanket for Mara.'",4);
    add("I made Mara a blanket fort. She decorated it with lights.",7);
    add("I gave Mara a blanket pattern. She copied it for a friend.",8);
    expect(await read()).toEqual([]);
    add("I made Mara a yellow blanket. She stitched blue stars on it.",5);
    expect(await read()).toEqual(["gift5"]);
    add("I made Mara a green blanket. She embroidered a forest on it.",6);
    expect(await read()).toEqual([]);
  } finally { f.store.close(); }
});

test("an unrelated 'for' clause cannot identify the intended recipient of a message",()=>{
  const roles=["uncle","brother"];
  const ambiguous="what name did my uncle use for my brother in the card that was supposed to go to him";
  expect(requestedExchange(ambiguous,new Set(),roles)).toBeUndefined();
  const explicit="what did my uncle read in the card that was supposed to go to my brother";
  const classify=requestedExchange(explicit,new Set(),roles);
  expect(classify?.(["i sent him a card meant for my brother"])).toBe("requested");
  expect(classify?.(["i sent him a card meant for my uncle"])).toBe("opposite");
});
