import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { at, companionFixture } from "./companion-fixture.ts";

const options={companion_details:true,unverified_speaker:false};
const cases=[
  ["a role and an action",
    "What did the cabin attendant hand me before our return flight from Lisbon?",
    "The cabin attendant handed me a blanket before our return flight from Lisbon.",
    "I packed my bag before our return flight from Lisbon. I was tired.",
    "I dropped my suitcase before our return flight from Zurich."],
  ["a repeated setting",
    "What was painted on my mailbox during the street festival?",
    "During the street festival I painted a sun on my mailbox.",
    "I opened my mailbox during the street festival and found a leaflet.",
    "I checked my mailbox during the art festival. I found a ticket.",
    "I handed out flyers for the street festival on the corner of the street."],
  ["an action by a named participant",
    "What was Amari carrying when we boarded the ferry to Norway?",
    "Amari was carrying a model plane when we boarded the ferry to Norway.",
    "I sat next to Amari when we boarded the ferry to Norway. I watched the waves.",
    "I saw Amari carrying some magazines when we boarded the ferry to Denmark.",
    "I got seasick when we boarded the ferry to Ireland."],
  ["an earlier promise",
    "What had I promised to collect before we set off for the skating rink?",
    "I promised to collect the team badges before we set off for the skating rink.",
    "I had lunch before we set off for the skating rink. I ate a sandwich.",
    "I rented a pair of skates at the skating rink."],
  ["an object of a task",
    "What did Rico use to build the tower on my outdoor railway?",
    "Rico used a stack of tins to build the tower on my outdoor railway. I painted the top.",
    "I took Rico to play with my outdoor railway. He brought a bag of model trees.",
    "I built a tower with Rico in my study for our indoor railway."],
  ["a direct object",
    "What did my brother build a bench from for the neighborhood cleanup?",
    "My brother built a bench from old railway ties for the neighborhood cleanup. I helped him move it.",
    "I went to the neighborhood cleanup with my brother. He brought a large truck.",
    "I took my brother to the neighborhood garage sale."],
  ["a quotation in a different voice",
    "What stone did I carve in the workshop during my visit to Porto?",
    "I carved a piece of marble in the workshop during my visit to Porto.",
    "I visited the workshop during my visit to Porto. The card said “I carved a stone for the fountain.”",
    "I carved a stone during a workshop on my visit to Madrid.",
    "I saw a workshop on my visit to Italy."],
];

for (const [label,question,target,...others] of cases) {
  test("personal questions need evidence of "+label,async()=>{
    const f=companionFixture();
    const seed=(key:string,text:string,day:number)=>{
      const {decision,e}=f.seed(key,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
    };
    const read=async()=>{
      const packet=await f.recall(question,at(10),options);
      for (const other of others) expect(packet.agent_context).not.toContain(other);
      return packet.companion?.recollections?.map(r=>r.source.event_id)??[];
    };
    try {
      others.forEach((text,i)=>seed("other-"+i,text,i+1));
      expect(await read()).toEqual([]);
      seed("target",target,6);
      expect(await read()).toEqual(["target"]);
      f.remove("target");
      expect(await read()).toEqual([]);
    } finally { f.store.close(); }
  });
}

for (const [noun,verb,detail] of [
  ["dessert","bake","baked a pear tart"],
  ["song","write","wrote a lullaby"],
  ["souvenir","choose","chose a necklace"],
  ["costume","choose to wear","chose a cape"],
]) {
  test("a competing infinitive does not displace "+verb+" in the past tense",async()=>{
    const f=companionFixture();
    try {
      const tell=(key:string,text:string,day:number)=>f.seed(key,at(day),text,{predicate:"personal_moment"});
      tell("plan","I planned to "+verb+" on the deck during the morning cruise. I loved the view.",1);
      tell("meal","I enjoyed the evening cruise. I had a cup of coffee.",2);
      tell("event","On the deck during the evening cruise I "+detail+". I was delighted.",3);
      const packet=await f.recall("What "+noun+" did I "+verb+" on the deck during the evening cruise?",at(10),options);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id)).toEqual(["event"]);
    } finally { f.store.close(); }
  });
}
