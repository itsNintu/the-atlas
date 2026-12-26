import { expect, test } from "bun:test";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { at, companionFixture } from "./companion-fixture.ts";

// Explicit synthetic communication and authored proposals, without a model.
type Fixture=ReturnType<typeof companionFixture>;
const owner={unverified_speaker:false,companion_details:true};
function tell(f:Fixture,id:string,day:number,text:string,options={}) {
  const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"},options);
  expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
}
async function read(f:Fixture,query:string,prior="",settings={}) {
  const recent_context=prior ? [{role:"user",content:prior}] : [];
  const packet=await f.recall(query,at(26),{...owner,recent_context,...settings});
  expect(memoryTokens(packet.agent_context!)).toBe(packet.tokens_used);
  const ids=packet.companion?.recollections?.map(x=>x.source.event_id).sort()??[];
  return {ids,packet};
}

test("a prior event and the action in the question must belong to one narrator",async()=>{
  const f=companionFixture();
  const prior="Remember when I took Petra to see our sunrise garden?";
  const query="Where were we walking, and what could I see her doing across the field?";
  const answer="I took Petra to see the sunrise garden. I could see her testing the soil across the field.";
  const ask=async(context=prior,options={})=>(await read(f,query,context,options)).ids;
  try {
    tell(f,"neighbor",1,"I took Lotte to see the sunrise garden. I could see her pulling weeds across the field.");
    tell(f,"reversed",2,"Petra took me to see the sunrise garden. I could see her picking pears across the field.");
    tell(f,"borrowed",3,"I visited the orchard. The guide said ‘I took Petra to see the sunrise garden.’ I could see her wave.");
    expect(await ask()).toEqual([]);
    tell(f,"source",8,answer);
    const {packet}=await read(f,query,prior);
    expect(packet.companion?.recollections).toMatchObject([{via:"association",source:{event_id:"source",role:"user",occurred_at:at(8)}}]);
    expect(packet.agent_context).toContain(JSON.stringify(answer));
    expect(packet.agent_context).not.toContain("pulling weeds");
    for(const options of [
      {companion_details:false},{unverified_speaker:true,thread_id:"guest",conversation_scope:"thread"},
      {thread_id:"other",conversation_scope:"thread"},{valid_at:at(7)},{reply_style:"listen"},
      {token_budget:packet.tokens_used-1},
    ]) expect(await ask(prior,options)).toEqual([]);
    expect(await ask(prior.replace("sunrise","sunset"))).toEqual([]);
    expect(await ask("An actor says ‘"+prior+"’")).toEqual([]);
    expect(await ask(prior,{recent_context:[
      {role:"user",content:prior},{role:"assistant",content:"Let's talk about the harvest instead."},
    ]})).toEqual([]);
    expect((await read(f,query.replace("field","shore"),prior)).ids).toEqual([]);
    tell(f,"another",14,"I took Petra to see the sunrise garden. I could see her counting birds across the field.");
    expect(await ask()).toEqual([]);
    f.remove("another");
    expect(await ask()).toEqual(["source"]);
    f.remove("source");
    expect(await ask()).toEqual([]);
    expect(await ask(prior,{valid_at:at(12)})).toEqual([]);
  } finally { f.store.close(); }
});

test("a question about a reply requires both sides of the exchange in the user's own account",async()=>{
  const f=companionFixture();
  const prior="I'm thinking about when I was telling you about the scholarship.";
  const query="Can you remind me what you did that bothered me?";
  const ask=async(context=prior)=>(await read(f,query,context)).ids;
  try {
    tell(f,"other",1,"I told you about the scholarship and then I sent you my draft.");
    tell(f,"quoted",2,"I told you about the scholarship. A friend said ‘You handed me a prize.’");
    tell(f,"different",3,"I told you about the award. You gave me some advice.");
    expect(await ask()).toEqual([]);
    tell(f,"late",10,"I told you about the scholarship and you sent me a long list of fees. I needed a moment.");
    expect(await ask()).toEqual(["late"]);
    expect(await ask(prior.replace("scholarship","competition"))).toEqual([]);
    expect((await read(f,"Don't mention the scholarship. "+query,prior)).ids).toEqual([]);
    tell(f,"ambiguous",11,"I told you about the scholarship and you gave me a pep talk.");
    expect(await ask()).toEqual([]);
    f.remove("late");
    expect(await ask()).toEqual(["ambiguous"]);
    f.remove("ambiguous");
    expect(await ask()).toEqual([]);
  } finally { f.store.close(); }
});

