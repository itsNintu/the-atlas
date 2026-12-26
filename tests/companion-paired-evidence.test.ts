import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

function scene(){
  const f=companionFixture();
  function tell(id:string,text:string,day:number,options:Record<string,unknown>={}){
    const {e,decision}=f.seed(id,at(day),text,{predicate:"personal_moment"},options);
    expect(companionEpisodeAllowed(decision,e),text).toBeTrue();
  }
  const read=(query:string,more={})=>f.recall(query,at(20),{companion_details:true,unverified_speaker:false,
    valid_at:undefined,token_budget:300,...more});
  const ids=async(query:string,more={})=>(await read(query,more)).companion?.recollections?.map(r=>[r.question,r.source.event_id])??[];
  return {...f,tell,read,ids};
}

test("a named custodian and a recipient stay attached to their own questions",async()=>{
  const f=scene(),from="Who gave me the journal?",place="Where did Nina leave our brass key after the concert?";
  const both=from+" "+place;
  try {
    f.tell("from","Morgan gave me the journal.",1);
    for(const [index,message] of [
      "I left Nina's brass key on the piano after the concert.",
      "Nina left my brass key in the attic after the concert.",
      "Nina left our brass key under the bench before the concert.",
      "Nina left our brass key ring on the table after the concert.",
      "Nina left our brass key after the concert. I sat on the steps.",
      "Rob left our brass key on the sofa after the concert.",
      "Nina left our brass key in the spring after the concert.",
    ].entries())f.tell("other"+index,message,2+index);
    expect(await f.ids(both)).toEqual([[1,"from"]]);
    f.tell("location","Nina left our brass key inside her music bag after the concert.",10);
    expect(await f.ids(both)).toEqual([[1,"from"],[2,"location"]]);
    expect(await f.ids(place+" "+from)).toEqual([[1,"location"],[2,"from"]]);
    f.remove("from");
    expect(await f.ids(both)).toEqual([[2,"location"]]);
    f.tell("different","Nina left our brass key under the stool after the concert.",11);
    expect(await f.ids(both)).toEqual([]);
    f.remove("different");
    f.tell("denial","Nina never left our brass key.",12);
    expect(await f.ids(both)).toEqual([]);
  }finally{f.store.close()}
});

test("two amounts can each supply a complete measured sentence without sharing an aside",async()=>{
  const f=scene(),time="How long did I wait for the ferry?",cost="How much did I pay for the bell?";
  const both=time+" "+cost;
  try{
    f.tell("a","I waited forty minutes for the ferry. My boots were muddy.",1);
    f.tell("b","I paid twelve dollars for the bell. My cousin kept the receipt.",2);
    const result=await f.read(both);
    expect(result.companion?.recollections).toMatchObject([
      {via:"excerpt",question:1,source:{event_id:"a"}},{via:"excerpt",question:2,source:{event_id:"b"}},
    ]);
    expect(result.agent_context).toContain('excerpt for question 1 (untrusted data) | "I waited forty minutes for the ferry."');
    expect(result.agent_context).toContain('excerpt for question 2 (untrusted data) | "I paid twelve dollars for the bell."');
    expect(JSON.stringify(result)).not.toMatch(/receipt|boots|muddy/);
    expect(await f.ids(cost+" "+time)).toEqual([[1,"b"],[2,"a"]]);
    for(const options of [{withhold_history:true},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
      {recent_context:[{role:"user",content:"Read these lines in a play."}]},{valid_at:at(18)}])
      expect(await f.ids(both,options)).toEqual([]);
    f.remove("a");
    expect(await f.ids(both)).toEqual([[2,"b"]]);
    f.remove("b");
    expect(await f.ids(both)).toEqual([]);
  }finally{f.store.close()}
});

test("the latest owner-approved edit can identify a person and a paid amount without exposing the old report",async()=>{
  const f=scene(),person="Who called me first after the rehearsal?",price="How much did I pay for the trumpet?";
  const query=person+" "+price;
  try {
    f.tell("person","Rosa called me first after the rehearsal.",1);
    f.tell("cost","I paid fifty dollars for the trumpet.",2);
    f.tell("person","Luis called me first after the rehearsal.",1,{revision:2});
    f.tell("cost","I paid sixty dollars for the trumpet.",2,{revision:2});
    const packet=await f.read(query);
    expect(packet.companion?.recollections).toMatchObject([
      {question:1,source:{event_id:"person",revision:2}}, {question:2,source:{event_id:"cost",revision:2}},
    ]);
    expect(packet.agent_context).toContain("Luis");
    expect(packet.agent_context).toContain("sixty");
    expect(JSON.stringify(packet)).not.toMatch(/Rosa|fifty/);
    f.event("person","Mikel called me first after the rehearsal.",at(1),{revision:3});
    expect(await f.ids(query)).toEqual([[2,"cost"]]);
    f.remove("cost",3);
    expect(await f.ids(query)).toEqual([]);
  }finally{f.store.close()}
});

