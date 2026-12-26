import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";

const owner={companion_details:true,unverified_speaker:false};
type Fixture=ReturnType<typeof companionFixture>;
function add(f:Fixture,id:string,day:number,passage:string) {
  const {e,decision}=f.seed(id,at(day,10),passage,{predicate:"personal_moment"});
  expect(companionEpisodeAllowed(decision,e),passage).toBe(true);
}

const relative=[
  // The same word can refer to different periods and different words
  // can refer to the same period. Keep both dates independent.
  ["today",20,"today",20,"today",19],
  ["yesterday",20,"today",19,"today",20],
  ["yesterday",20,"yesterday",20,"yesterday",19],
  ["last week",20,"this week",18,"this week",19],
  ["this week",20,"this week",19,"this week",18],
  ["last month",33,"this month",31,"this month",32],
  ["this month",33,"this month",32,"this month",31],
  ["last year",2,"this year",0,"this year",1],
] as const;
test("explicit relative dates are compared at the two utterances across UTC boundaries",async()=>{
  for (const [asked,readDay,right,r,wrong,w] of relative) {
    const f=companionFixture();
    const query="Where did I leave my violin case "+asked+"?";
    const read=async()=> (await f.recall(query,at(readDay,14),owner)).companion?.recollections?.map(x=>x.source.event_id)??[];
    try {
      add(f,"other",w,"I left my violin case behind the curtain "+wrong+".");
      expect(await read(),query).toEqual([]);
      add(f,"target",r,"I left my violin case at the ticket desk "+right+".");
      expect(await read(),query).toEqual(["target"]);
      f.remove("target");
      expect(await read(),query).toEqual([]);
    } finally {f.store.close();}
  }
});

const contrasts=[
  ["on monday","on Monday","on Tuesday"],
  ["on friday","on Friday","before Friday"],
  ["after monday","after Monday","on Monday"],
  ["on a weekday","on Thursday","on Sunday"],
  ["over the weekend","on Saturday","on Wednesday"],
  ["in the evening","in the evening","in the morning"],
  ["at the previous festival","at the previous festival","at the current festival"],
  ["after the rehearsal","after the rehearsal","during the rehearsal"],
  ["during the festival","during the festival","before the festival"],
  ["before the choir concert","before the choir concert","before the choir rehearsal"],
  ["after I left the theater","after I left the theater","after I left the workshop"],
  ["before I entered the theater","before I entered the theater","before I left the theater"],
];
test("a conflicting incident stays out of default recall and local comparison after withdrawal",async()=>{
  let reviewed=0;
  for (const [asked,right,wrong] of contrasts) {
    const f=companionFixture(), calls:ReadRequest[]=[];
    const query="What did I buy at the auction "+asked+"?";
    const other="I bought a red lamp at the auction "+wrong+".";
    const read=async()=>{
      const packet=await f.recall(query,at(20),{...owner,valid_at:undefined});
      expect(packet.agent_context).not.toContain(other);
      expect(calls.flatMap(r=>r.texts)).not.toContain(other);
      return packet.companion?.recollections?.map(x=>x.source.event_id)??[];
    };
    try {
      add(f,"other",9,other);
      expect(await read(),query).toEqual([]);
      add(f,"right",8,"I bought a blue bowl at the auction "+right+".");
      expect(await read(),query).toEqual(["right"]);
      f.memory.reader={enabled:()=>true,async score(request){
        calls.push(request);
        return request.texts.map(()=>20);
      }};
      expect(await read(),query).toEqual(["right"]);
      reviewed+=calls.length;
      calls.length=0;
      f.remove("right");
      expect(await read(),query).toEqual([]);
      expect(calls).toEqual([]);
      f.memory.reader=undefined;
      expect(await read(),query).toEqual([]);
    } finally {f.store.close();}
  }
  expect(reviewed).toBeGreaterThan(0);
});

test("a reporting date or someone else's quoted date cannot date an undated event",async()=>{
  for(const source of [
    "I found a stone brooch by the bakery.",
    "I found a stone brooch by the bakery. Jo asked, “Did you work on Monday?”",
    "I found a stone brooch by the bakery on Monday or Tuesday.",
  ]) {
    const f=companionFixture();
    try {
      add(f,"source",19,source);
      const read=async(query:string,options={})=>
        (await f.recall(query,at(20),{...owner,...options})).companion?.recollections?.map(x=>x.source.event_id)??[];
      expect(await read("What did I find by the bakery yesterday?")).toEqual([]);
      expect(await read("What did I find by the bakery on monday?")).toEqual([]);
      expect(await read("What did I find by the bakery?")).toEqual(["source"]);
      expect(await read("What did I find by the bakery?",{companion_details:false})).toEqual([]);
      expect(await read("What did I find by the bakery?",{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"})).toEqual([]);
    } finally {f.store.close();}
  }
});

test("a different action cannot provide the day or order of the requested one",async()=>{
  for(const [asked,passage] of [
    ["on monday","I sold a spare radio at the market. My brother came back on Monday."],
    ["on monday","I sold a spare radio at the market, not on Monday."],
    ["in the evening","I sold a spare radio at the market in the morning. We went home in the evening."],
    ["today","I sold a spare radio at the market. I wrote about it today."],
    ["after the parade","I sold a spare radio at the market during the parade. I packed up after the parade."],
    ["before I left the square","I sold a spare radio at the market before she left the square."],
  ]) {
    const f=companionFixture();
    try {
      add(f,"unrelated",19,passage);
      const query="What did I sell at the market "+asked+"?";
      const packet=await f.recall(query,at(19,15),owner);
      expect(packet.agent_context,query).not.toContain(passage);
      expect(packet.companion?.recollections??[],query).toEqual([]);
    } finally {f.store.close();}
  }
});

test("a direct opening or date clarification can still frame a personal action",async()=>{
  for (const passage of [
    "On Monday I walked down to the market. I sold a spare radio at the market.",
    "I sold a spare radio at the market. It was on Monday.",
    "Monday was my shift at the market. I sold a spare radio at the market.",
  ]) {
    const f=companionFixture();
    try {
      add(f,"answer",10,passage);
      const packet=await f.recall("What did I sell at the market on Monday?",at(20),owner);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id),passage).toEqual(["answer"]);
    } finally {f.store.close();}
  }
});

test("a calendar group at the end of a location question cannot replace the named possession", async()=>{
  for (const [asked,day,other] of [
    ["over the weekend","Saturday","Tuesday"],
    ["on the weekend","Sunday","Wednesday"],
    ["at the weekend","Saturday","Friday"],
    ["during the weekend","Sunday","Thursday"],
    ["on a weekday","Monday","Saturday"],
  ]) {
    const f=companionFixture();
    const question="Where did I leave my violin case "+asked+"?";
    const read=async()=> (await f.recall(question,at(20),owner)).companion?.recollections?.map(x=>x.source.event_id)??[];
    try {
      add(f,"other",4,"I left my violin case at the parcel counter on "+other+".");
      add(f,"other-item",5,"I left my passport at the airport on "+day+".");
      expect(await read(),asked).toEqual([]);
      add(f,"target",3,"I left my violin case at the ticket desk on "+day+".");
      expect(await read(),asked).toEqual(["target"]);
      f.remove("target");
      expect(await read(),asked).toEqual([]);
    } finally { f.store.close(); }
  }
});
