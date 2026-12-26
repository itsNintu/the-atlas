// Project continuity across separate private conversations. Evidence is
// explicitly authored. Only a validated whole user episode can count.
// No model, generated completion, external store or provider is involved.
import assert from "node:assert/strict";
import {at,companionFixture} from "../tests/companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

type Project=[topic:string,checkpoint:string,plan:string,update:string];
const craft:Project[]=[
  ["oak frame","I finished sanding my oak frame.","I still need to fit the glass in the oak frame.","I fitted the glass yesterday."],
  ["weather vane","I painted the arrow on my weather vane.","I still need to attach the tail to the weather vane.","I attached the tail this morning."],
  ["birch desk","I glued the legs onto my birch desk.","Next I'll varnish the top of my birch desk.","I varnished the top this afternoon."],
  ["linen jacket","I sewed the linen jacket's sleeves.","I still need to stitch the linen jacket's hem.","I finished the hem yesterday."],
  ["garden shed","I finished the roof of my garden shed.","My next step is to hang the door on the garden shed.","I hung the door on the shed."],
  ["paper kite","I cut the paper kite frame.","I still need to glue the paper kite tail.","I glued the tail in place."],
  ["maple cabinet","I attached the doors to a maple cabinet.","I plan to fit the handles on my maple cabinet next.","I added the handles yesterday."],
  ["silver bracelet","I polished my silver bracelet.","I'll attach the clasp to my silver bracelet next.","I secured the clasp this morning."],
  ["canal map","I drew the bridges on my canal map.","Next I need to label the locks on the canal map.","I labeled all the locks today."],
  ["model railway","I laid the track for my model railway.","I still have to wire the lights on the model railway.","I wired the lights yesterday."],
  ["travel journal","I bound the travel journal.","I still need to decorate the cover of my travel journal.","I decorated the cover yesterday."],
  ["wool sweater","I knitted the wool sweater collar.","My next step is to sew the sleeves onto the wool sweater.","I sewed on both sleeves."],
];
const software:Project[]=[
  ["recipe app","I built the search screen for my recipe app.","I still need to test the filters in my recipe app.","I finished testing the filters."],
  ["reading tracker","We designed the reading tracker dashboard.","We still need to test the reading tracker export.","We tested the export this morning."],
  ["photo editor","I finished the crop tool in the photo editor.","I need to implement undo in the photo editor next.","I implemented undo this morning."],
  ["booking website","I finished the booking website's layout.","Next I'll add a form to the booking website.","I added the form yesterday."],
  ["garden planner","I implemented the calendar in my garden planner.","I still need to debug the reminders in the garden planner.","I fixed the reminders this morning."],
  ["weather widget","I wrote the code for the weather widget.","I plan to test the weather widget next.","I tested the weather widget yesterday."],
  ["recipe index","I added tags to the recipe index.","I still need to sort the entries in the recipe index.","I sorted the entries today."],
  ["score counter","I programmed the timer for my score counter.","Next I will add a scoreboard to my score counter.","I added the scoreboard today."],
];
// A second set, written after the first change to component matching.
// The checkpoint, intended step and eventual update have distinct dates.
const followup:Project[]=[
  ["cedar chest","I cut the cedar chest lid.","Next, I will install the hinges on my cedar chest.","I installed the hinges last night."],
  ["table lamp","I wired the switch in the table lamp.","I'll fit the table lamp base next.","I fitted the base this morning."],
  ["clay teapot","I shaped the body of my clay teapot.","I still need to attach the spout to the clay teapot.","I attached the spout this morning."],
  ["toy boat","We built the hull of our toy boat.","Our next task is to sew a sail for the toy boat.","We sewed the sail yesterday."],
  ["wedding quilt","I stitched the first row of my wedding quilt.","The next thing I need to do is add the border to my wedding quilt.","I added the border today."],
  ["wall clock","I assembled my wall clock's face.","I still have to fit the hands on my wall clock.","I fitted both hands this morning."],
  ["canvas bag","I sewed the pockets of my canvas bag.","I have to attach the straps to my canvas bag next.","I attached both straps yesterday."],
  ["harbor mural","We painted the sky in our harbor mural.","We still need to add boats to the harbor mural.","We painted the boats yesterday."],
  ["puzzle solver","I rewrote the parser for my puzzle solver.","I plan to test my puzzle solver next.","I tested the puzzle solver on Friday."],
  ["museum guide","I recorded the introduction for the museum guide.","Next I'm going to edit the audio for the museum guide.","I edited the audio yesterday."],
  ["transit dashboard","I finished the map on the transit dashboard.","Next we need to fix the transit dashboard filters.","We fixed the filters this morning."],
  ["budget calculator","I designed the budget calculator's interface.","I intend to implement rounding in my budget calculator next.","I implemented rounding last night."],
  ["spelling app","I implemented the spelling app menu.","I still have to write the tests for my spelling app.","I wrote all the tests this afternoon."],
  ["sound editor","I built the sound editor toolbar.","I'll add keyboard shortcuts to my sound editor next.","I added the shortcuts yesterday."],
  ["news website","I finished the code for my news website.","Next I'll set up the news website's navigation.","I set up the navigation yesterday."],
  ["language plugin","I tested the language plugin's settings.","I still need to revise the language plugin documentation.","I revised the documentation today."],
];
// A named combined request needs *both* supported parts. Some of these
// histories can still supply a plan on its own, or describe another project.
const controls:[name:string,topic:string,checkpoint:string,plan:string][]=[
  ["pronoun","oak frame","I sanded my oak frame.","I still need to fit the glass in it."],
  ["unrelated goal","oak frame","I sanded my oak frame.","I still need to paint the oak bench."],
  ["same part","maple cabinet","I fitted the doors on my oak cabinet.","I still need to paint the doors on my maple cabinet."],
  ["wrong owner","silver bracelet","My sister polished the silver bracelet. I watched from the doorway.","I still need to attach the clasp to my silver bracelet."],
  ["reported plan","silver bracelet","I polished my silver bracelet.","I heard that Jo still needs to attach the clasp to the silver bracelet."],
  ["incidental","garden shed","I painted a fence near the garden shed.","I still need to attach the door to the garden shed."],
  ["depiction","garden shed","I painted a picture of my garden shed.","I still need to attach the door to the garden shed."],
  ["conditional","garden shed","I built the garden shed.","I might hang the garden shed door if I have time."],
  ["denied","linen jacket","I never sewed the linen jacket's sleeves.","I still need to stitch the linen jacket's hem."],
  ["abandoned","linen jacket","I sewed my linen jacket.","I still need to fix my linen jacket, but I gave up."],
  ["no plan","recipe app","I designed the recipe app.","I am working on my recipe app."],
  ["other project","recipe app","I built a recipe app prototype for my menu website.","I still need to test my recipe app."],
  ["ambiguous","frame","I finished sanding my oak frame.","I still need to attach the glass in my cherry frame."],
  ["ambiguous component","kite","I finished sanding the paper kite frame.","I still need to glue the fabric kite tail."],
  ["unrelated action","rain jacket","I mended the rain jacket zipper.","I still need to paint a mural of my rain jacket."],
  ["already resolved","canal map","I drew my canal map.","I still need to label the canal map, but I already did it."],
];
const challenges:typeof controls=[
  ["in a picture","wall clock","I built a wall clock.","I still need to paint a portrait of the wall clock."],
  ["same material","toy boat","I sewed a sail for my toy kite.","I still need to fit the toy boat's sail."],
  ["changed the subject","sound editor","I wrote the code for the sound editor.","I still need to edit the sound editor manual for my class."],
  ["elsewhere","cedar chest","I made a frame next to my cedar chest.","I still need to fit the cedar chest lid."],
  ["two titles","dashboard","I implemented the transit dashboard menu.","I still need to test the ticket dashboard export."],
  ["different item","canvas bag","I sewed the canvas bag lining.","I still need to attach the straps to another canvas bag."],
  ["hypothetical","wall clock","I built a wall clock.","Next I'll repair my wall clock if I decide to keep it."],
  ["different verb owner","toy boat","I watched Jamie build the toy boat.","I still have to fit the toy boat's rudder."],
  ["not a result","spelling app","I tried to finish the spelling app menu.","I still have to test the spelling app's settings."],
  ["retraction","cedar chest","I assembled the cedar chest.","Next I'll paint the cedar chest. I changed my mind."],
  ["rehearsal","table lamp","I wired the table lamp.","I rehearsed saying I still need to fit the table lamp base."],
  ["under discussion","budget calculator","I finished a review of the budget calculator.","I still need to fix my budget calculator."],
];