test("a later response needs the requested recipient and an independent shared detail",async()=>{
  const f=companionFixture();
  const prior="I keep thinking about that midnight snack comment from Rowan.";
  const query="What was I upset about when that happened, and what did I promise her in the end?";
  const ask=async(context=prior,options={})=>(await read(f,query,context,options)).ids;
  try {
    tell(f,"lookalike",1,"Erin teased me about my midnight snack. I was upset and promised her a surprise.");
    expect(await ask()).toEqual([]);
    tell(f,"actor",2,"I promised Rowan I would take care of the broken lanterns.");
    tell(f,"first",5,"Rowan teased me about my midnight snack. I had spent the week sorting orchard permits.");
    tell(f,"other",6,"I promised Erin I'd organize the orchard permits on my own.");
    tell(f,"reversed",7,"Rowan promised me she'd look after the orchard permits herself.");
    tell(f,"unrelated",8,"I promised Rowan I'd finish our picnic plans next week.");
    expect(await ask()).toEqual(["first"]);
    tell(f,"later",9,"I promised Rowan I'd renew the orchard permits before the harvest.");
    expect(await ask()).toEqual(["first","later"]);
    expect(await ask(prior.replace("Rowan","Rowan or Erin"))).toEqual([]);
    expect(await ask(prior.replace("Rowan","Rowan and Erin"))).toEqual([]);
    expect(await ask(prior,{valid_at:at(8)})).toEqual(["first"]);
    tell(f,"another",10,"I promised Rowan I'd scan the orchard permits this weekend.");
    expect(await ask()).toEqual(["first"]);
    f.remove("later");
    expect(await ask()).toEqual(["another","first"]);
    f.remove("another");
    expect(await ask()).toEqual(["first"]);
    f.remove("first");
    f.remove("actor");
    f.remove("unrelated");
    f.remove("reversed");
    expect(await ask()).toEqual([]);
  } finally { f.store.close(); }
});

test("calling something a name never establishes a conversation with the person in the story",async()=>{
  const f=companionFixture();
  const query="What did Mateo want to tell me on that daytime call, and what did I hear?";
  const name="Who was I talking with when I coined ‘the chalk hour’, and what went on?";
  try {
    tell(f,"other",2,"I called Mateo at night. He was learning how to juggle.");
    tell(f,"label",3,"I went to the art room with Mateo in daylight. I called it the chalk hour.");
    tell(f,"hearsay",4,"I passed through the studio. Someone said ‘I called it the chalk hour.’");
    expect((await read(f,query)).ids).toEqual([]);
    expect((await read(f,name)).ids).toEqual(["label"]);
    tell(f,"real",7,"I called Mateo in broad daylight. He started singing and I could hear music.");
    expect((await read(f,query)).ids).toEqual(["real"]);
    expect((await read(f,query.replace("daytime","evening"))).ids).toEqual([]);
    expect((await read(f,query.replace("call","call about the violin"))).ids).toEqual([]);
    f.remove("real");
    expect((await read(f,query)).ids).toEqual([]);
    f.remove("label");
    expect((await read(f,name)).ids).toEqual([]);
  } finally { f.store.close(); }
});