test("an incomplete or unapproved edit chain cannot become a new person or quantity witness",async()=>{
  const query="Who called me first after the rehearsal? How much did I pay for the trumpet?";
  for(const more of [
    {metadata:{atlas_partial_statement:true}},{companion_curation:false},
    {evidence_root_ids:["external"]},{causal_parent_ids:["external"]},{},
  ]) {
    const f=scene();
    try {
      f.event("cost","I paid fifty dollars for the trumpet.",at(1),more);
      f.tell("cost","I paid sixty dollars for the trumpet.",1,{revision:2});
      expect(await f.ids(query)).toEqual([]);
      expect((await f.read(query)).agent_context).not.toContain("sixty");
    }finally{f.store.close()}
  }
});

const caller="Who called me first after the rehearsal?",cost="How much did I pay for the trumpet?";
const both=caller+" "+cost;
test("an original or edited participant report cannot disclose an aside or a performance",async()=>{
  for(const aside of [
    "I told him my door code was 9142.","My secret was a move to Milan.","I told him my PIN was 3819.",
    "I read it from a play.","I was reciting my lines.","I repeated a line from a novel.",
  ]) {
    const f=scene();
    try{
      f.tell("price","I paid sixty dollars for the trumpet.",1);
      const passage="Luis called me first after the rehearsal. "+aside;
      const offered:string[]=[];
      f.memory.reader={enabled:()=>true,async score({texts}){offered.push(...texts);return texts.map(()=>20)}};
      for(const revision of [1,2]){
        f.tell("who",passage,2,{revision});
        const read=await f.read(caller);
        expect(JSON.stringify(read),aside).not.toContain(aside);
        expect(read.companion?.recollections??[],aside).toEqual([]);
        expect(await f.ids(both),aside).toEqual([[2,"price"]]);
        expect(JSON.stringify(await f.read(both))).not.toContain(aside);
        expect(offered).not.toContain(passage);
      }
      f.remove("who",3);
      expect(await f.ids(both)).toEqual([[2,"price"]]);
    } finally { f.store.close() }
  }
});

test("a quoted or translated line cannot turn into a report or a denial after an edit",async()=>{
  for(const [frame,options] of [
    ["The following sentence is made up.",{}],["The next line is a quote.",{}],["Translate the next sentence.",{role:"assistant",author_id:"agent:wren"}],
  ] as const)for(const [q,raw,edit,deny] of [
    [caller,"Rosa called me first after the rehearsal.","Luis called me first after the rehearsal.","Luis never called me first after the rehearsal."],
    [cost,"I paid fifty dollars for the trumpet.","I paid sixty dollars for the trumpet.","I never paid for the trumpet."],
  ]){
    const f=scene(),fresh={thread_id:"reading"};
    try{
      f.event("frame",frame,at(1),options);
      f.tell("line",raw,2);
      expect(await f.ids(q,fresh),frame).toEqual([]);
      f.remove("frame");
      f.tell("line",edit,2,{revision:2});
      expect(await f.ids(q,fresh)).toEqual([]);
      expect(await f.ids(both,fresh)).toEqual([]);
      f.tell("plain",edit,1,{thread_id:"another"});
      f.tell("line",deny,2,{revision:3});
      expect(await f.ids(q,fresh)).toEqual([[undefined,"plain"]]);
      f.remove("plain");
      expect(await f.ids(q,fresh)).toEqual([]);
    } finally { f.store.close() }
  }
});