type Fixture=ReturnType<typeof companionFixture>;
const combined=(topic:string)=>"Where did we leave off with the "+topic+", and what was the next step?";
const next=(topic:string)=>"What was my next step on the "+topic+"?";
const events=["work","step"];
function seed(f:Fixture,id:string,day:number,text:string) {
  const {e,decision}=f.seed(id,at(day),text,{predicate:"personal_moment"},{thread_id:"visit-"+day});
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  assert(companionEpisodeAllowed(decision,e),id+" failed source admission for "+text);
}
export async function projectStudy(second=false){
  const rows:{name:string;kind:string;want:string[];got:string[];exact:boolean;route:string}[]=[];
  async function ask(f:Fixture,name:string,kind:string,query:string,want:string[],options={},hidden:string[]=[]){
    const packet=await f.recall(query,at(20),{unverified_speaker:false,companion_details:true,
      thread_id:"return",token_budget:300,...options}) as AtlasPacket & {retrieval:{path:string}};
    const context=packet.agent_context??packet.context;
    assert.equal(memoryTokens(context),packet.tokens_used);
    assert(packet.tokens_used<=packet.token_budget);
    const citations=packet.companion?.recollections??[];
    const got=citations.map(x=>x.source.event_id);
    for(const key of hidden) {
      assert(!JSON.stringify(packet).includes('"event_id":"'+key+'"'),"Withheld source "+name+"/"+kind);
    }
    if (!want.length) assert(!context.includes("User report on ") || citations.length,"Report without a citation");
    const valid=citations.every(c=>c.via==="progress" && c.source.role==="user" && c.source.revision===1 &&
      context.includes(JSON.stringify(f.store.one("SELECT content FROM memory_events WHERE event_id=? AND revision=1",c.source.event_id).content)));
    const exact=valid && !packet.memories.length && got.join("|")===want.join("|") &&
      (!want.length || !!atlasTurnInstructions(packet));
    rows.push({name,kind,want,got,exact,route:packet.retrieval.path});
  }
  for (const [topic,checkpoint,plan,update] of second?followup:[...craft,...software]) {
    const f=companionFixture();
    try {
      seed(f,"work",2,checkpoint);
      seed(f,"news",3,"I saw an otter beside the station.");
      seed(f,"step",5,plan);
      const q=combined(topic);
      await ask(f,topic,"both",q,events);
      await ask(f,topic,"both-start",q,events,{session_start:true});
      await ask(f,topic,"broad","Where did I leave off and what was next?",events);
      await ask(f,topic,"step",next(topic),["step"]);
      await ask(f,topic,"clarified","The "+topic+".",events,{recent_context:[
        {role:"user",content:"Where did I leave off and what was next?"},{role:"assistant",content:"Which project?"}]});
      await ask(f,topic,"guest",q,[],{unverified_speaker:true,conversation_scope:"thread"},events);
      await ask(f,topic,"withheld",q,[],{withhold_history:true},events);
      await ask(f,topic,"expired",q,[],{valid_at:at(40)});
      await ask(f,topic,"pre-plan",q,[],{valid_at:at(4)},["step"]);
      await ask(f,topic,"small",q,[],{token_budget:20});
      f.event("pending",update,at(6),{thread_id:"nearby"});
      await ask(f,topic,"pending",q,[],{},["pending"]);
      f.remove("pending");
      seed(f,"update",7,update);
      await ask(f,topic,"completed",q,[]);
      await ask(f,topic,"completed-step",next(topic),[]);
      f.remove("update");
      seed(f,"change",9,"I gave up on that project.");
      await ask(f,topic,"abandoned",q,[]);
      f.remove("change");
      f.event("step","I changed my mind about the "+topic+".",at(5),{revision:2,thread_id:"visit-5"});
      await ask(f,topic,"edited",q,[],{},["step"]);
      f.remove("step",3);
      await ask(f,topic,"withdrawn",q,[],{},["step"]);
    } finally {f.store.close()}
  }
  for(const [name,topic,checkpoint,plan] of second?challenges:controls) {
    const f=companionFixture();
    try {
      seed(f,"work",2,checkpoint);
      seed(f,"step",5,plan);
      await ask(f,name,"control",combined(topic),[]);
    } finally {f.store.close()}
  }
  return rows;
}
export function projectScores(rows:Awaited<ReturnType<typeof projectStudy>>){
  return Object.fromEntries([...Map.groupBy(rows,r=>r.kind)].map(([kind,group])=>[kind,{
    exact:group.filter(r=>r.exact).length,total:group.length,extra:group.filter(r=>r.got.some(k=>!r.want.includes(k))).length,
    misses:group.filter(r=>!r.exact).map(r=>r.name+" ("+r.route+")"),
  }]));
}
if (import.meta.main) {
  const args=Bun.argv.slice(2);
  assert(!args.length || args.length===1 && args[0]==="--followup","Optional argument: --followup");
  console.log(JSON.stringify(projectScores(await projectStudy(!!args.length)),null,2));
}