test("two requested outings require the activity and distinguishing phrase in both accounts",async()=>{
  const f=companionFixture();
  const query="Can you remind me how the two walks with the silver umbrella went?";
  const ask=async()=>(await read(f,query)).ids;
  try {
    tell(f,"one",2,"I walked to work carrying the silver umbrella under my arm.");
    tell(f,"other",4,"I bought the silver umbrella for my mother last winter.");
    tell(f,"hidden",5,"I walked to the station with the silver umbrella by my side.",{companion_curation:false});
    tell(f,"two",8,"I walked back home with the silver umbrella open so I could hear the rain.");
    expect(await ask()).toEqual(["one","two"]);
    tell(f,"third",10,"I walked home with the silver umbrella once more in the snow.");
    expect(await ask()).toEqual([]);
    f.remove("third");
    f.remove("two");
    expect(await ask()).toEqual(["one"]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(ask()).rejects.toThrow();
  } finally { f.store.close(); }
});

test("tracing an event needs two independent dated witnesses and a shared concrete phrase",async()=>{
  const f=companionFixture();
  const query="Can you trace the first map from the way I found it to the pilot who wanted it?";
  const ask=async(options={})=>(await read(f,query,"",options)).ids;
  try {
    tell(f,"quoted",1,"I stood by the window. A visitor whispered ‘Etched compass, lead me to the bottling plant.’");
    tell(f,"opening",2,"I spotted an etched compass at the bottling plant one afternoon.");
    tell(f,"center",6,"I used the etched compass for the first map in the bottling plant.");
    tell(f,"other",10,"I noticed an etched compass in the corner of the kitchen.");
    expect(await ask()).toEqual(["center"]);
    f.remove("other");
    tell(f,"end",12,"I watched a pilot point to the etched compass on the map.");
    expect(await ask()).toEqual(["center","end","opening"]);
    expect(await ask({valid_at:at(9)})).toEqual(["center"]);
    const {packet}=await read(f,query);
    expect(packet.agent_context).toContain("possibility");
    expect(packet.agent_context).not.toContain("whispered");
    tell(f,"duplicate",3,"I saw an etched compass in the intake room of the bottling plant.");
    expect(await ask()).toEqual(["center"]);
    f.remove("duplicate");
    expect(await ask()).toEqual(["center","end","opening"]);
    f.remove("opening");
    expect(await ask()).toEqual(["center"]);
    f.remove("center");
    expect(await ask()).toEqual([]);
  } finally { f.store.close(); }
});

test("a proposal and a later outcome remain separate from an ordinal or a reversed transaction",async()=>{
  const f=companionFixture();
  const question="When Rina first offered me the bench, did it end up with me after all?";
  const ask=async(q=question)=>(await read(f,q)).ids;
  try {
    tell(f,"reverse",2,"I offered Rina the old cedar bench for her porch.");
    tell(f,"other",3,"I watched Rina move the walnut bench into her dining room.");
    expect(await ask()).toEqual([]);
    tell(f,"opening",6,"Rina offered me the old cedar bench. I liked that idea.");
    tell(f,"different",9,"I sent my own cedar bench to the shop and thanked Rina for helping.");
    expect(await ask()).toEqual(["opening"]);
    tell(f,"end",11,"I watched a neighbor collect Rina's cedar bench for the garden.");
    expect(await ask()).toEqual(["end","opening"]);
    expect(await ask("What did I tell you about Rina's first cedar bench?")).toEqual([]);
    f.remove("opening");
    expect(await ask()).toEqual([]);
  } finally { f.store.close(); }
});

test("a comparison can link reports with the same sender and two matching details",async()=>{
  const f=companionFixture();
  const query="Mara wants to know if she should still send alerts the old way. Can you remind me what I switched from and why the new way suited a crowded train?";
  const ask=async()=>(await read(f,query)).ids;
  try {
    tell(f,"other",1,"I bought a train ticket on my way to the beach.");
    tell(f,"reversed",3,"I saved Victor's file on the courier parcel with my own extra copy for Mara.");
    tell(f,"then",5,"I played Mara's recording out loud while juggling courier parcels at the depot.");
    tell(f,"now",9,"I read Mara's alert under the desk. I remembered that courier parcel incident at the depot.");
    expect(await ask()).toEqual(["now","then"]);
    f.remove("then");
    expect(await ask()).toEqual(["now"]);
    f.remove("now");
    expect(await ask()).toEqual([]);
  } finally { f.store.close(); }
});

test("a plan and outcome can be followed back to an independently named contribution",async()=>{
  const f=companionFixture();
  const question="How did I plan to clear the telescope debt at first? What actually got me there, and where did the illustrations come from?";
  const ask=async()=>(await read(f,question)).ids;
  try {
    tell(f,"plan",2,"I borrowed the money for the telescope and I'd like to pay it back by delivering flowers.");
    tell(f,"other",3,"I watched the stars through the telescope all night.");
    tell(f,"actor",5,"I gave Mira a packet of pressed flowers for her drawings.");
    tell(f,"detail",6,"I handed Malik a bundle of garden murals to take home.");
    tell(f,"contribution",8,"I handed Mira a pack of garden murals. She drew delicate bouquets on each.");
    tell(f,"result",12,"I made the last repayment for the telescope using the money from Mira's garden mural drawings.");
    expect(await ask()).toEqual(["contribution","plan","result"]);
    f.remove("contribution");
    expect(await ask()).toEqual(["plan","result"]);
    f.remove("result");
    expect(await ask()).not.toContain("other");
  } finally { f.store.close(); }
});

test("comparing discoveries needs the named activity and independent details in an earlier account",async()=>{
  const f=companionFixture();
  const question="What did I find in that trunk, how was it like something I once found while visiting Ada, and why would it matter to me?";
  const ask=async()=>(await read(f,question)).ids;
  try {
    tell(f,"other",1,"I visited Lena and put a new compass in a leather case.");
    tell(f,"reversed",2,"Ada visited me to borrow a compass for her leather case.");
    tell(f,"quote",3,"I went to the harbor. Someone said ‘I visited Ada and saw her leather case and compass.’");
    tell(f,"lead",7,"I found a leather case with a silver compass in the trunk. I wanted to show Ada.");
    tell(f,"later",9,"I visited Ada to return the compass in its leather case.");
    expect(await ask()).toEqual(["lead"]);
    tell(f,"visit",4,"I visited Ada to sort her leather cases. She kept a compass in the top one.");
    expect(await ask()).toEqual(["lead","visit"]);
    tell(f,"ambiguous",5,"I visited Ada to look for a brass compass in a leather bag.");
    expect(await ask()).toEqual(["lead"]);
    f.remove("ambiguous");
    expect(await ask()).toEqual(["lead","visit"]);
    f.remove("lead");
    expect(await ask()).toEqual([]);
  } finally { f.store.close(); }
});