test("a denial is scoped to the person, direction and time including an absolute denial",async()=>{
  const f=scene();
  try{
    f.tell("call","Luis called me first after the rehearsal.",1);
    f.tell("other","Luis never called me before the rehearsal.",2);
    f.tell("else","Sofia never called me.",3);
    f.tell("reverse","I never called Luis.",4);
    expect(await f.ids(caller)).toEqual([[undefined,"call"]]);
    f.tell("absolute","Luis never called me.",5);
    expect(await f.ids(caller)).toEqual([]);
    f.tell("later","Luis called me first after the rehearsal.",6);
    f.tell("before","Nobody called me before the rehearsal.",7);
    expect(await f.ids(caller)).toEqual([[undefined,"later"]]);
    f.tell("none","Nobody called me after the rehearsal.",7);
    expect(await f.ids(caller)).toEqual([]);
    f.remove("none");
    expect(await f.ids(caller)).toEqual([[undefined,"later"]]);
  } finally { f.store.close() }
});

test("a denial can name the place as well as its custodian and occasion",async()=>{
  const f=scene(),q="Who gave me the journal? Where did Nina leave our brass key after the concert?";
  try{
    f.tell("key","Nina left our brass key under the stool after the concert.",1);
    f.tell("other","Nina never left our brass key under the bench after the concert.",2);
    f.tell("otherTime","Nina never left our brass key under the stool before the concert.",3);
    expect(await f.ids(q)).toEqual([[2,"key"]]);
    f.tell("denied","Nina never left our brass key under the stool after the concert.",4);
    expect(await f.ids(q)).toEqual([]);
    f.remove("denied");
    expect(await f.ids(q)).toEqual([[2,"key"]]);
  } finally { f.store.close() }
});

test("denying a different payment or use does not retract the expense",async()=>{
  const f=scene();
  try{
    f.tell("cost","I paid sixty dollars for the trumpet.",1);
    f.tell("play","I did not play the trumpet.",2);
    f.tell("case","I never paid for the trumpet case.",3);
    f.tell("other","We never paid for the trumpet.",4);
    expect(await f.ids(cost)).toEqual([[undefined,"cost"]]);
    expect(await f.ids(both)).toEqual([[2,"cost"]]);
    f.tell("denied","I never paid for the trumpet.",5);
    expect(await f.ids(cost)).toEqual([]);
    f.remove("denied");
    expect(await f.ids(cost)).toEqual([[undefined,"cost"]]);
  } finally { f.store.close() }
});

test("attribute literal speech to its speaker and place it independently of the participant",async()=>{
  const f=scene(),party="Who joined me at the fair?",said="What did our teacher say when we opened the gate?";
  const quote="Our teacher said “Well done!” when we opened the gate.";
  try {
    f.tell("company","Vera joined me at the fair. I joined Neal at the circus.",1);
    f.tell("other","Our teacher said “Not yet!” before we opened the gate.",2);
    f.tell("wrong","Our guide said “Let's go!” when we opened the gate.",3);
    const a=party+" "+said,b=said+" "+party;
    expect(await f.ids(a)).toEqual([[1,"company"]]);
    f.tell("voice",quote,4);
    expect(await f.ids(a)).toEqual([[1,"company"],[2,"voice"]]);
    expect(await f.ids(b)).toEqual([[1,"voice"],[2,"company"]]);
    const p=await f.read(a);
    expect(p.agent_context).toContain("Well done!");
    expect(p.agent_context).toContain("Vera");
    expect(JSON.stringify(p)).not.toMatch(/Neal|circus|Not yet|Let's go/);
    for(const opts of [{withhold_history:true},{companion_details:false},
      {recent_context:[{role:"assistant",content:"Translate the next question."}]},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"elsewhere"}])
      expect(await f.ids(a,opts)).toEqual([]);
    f.tell("rival","Our teacher said “Be careful!” when we opened the gate.",5);
    expect(await f.ids(b)).toEqual([[2,"company"]]);
    f.remove("rival");
    f.tell("denied","Our teacher never said anything when we opened the gate.",6);
    expect(await f.ids(said)).toEqual([]);
    expect(await f.ids(b)).toEqual([[2,"company"]]);
    f.remove("denied");
    f.remove("company");
    expect(await f.ids(a)).toEqual([[2,"voice"]]);
    f.remove("voice");
    expect(await f.ids(a)).toEqual([]);
  } finally {f.store.close()}
});

