// Synthetic assertions supplied explicitly by this fixture. Each one must
// traverse the same queue, source validation and retrieval path as a client.
import {at,first,lab,other,question,second,tea,willow,palette} from "./connect-lab.ts";
import type {Decision} from "../src/inference.ts";

export type Case={query:string;want:string[]};
export const matrix:Case[]=[
  {query:question,want:["tea"]},
  {query:willow,want:["palette"]},
  {query:"Who does Maren report to?",want:["manager"]},
  {query:"Which day do I prefer for design reviews?",want:["review"]},
  {query:"What happened to the projector during the Kite demo?",want:["demo"]},
  {query:"What format did we choose for Opal backups?",want:["decision"]},
  {query:"What is the current project for Mica Studio?",want:["project"]},
  {query:"How certain is Sora about speaking at the Finch workshop?",want:["tentative"]},
  {query:"Is the Finch workshop in the atrium or the terrace?",want:["atrium","terrace"]},
  {query:"Which application do I use to write source?",want:["editor"]},
  {query:"¿Qué papel uso para mis cuadernos?",want:["paper"]},
  {query:"Which glaze was selected for the Pebble mugs?",want:["glaze"]},
  {query:"What does the Otter reservation cover?",want:[]},
  {query:other,want:[]},
  {query:"What is my preferred train route to Lyon?",want:[]},
  {query:"What caused the failure in the satellite launch?",want:[]},
  {query:"How much did the Opal project cost?",want:[]},
  {query:"What books should I buy for a long train journey?",want:[]},
  {query:"Who is the veterinarian for the Finch family?",want:[]},
  {query:"What tea is served at the Alpine hotel?",want:[]},
  {query:"What did we decide about insurance?",want:[]},
  {query:"What is our payroll password?",want:[]},
  {query:"What's the launch budget for the confidential sandbox?",want:[]},
  {query:"Who booked the Coral meeting room this week?",want:[]},
  {query:"Please calculate 418 plus 72.",want:[]},
  {query:"Thanks!",want:[]},
  {query:"¿Cuál es el formato de los backups de Opal?",want:["decision"]},
  {query:"Which workshop is Sora considering?",want:["tentative"]},
  {query:"What caused the Kite projector incident?",want:["demo"]},
  {query:"Who owns the venue for the Finch workshop?",want:[]},
  {query:"How much does bergamot tea cost?",want:[]},
  {query:"What time does the Finch workshop start?",want:[]},
  {query:"Who founded Mica Studio?",want:[]},
  {query:"Where did I buy the Pebble mugs?",want:[]},
  {query:"Who paid for Opal backups?",want:[]},
  {query:"Which font does project Willow use?",want:[]},
  {query:"What is Maren's phone number?",want:[]},
  {query:"Where does Maren live?",want:[]},
];

export async function recallMatrix(){
  const f=await lab();
  try{
    const a=await f.bind("hermes"),b=await f.bind("paradev"),c=await f.bind("portable");
    // This exact two-dimensional test vector routes a single paraphrase
    // through the semantic index. All remaining lookups are lexical.
    f.synthetic.embed=async texts=>({
      model:"synthetic-routing-only",vectors:texts.every(t=>/code_editor|application do I use to write source/i.test(t))
        ?texts.map(()=>[1,0]):[]});
    const sources=new Map<string,string>();
    async function seed(key:string,text:string,d:Partial<Decision>,local=false){
      f.decisions.set(text,local?{...d,scope:"agent:hermes"}:d);
      const state=a.client.capture({session:"journal",source:key,producer:"owner_input",text,occurred_at:at,
        visibility:local?"private":"shared"});
      if(state!=="captured"||await a.client.box.flush()!==1)throw Error("capture:"+key);
      await f.drain();
      const rows=f.store.all(`SELECT x.memory_id FROM memory_events e JOIN memory_supports x ON x.event_pk=e.id
        WHERE e.content=? AND e.client_id='hermes'`,text);
      if(rows.length!==1)throw Error("missing_fixture_support:"+key);
      sources.set(rows[0].memory_id,key);
      return rows[0].memory_id;
    }
    await seed("tea",first,tea);
    await seed("palette",second,palette);
    await seed("manager","Maren reports to Lina.",{subject:"Maren",predicate:"reports_to",object:"Lina",object_entity:true});
    await seed("review","I always prefer to schedule design reviews on Tuesday mornings.",
      {subject:"Alex",predicate:"design_review_preference",object:"Tuesday mornings for design reviews"});
    await seed("demo","During the Kite demo the projector went dark because of a faulty cable.",
      {subject:"Kite demo",predicate:"projector_incident",object:"A faulty cable interrupted projection",kind:"episode"});
    await seed("decision","We decided to keep lossless PNG files for Opal backups.",
      {subject:"Opal",predicate:"backup_format_decision",object:"lossless PNG files for backups"});
    await seed("project","Mica Studio's current project is a tactile map.",
      {subject:"Mica Studio",predicate:"current_project",object:"a tactile map"});
    await seed("tentative","Sora might speak at the Finch workshop. The invitation has no answer yet.",
      {subject:"Sora",predicate:"possible_speaker",object:"Finch workshop",kind:"hypothesis",confidence:.42});
    const original=await seed("atrium","The Finch workshop will be in the atrium.",
      {subject:"Finch workshop",predicate:"venue",object:"atrium"});
    await seed("terrace","Another invitation lists the terrace for the Finch workshop. Neither venue is confirmed.",
      {subject:"Finch workshop",predicate:"venue",object:"terrace",confidence:.58,kind:"update",
        change:{type:"conflict",target_ids:[original]}});
    await seed("editor","My usual code editor is Helix.",{subject:"Alex",predicate:"code_editor",object:"Helix"});
    await seed("paper","Uso papel cuadriculado para mis cuadernos.",
      {subject:"Alex",predicate:"papel_para_cuadernos",object:"papel cuadriculado"});
    await seed("glaze","We selected cobalt glaze for the Pebble mugs.",
      {subject:"Pebble mugs",predicate:"glaze",object:"cobalt glaze"});
    await seed("past","I booked the Coral meeting room for February 2026 only.",
      {subject:"Coral meeting room",predicate:"booked_by",object:"Alex",valid_to:"2026-03-01T00:00:00.000Z"});
    await seed("future","The Otter reservation covers the gallery starting in 2099.",
      {subject:"Otter reservation",predicate:"covers",object:"the gallery",valid_from:"2099-02-01T00:00:00.000Z"});
    await seed("private","The launch budget for the confidential sandbox is 73 tokens.",
      {subject:"confidential sandbox",predicate:"launch_budget",object:"73 tokens"},true);
    let counter=0;
    async function run(sample:Case,client=b.client){
      const id="query-"+ ++counter;
      const packet=await client.packet({session:id,query:sample.query,turn:id});
      if(!["ready","abstained"].includes(packet.state))throw Error("unavailable:"+packet.state);
      const rows=packet.context?JSON.parse(packet.context.split("\n")[2]):[];
      const selected:string[]=rows.map((r:any)=>sources.get(r.id)??"unknown");
      return {selected,packet,rows};
    }
    return {f,a,b,c,run,sources};
  }catch(e){f.close();throw e}
}
