import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {at,companionFixture} from "./companion-fixture.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {simultaneous} from "../src/companion-event-actions.ts";

test("a journey has a direction and sometimes an origin",()=>{
  const q="What did I buy on the way home from the studio?";
  for (const text of [
    "I bought a fountain pen on my way home from the studio.",
    "On the way home from the studio I spent ten dollars on a pen.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for (const text of [
    "I bought a lamp on the way to the studio from home.",
    "I bought a lamp on the way home from the bank. I was at the studio later.",
    "I walked home from the studio. I bought a lamp on the way to the park.",
    "I was on the way home from the studio. I bought a lamp at work the next day.",
    "On the way home from the studio I browsed. I bought a lamp on the way home from the bank.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});

test("the direction of travel can qualify a separate venue",()=>{
  const check=simultaneous("on our way into the valley");
  expect(check(["on the way into the valley we bought a map at the gate"],0,"a map at the gate")).toBe(true);
  expect(check(["we bought a map at the gate on our way out of the valley"],0,"a map at the gate on our way out of the valley")).toBe(false);
  expect(check(["we bought a map at the gate on our way into the canyon"],0)).toBe(false);
});

test("preparations for an occasion do not put a handoff at the event",()=>{
  const q="To whom did I pass the baton on race day?";
  expect(passageRelevant(q,"At race day I passed the baton to Lee.")).toBe(true);
  expect(passageRelevant(q,"I passed the baton to Lee on race day.")).toBe(true);
  for (const text of [
    "We practiced for race day and I passed the baton to Mia.",
    "When we rehearsed for race day I passed the baton to Mia.",
    "I passed the baton to Mia before race day.",
    "It was race day. I passed the baton to Mia the day after race day.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});

test("a time marker stays attached even when an article is omitted",()=>{
  const check=simultaneous("during the intermission");
  expect(check(["we bought a snack during intermission at the theater"],0,"a snack during intermission at the theater")).toBe(true);
  expect(check(["we bought a snack after intermission at the theater"],0,"a snack after intermission at the theater")).toBe(false);
  expect(check(["we bought a snack during the play after intermission"],0,"a snack during the play after intermission")).toBe(false);
});

test("an uncertain report cannot claim the action, even in the past tense",()=>{
  const q="What did I buy at the station?";
  for (const text of [
    "I finally bought a newspaper at the station.",
    "I told Jo I bought a newspaper at the station.",
    "I nearly missed my train. I bought a newspaper at the station.",
  ]) expect(passageRelevant(q,text),text).toBe(true);
  for (const text of [
    "I nearly bought a newspaper at the station.",
    "I supposedly bought a newspaper at the station.",
    "I denied that I bought a newspaper at the station.",
    "He falsely claimed I bought a newspaper at the station.",
    "There was a rumour that I bought a newspaper at the station.",
  ]) expect(passageRelevant(q,text),text).toBe(false);
});

test("a purchase keeps its calendar marker across coordinated actions",()=>{
  const query="What did I buy in March?";
  for (const text of [
    "I bought a book in early March.",
    "In March I visited the market and bought a hat.",
    "I browsed in June and bought a book in March.",
    "I bought paper and pens in March and went dancing in April.",
    "I bought a book on March 15.",
    "I bought a hat on 15 March.",
    "I bought a ticket at the fair. It was in March.",
    "In March, Rosa sold me a hat.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I bought a lamp in June. I went dancing in March.",
    "I bought a lamp in June and went dancing in March.",
    "I bought a lamp and I went dancing in March.",
    "In March I browsed and bought a lamp in June.",
    "I bought a lamp in March Lane.",
    "I bought a lamp before March.",
    "I bought a lamp for March.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
  const year="What did we buy in April 2022?";
  expect(passageRelevant(year,"In April 2022 we purchased a rug.")).toBe(true);
  expect(passageRelevant(year,"We bought a rug in April 2023. We moved in April 2022.")).toBe(false);
  const season="What did we buy in the fall?";
  expect(passageRelevant(season,"We bought a rug in autumn.")).toBe(true);
  expect(passageRelevant(season,"We bought a rug at the fall fair in winter.")).toBe(false);
});

test("a change and its opposite can share a subject and place",()=>{
  const query="What did I buy when the power went out?";
  for (const text of [
    "I bought a torch when the power went out.",
    "While the power was out, I bought a torch.",
    "I bought a torch just as the power went out.",
    "I bought a torch after lunch when the power suddenly went out.",
    "When the power went out I bought a lamp after lunch.",
    "The power went out while I bought a lamp.",
  ]) expect(passageRelevant(query,text),text).toBe(true);
  for (const text of [
    "I bought a lamp while the power was still on.",
    "I bought a lamp when the power came back on.",
    "I bought a lamp before the power went out.",
    "I bought a lamp after the power went out.",
    "I bought a lamp and lit it when the power went out.",
    "I bought a lamp while the power was still on. I lit it when the power went out.",
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

for (const [query,answer,other] of [
  ["What did I buy at the flea market in March?",
    "In March I bought a stone bowl at the flea market.",
    "I bought a lamp at the flea market in June. I went dancing in March."],
  ["What did we purchase at the gallery last summer?",
    "Last summer we bought an oil painting at the gallery.",
    "We bought a sketch at the gallery last winter. I went fishing last summer."],
  ["What did I buy at the station in 2020?",
    "I bought a ticket at the station in 2020.",
    "I bought bread at the station in 2021. I went dancing in 2020."],
  ["What did I buy at the flea market when the power went out?",
    "I bought a candle at the flea market when the power went out.",
    "I bought a lamp at the flea market while the power was still on."],
  ["What did I buy at the market when the rain started?",
    "When the rain started I bought a wool hat at the market.",
    "I bought a raincoat at the market when the rain stopped."],
]) test("do not substitute a different occasion after deletion for "+query,async()=>{
  const f=companionFixture();
  try {
    const add=(id:string,text:string,day:number)=>{
      const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e),text).toBe(true);
    };
    const check=async(found:boolean)=>{
      for (const reader of [false,true]) {
        const offered:string[]=[];
        f.memory.reader=reader?{enabled:()=>true,async score(request){
          offered.push(...request.texts);
          return request.texts.map(t=>t===other?30:18);
        }}:undefined;
        const packet=await f.recall(query,at(12),{valid_at:undefined,unverified_speaker:false,
          companion_details:true,token_budget:220});
        expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(found?["answer"]:[]);
        expect(packet.agent_context!.includes(answer)).toBe(found);
        expect(packet.agent_context).not.toContain(other);
        expect(offered).not.toContain(other);
        if (!found) expect(offered).not.toContain(answer);
      }
    };
    add("answer",answer,3);
    await check(true);
    add("other",other,7);
    await check(true);
    f.remove("answer");
    await check(false);
    f.remove("other");
    await check(false);
  } finally { f.store.close() }
});