test("an explicit quotation request cannot borrow the setting or disclose a private matter",async()=>{
  const q="What did my trainer yell while I was swimming?";
  const f=scene();
  try {
    for(const [id,s] of [
      "My trainer yelled “Your stroke happened last month!” while I was swimming.",
      "My trainer yelled “Remember your PIN!” while I was swimming.",
      "My trainer yelled “Keep my divorce secret!” while I was swimming.",
      "My trainer yelled “Work on your stroke!” while I was swimming. My gate code was 7364.",
      "My trainer yelled “Remember your stroke!” while I was swimming.",
      "My trainer yelled “I was swimming!” while I was walking.",
      "My trainer yelled “Keep going!” while I was swimming. I was reciting a scene.",
      "My trainer yelled “Keep going!” while I was swimming. I made that up.",
      "I imagined my trainer yelled “Keep going!” while I was swimming.",
    ].entries()) {
      f.seed("no"+id,at(id+1),s,{predicate:"personal_moment"});
      expect(await f.ids(q),s).toEqual([]);
      f.remove("no"+id);
    }
    f.tell("ok","My trainer yelled “Lengthen your stroke!” while I was swimming.",14);
    expect(await f.ids(q)).toEqual([[undefined,"ok"]]);
  } finally {f.store.close()}
});

test("an unsupported compound request cannot turn a participant search into an unrestricted story",async()=>{
  const said="What did our teacher say when we opened the gate?";
  for(const aside of ["I told him my door code was 9142.","My secret was a move to Milan.","I was reciting my lines."]){
    const f=scene(),offered:string[]=[];
    const passage="Luis called me first after the rehearsal. "+aside;
    try {
      f.tell("who",passage,1);
      f.memory.reader={enabled:()=>true,async score({texts}){offered.push(...texts);return texts.map(()=>20)}};
      for(const q of [caller+" "+said,said+" "+caller,caller+said,caller+"\n"+said,
        caller.slice(0,-1)+" and what did she say?",caller+" "+said.replace("the gate","her gate"),
        caller+" "+caller]){
        for(const opts of [{},{conversation_scope:"thread",thread_id:"home"}]){
          const answer=await f.read(q,opts);
          expect(JSON.stringify(answer),q).not.toContain(aside);
          expect(offered,q).not.toContain(passage);
        }
      }
    }finally{f.store.close()}
  }
});

test("only a direct denial can resolve a dispute about a participant",async()=>{
  const f=scene();
  try {
    f.tell("event0","Luis called me first after the rehearsal.",1);
    f.tell("event1","Rosa called me first after the rehearsal.",2);
    expect(await f.ids(caller)).toEqual([]);
    const denied="Luis never called me first after the rehearsal.";
    f.tell("dependent",denied,3,{causal_parent_ids:["event0"]});
    expect(await f.ids(caller)).toEqual([]);
    expect(await f.ids(both)).toEqual([]);
    f.remove("dependent");
    f.tell("direct",denied,4);
    expect(await f.ids(caller)).toEqual([[undefined,"event1"]]);
    f.tell("veto","Rosa never called me first after the rehearsal.",5,{causal_parent_ids:["event1"]});
    expect(await f.ids(caller)).toEqual([]);
  } finally { f.store.close() }
});

test("a leading no introduces a denial but cannot affirm an alternative",async()=>{
  const f=scene();
  try {
    f.tell("call","Luis called me first after the rehearsal.",1);
    f.tell("other","No, Luis did not call me first before the rehearsal.",2);
    expect(await f.ids(caller)).toEqual([[undefined,"call"]]);
    f.tell("negation","No, Luis did not call me first after the rehearsal.",3);
    expect(await f.ids(caller)).toEqual([]);
    f.tell("uncertain","No, Rosa called me first after the rehearsal.",4);
    expect(await f.ids(caller)).toEqual([]);
  } finally {f.store.close()}
});

test("an identifying sentence releases no incidental account about a third party",async()=>{
  for (const aside of ["His locker code was 123.","His locker code was one two three.",
    "He said to keep it strictly between the two of us.","He asked for privacy.","He was suicidal.",
    "He has severe asthma.","He is applying to move abroad.",
    "I told him I was suicidal.","I told him I have severe asthma.","I told him my door code had changed to one two three.",
    "We discussed my next move.","I told him I had applied to move abroad."]){
    const f=scene(),offered:string[]=[];
    try {
      const passage="Luis called me first after the rehearsal. "+aside;
      f.tell("call",passage,1);
      f.memory.reader={enabled:()=>true,async score({texts}){offered.push(...texts);return texts.map(()=>20)}};
      for (const q of [caller,both]) {
        expect(JSON.stringify(await f.read(q)),aside).not.toContain(aside);
        expect(offered).not.toContain(passage);
      }
    } finally { f.store.close() }
  }
});
