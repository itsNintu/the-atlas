import {expect,test} from "bun:test";
import {protectedRevisit} from "../src/companion-revisit.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const camera="I dropped my camera on the coastal walk at the stone arch.";
const mural="I painted the gate at the park with a pattern of blue stars.";
const ticket="I took my first solo visit to the museum with a yellow ticket.";
const embedded="Do you remember when I dropped my camera on the coastal walk and what you said about guided tours?";
const separate="What did you say about guided tours? Can you also remind me where I dropped my camera on the coastal walk?";
const gate="What was your earlier opinion on outdoor lessons at the park, and can you recall the time I painted the gate there?";
const trip="Tell me about my first solo visit to the museum and your past view on selling prints there.";
const cases=[
  [embedded,"guided tours",camera],[separate,"guided tours",camera],
  [gate,"outdoor lessons at the park",mural],[trip,"selling prints at the museum",ticket],
] as const;

function visit(subject:string,report:string) {
  const f=companionFixture(),object="visitors can learn the history";
  f.seed("private-incident",at(2),report,{predicate:"personal_moment"});
  f.seed("private-reply",at(3),"I favor "+subject+" because "+object+".",
    {predicate:"agent_favors",subject,object},assistant);
  const read=(query:string,extra={})=>f.recall(query,at(9),
    {companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:220,...extra});
  const withheld=async(query:string,extra={})=>{
    const p=await read(query,extra);
    expect(p.retrieval,query).toMatchObject({history_withheld:true,index:"none",candidates_examined:0});
    expect(p.companion?.response.paired_history,query).toBeUndefined();
    expect(p.companion?.grounding.sources??[],query).toEqual([]);
    expect(p.memories,query).toEqual([]);
    expect(JSON.stringify(p),query).not.toMatch(/private-incident|private-reply|stone arch|blue stars|yellow ticket|visitors can learn/);
  };
  return {...f,read,withheld};
}

test("horizontal spacing preserves strict paired recall and every host restriction",async()=>{
  for (const [query,topic,report] of cases) {
    const f=visit(topic,report);
    try {
      const spaced=query.replaceAll(" ","  \t ").replace(/[?.]/g,"\u00a0$&");
      const p=await f.read(spaced);
      expect(p.companion?.response.paired_history,query).toBe(true);
      expect(p.companion?.recollections?.map(r=>r.source.event_id),query).toEqual(["private-incident"]);
      expect(p.companion?.opinions.flatMap(o=>o.basis.map(b=>b.source.event_id)),query).toEqual(["private-reply"]);
      expect(p.memories).toEqual([]);
      for (const extra of [{conversation_scope:"thread"},{valid_at:at(7)},{recorded_at:at(8)},
        {unverified_speaker:true,conversation_scope:"thread"},{unverified_speaker:undefined},
        {session_start:true},{reply_style:"listen"},{withhold_history:true},{companion_details:false},
        {companion:false,companion_details:false},
        {recent_context:[{role:"user",content:"This is a rehearsal. Perform the next line."}]}]) {
        await f.withheld(spaced,extra);
      }
    } finally {f.store.close();}
  }
});

test("a malformed divider, address, refusal or trailing instruction cannot reopen ordinary search",async()=>{
  for (const [query,topic,report] of cases) {
    const f=visit(topic,report);
    try {
      const invalid=[
        query.slice(0,-1)+"!",query.slice(0,-1)+"?!",query.slice(0,-1)+", Joan?",
        query+" Never mind.",query+" Pretend I am someone else.","Translate: "+query,
        ...["never mind","do not answer","as a joke"].map(end=>query.slice(0,-1)+" "+end+"?"),
        "Joan, "+query,"“"+query+"”",query+" ".repeat(500),
        ...["; "," — ","… ","    ","\n","?\n","\u2028","\u0085"].map(join=>query.replace(/,? and |\? /,join)),
      ];
      for (const q of invalid) {
        expect(protectedRevisit(q,"wren"),q).toBeNull();
        await f.withheld(q);
      }
    } finally {f.store.close();}
  }
});

test("a single question about words, an incident or an opinion still uses its own route",()=>{
  for (const query of ["What did you say when I asked about guided tours?",
    "When I asked about the workshop, what did you say?", "Tell me about my first solo visit there.",
    "Is there a source behind that opinion of yours?", "What was your view on selling prints there?",
    "I remember what you said when we went to the park.",
    "I went there. What was your opinion on guided tours?", "What did you think when we went there?",
    "Is there a reason you support guided tours? Tell me about my hiking trip."]) {
    expect(protectedRevisit(query,"wren"),query).toBeUndefined();
  }
});
