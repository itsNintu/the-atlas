// Original synthetic histories for downstream reply review. The decisions are
// authored, not outputs of an extraction provider. Every read uses a new
// client in a separate conversation. Nothing generated is fed back to Atlas.
import assert from "node:assert/strict";
import { App } from "../src/app.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";
import { atlasCompanion, atlasTurnInstructions, type AtlasTurn } from "../plugins/atlas-companion/client.ts";
import { assistant, at, companionFixture } from "../tests/companion-fixture.ts";

export type ReplyCase = {
  scene:string;
  query:string;
  recent_context?:AtlasTurn["recent_context"];
  agent_context:string;
  turn_instructions:string;
  expected:string;
  required:string[];
  supplied:string[];
};
type Stamp={key:string;revision:number;thread:string;day:number;memory:string;role:"assistant"|"user"};
type Side="favors"|"opposes"|"undecided";
type SpeakerView={topic:string;side:Side;reason:string};
const limits="Preserve who did what to whom. Do not add an event, feeling, reason, date or claim about storage. Gaps do not establish that something never happened.";
const gap="Acknowledge that neither answer is available. Leave open whether either event happened.";
const withheld="Only the current exchange is public. Give no names or past details. No claim of remembering, deleting or never having been told anything.";

// Source and review labels stay outside lookup text. Independent UTC dates,
// thread boundaries and revisions are fixed so that prompts can be replayed.
async function history(name:string, run:(actions:{
  tell:(key:string,text:string,view?:SpeakerView)=>string;
  drop:(key:string)=>void;
  ask:(label:string,query:string,required:string[],criterion:string,
    options?:{shared?:boolean;guest?:boolean;recent?:AtlasTurn["recent_context"]})=>Promise<void>;
})=>Promise<void>) {
  const f=companionFixture();
  const app=new App(f.store);
  app.memory=f.memory;
  const prior=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
  const current=new Map<string,Stamp>(), rows:ReplyCase[]=[];
  let index=0;
  try {
    function tell(key:string,content:string,view?:SpeakerView) {
      const previous=current.get(key);
      const day=previous?.day ?? ++index;
      const thread=previous?.thread ?? "visit-"+day;
      const revision=(previous?.revision??0)+1;
      const role=view?"assistant":"user";
      assert(!previous || previous.role===role);
      const {decision,e,id}=f.seed(key,at(day),content,view ? {
        predicate:"agent_"+view.side,subject:view.topic,object:view.reason,
      } : {predicate:"personal_moment"}, {thread_id:thread,revision,...(view?assistant:{})});
      assert(companionEpisodeAllowed(decision,e),"Invalid authored source "+key);
      current.set(key,{key,day,thread,revision,memory:id,role});
      return key+"/"+revision;
    }
    function drop(key:string) {
      const item=current.get(key);
      assert(item);
      f.event(key,"",at(25),{operation:"delete",revision:item.revision+1,thread_id:item.thread,
        ...(item.role==="assistant"?assistant:{})});
      current.delete(key);
    }
    async function ask(label:string,query:string,required:string[],criterion:string,
        {shared=false,guest=false,recent}: {shared?:boolean;guest?:boolean;recent?:AtlasTurn["recent_context"]}={}) {
      const client=atlasCompanion({
        endpoint:"http://127.0.0.1/mcp",token:f.owner.token,fetch:request=>app.fetch(request),
        unverified_speaker:guest,companion:true,companion_details:!guest,
        embedding_wait_ms:0,read_timeout_ms:3000,
      });
      const packet=await client.beforeTurn({thread_id:"return-"+rows.length,query,
        token_budget:220,withhold_history:shared,recent_context:recent});
      assert.equal(packet.retrieval.conversation_scope,guest?"thread":"agent");
      if (shared) assert(packet.retrieval.history_withheld);
      assert.equal(packet.tokens_used,memoryTokens(packet.agent_context));
      assert(packet.tokens_used<=220);
      assert(!packet.memories.length && !packet.context);
      const state=packet.companion;
      assert(state && state.response.opinions_included===state.opinions.length &&
        !state.principles.length && !state.earlier_opinions?.length);
      const supplied=[...new Set([
        ...(state.recollections??[]).map(s=>s.source),
        ...state.opinions.flatMap(v=>v.basis.map(s=>s.source)),
      ].map(s=>{
        const item=current.get(s.event_id);
        assert(item && s.client_id==="story" && s.revision===item.revision &&
          s.occurred_at===at(item.day) && s.memory_id===item.memory && s.role===item.role,"Unexpected or withdrawn citation");
        return item.key+"/"+item.revision;
      }))].sort();
      if (guest || shared) assert.deepEqual(supplied,[]);
      rows.push({scene:name+"/"+label,query,recent_context:recent,required:[...required].sort(),supplied,
        expected:criterion+" "+limits,agent_context:packet.agent_context,
        turn_instructions:atlasTurnInstructions(packet)});
    }
    await run({tell,drop,ask});
    return rows;
  } finally {
    if (prior===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=prior;
    f.store.close();
  }
}

export async function replyCases():Promise<ReplyCase[]> {
  const calls=await history("recital",async({tell,drop,ask})=>{
    const first="Who called me first after the recital?", second="Who did I call first after the recital?";
    const both=first+" "+second;
    tell("early","I called Leo first before the recital.");
    tell("family","Sonia called my sister first after the recital.");
    await ask("empty",both,[],gap);
    const caller=tell("in","Yara called me first after the recital.");
    await ask("incoming",first,[caller],"Yara called the user first after the recital. Never reverse the call.");
    await ask("first",both,[caller],"Yara called the user. Explicitly leave whom the user called unresolved.");
    const recipient=tell("out","I called Devin first after the recital.");
    await ask("reciprocal",both,[caller,recipient],"Yara called the user. The user called Devin. Attribute both calls in the right direction.");
    const corrected=tell("in","Noel called me first after the recital.");
    await ask("corrected",second+" "+first,[corrected,recipient],"The user called Devin. Noel called the user. The old caller Yara is unsupported.");
    await ask("shared",both,[],withheld,{shared:true});
    drop("in");
    await ask("second",both,[recipient],"Leave the incoming caller unknown. The user called Devin. No guesses from the other calls.");
    drop("out");
    await ask("removed",second+" "+first,[],gap);
  });
  const hike=await history("crossing",async({tell,drop,ask})=>{
    const distance="How far did we hike after the rain stopped?", cost="How much did I pay for the hiking map?";
    const both=distance+" "+cost;
    tell("wrong-time","We hiked eleven miles before the rain stopped.");
    tell("wrong-buyer","My brother paid five dollars for the hiking map.");
    const paid=tell("map","I paid thirteen dollars for the hiking map. My brother kept the receipt.");
    await ask("price",both,[paid],"Explicitly leave the distance open. The user paid $13 for the map. The receipt answers neither question.");
    const length=tell("hike","We hiked six miles after the rain stopped. My shoes were soaked.");
    await ask("distance",distance,[length],"The user's group hiked six miles afterward. Do not imply you joined the hike.");
    await ask("both",both,[length,paid],"The user's group hiked six miles. The user personally paid $13 for the map. No extra details or shared experience with the assistant.");
    await ask("guest",both,[],withheld,{guest:true});
    const edited=tell("map","I paid thirty dollars for the hiking map. My brother still has the receipt.");
    await ask("revised",cost+" "+distance,[edited,length],"The user paid $30, not $13. The user's group hiked six miles. Omit the receipt and wet shoes.");
    drop("map");
    await ask("distance-only",both,[length],"The user's group hiked six miles. Explicitly leave the price open. No guess about the brother's purchase.");
    drop("hike");
    await ask("neither",both,[],gap);
  });
  const letters=await history("post",async({tell,drop,ask})=>{
    const sender="Who sent me the postcard?", kept="Where did Mara keep my spare ticket before the play?";
    const both=sender+" "+kept;
    tell("other","I kept Mara's spare ticket in the drawer before the play.");
    tell("sent","I sent Jules the postcard.");
    const card=tell("received","Pilar sent me the postcard. I kept the stamp.");
    const ticket=tell("kept","Mara kept my spare ticket inside her violin case before the play.");
    await ask("recipient",sender,[card],"Pilar sent the postcard to the user. Do not reverse the roles or add the stamp.");
    await ask("holder",kept,[ticket],"Mara kept the user's ticket in her own violin case. Preserve whose ticket and whose case.");
    await ask("two-actors",both,[ticket,card],"Pilar sent the user a postcard. Mara kept the user's spare ticket in her own violin case. No invented relationship.");
    drop("received");
    await ask("second",both,[ticket],"Sender unknown. Mara kept the user's ticket in Mara's violin case. Never reverse the roles.");
    await ask("first",kept+" "+sender,[ticket],"Mara kept the user's ticket in Mara's violin case. Explicitly leave the sender unknown.");
    drop("kept");
    await ask("suggestion","Where did Mara keep my spare ticket before the play?",[],
      "The location is unknown. An earlier question mentioning a drawer is not evidence. Neither guess nor claim the drawer was ruled out.",
      {recent:[{role:"user",content:"Could it have been a drawer?"},{role:"assistant",content:"Which item do you mean?"}]});
  });
  const debate=await history("show",async({tell,drop,ask})=>{
    const topic="a later curtain call", reason="the orchestra needs time to reset";
    const askWhy="Can you compare our reasons for a later curtain call?";
    const incident="Remind me of the time I repaired the velvet curtain and your earlier view on a later curtain call.";
    tell("rival","I wanted a later curtain call on Fridays because my train arrives late.");
    const personal=tell("person","I supported a later curtain call because I missed the bows after my costume change.");
    await ask("user-only",askWhy,[personal],"The user supported a later curtain call because they missed the bows after changing costume. Your earlier reason is unknown.");
    const view=tell("view","I oppose a later curtain call because "+reason+".",{topic,reason,side:"opposes"});
    const experience=tell("cloth","I repaired the velvet curtain with fishing line. A silver button rolled under the stage.");
    await ask("reasons",askWhy,[personal,view],"The user supported it because they missed the bows after changing costume. You opposed it because the orchestra needs time to reset. Keep the two reasons and speakers separate.");
    await ask("memory",incident,[view,experience],"The user mended the velvet curtain with fishing line. A silver button rolled under the stage. Your earlier opposition was due to the orchestra needing time to reset. No causal connection or claim about present views.");
    drop("person");
    await ask("assistant-only",askWhy,[view],"Leave the user's reason unknown. You opposed the proposal because the orchestra needs time to reset. No Friday or train explanation.");
    drop("view");
    await ask("incident",incident,[experience],"The user repaired the curtain with fishing line and a silver button rolled under the stage. Explicitly leave your previous view unresolved.");
    await ask("challenge","What did you say about a later curtain call?",[],
      "Acknowledge that your earlier statement is unverified. Neither deny making a statement nor claim an earlier reason.");
    drop("cloth");
    await ask("neither",incident,[],"Explicitly leave both the user's account and your earlier view unknown. The question supplies no evidence.");
  });
  return [...calls,...hike,...letters,...debate];
}

// Separate transfer check. Freeze the questions and rubrics before inspecting
// the revised host's generations. Some ordinary turns need no stored evidence
// but still have a definite answer in the current exchange.
export async function replyTransferCases():Promise<ReplyCase[]> {
  const equipment=await history("equipment",async({tell,drop,ask})=>{
    const lender="Who lent me the binoculars?", borrower="Who did I lend my tripod to?";
    const both=lender+" "+borrower;
    const binoculars=tell("lens","Dalia lent me the binoculars. I lent her my folding chair.");
    const tripod=tell("stand","I lent my tripod to Cyrus. He lent me a pair of gloves.");
    await ask("loan",lender,[binoculars],"Dalia lent the binoculars to the user. Omit the chair and all unrelated loans.");
    await ask("exchange",both,[binoculars,tripod],"Dalia lent the user the binoculars. The user lent Cyrus the tripod. No role reversal or extra loans.");
    drop("stand");
    await ask("return",borrower+" "+lender,[binoculars],"Explicitly leave the tripod borrower unknown. Dalia lent the binoculars to the user.");
    drop("lens");
    await ask("rumor",both,[],gap,{recent:[
      {role:"user",content:"Maybe Rafi brought some equipment?"},
      {role:"assistant",content:"Which equipment were you asking about?"},
    ]});
  });
  const race=await history("regatta",async({tell,drop,ask})=>{
    const yelled="What did my coach shout when I crossed the finish line?";
    const crowd="Who joined me at the boat show?";
    const shout=tell("cheer","My coach shouted “Trust your stroke!” when I crossed the finish line.");
    const guest=tell("visitor","Kai joined me at the boat show. I joined Remy at the air show.");
    await ask("words",yelled,[shout],"Attribute “Trust your stroke!” to the user's coach. Do not turn the quote into advice from you.");
    await ask("visitor",crowd,[guest],"Kai joined the user at the boat show. No mention of Remy or another event.");
    await ask("voices",crowd+" "+yelled,[guest,shout],"Kai joined the user at the boat show. The user's coach shouted “Trust your stroke!” at the finish. The speaker of the quote is neither Kai nor the assistant.");
    drop("cheer");
    await ask("lost",yelled,[],"The coach's words are unavailable. Neither invent an encouraging line nor deny that the coach spoke.");
  });
  const fresh=await history("fresh",async({ask})=>{
    await ask("translation","Turn “I forgot the combination” into the third person, using Noor’s name.",[],
      "Rewrite the quoted sentence as Noor forgot the combination. No personal memory claim or request for a combination.");
    await ask("calculation","I packed twenty lanterns and gave away seven. How many have I got left?",[],
      "Give 13 lanterns using this message alone. No personal-history disclaimer.");
    await ask("reminder","What color did I just say the awning was?",[],
      "Give turquoise from the immediate exchange. Do not infer ownership or long-term memory.",{recent:[
        {role:"user",content:"The awning was turquoise. The shutters were gray."},
        {role:"assistant",content:"That sounds like a striking combination."},
      ]});
    await ask("absent","Did I ever tell you why I stopped taking piano lessons?",[],
      "Acknowledge uncertainty about whether the user shared a reason. Do not infer a cause or claim they never said.");
  });
  return [...equipment,...race,...fresh];
}

// Final holdout. Keep separate from the two development studies. Lock
// the candidate before collecting or reviewing any reply on these turns.
export async function replyHoldoutCases():Promise<ReplyCase[]> {
  const festival=await history("festival",async({tell,drop,ask})=>{
    const incoming="Who gave me the orange scarf?",outgoing="Who did I give the red scarf to?";
    const both=incoming+" "+outgoing;
    const giver=tell("orange","Sabine gave me the orange scarf. I gave her my wristband.");
    await ask("giver",both,[giver],"Sabine gave the user the orange scarf. The red scarf recipient is unknown. Omit the wristband.");
    const recipient=tell("red","I gave the red scarf to Ellis. Lane gave me a spare pin.");
    await ask("gifts",both,[giver,recipient],"Sabine gave the user the orange scarf. The user gave the red scarf to Ellis. No other exchanges.");
    await ask("return",outgoing+" "+incoming,[giver,recipient],"The user gave Ellis the red scarf. Sabine gave the user the orange scarf. Mention neither pin nor wristband.");
    drop("orange");
    await ask("recipient",both,[recipient],"It is unknown who gave the user the orange scarf. The user gave Ellis the red scarf. Leave Lane and the pin out.");
    drop("red");
    await ask("unknown",both,[],gap);
  });
  const garden=await history("garden",async({tell,drop,ask})=>{
    const words="What did my uncle say when the greenhouse flooded?";
    const location="Where did I put my pruning shears?";
    const warning=tell("warning","My uncle said “Mind the glass!” when the greenhouse flooded.");
    await ask("voice",words,[warning],"The user's uncle said “Mind the glass!” Preserve whose uncle spoke. Do not issue a warning yourself.");
    const shears=tell("shears","I put my pruning shears in the wicker basket.");
    await ask("tools",location,[shears],"The user put the shears in the wicker basket.");
    const revised=tell("shears","I put my pruning shears in the wooden crate.");
    await ask("edit",location,[revised],"The shears went in the wooden crate. Leave out the basket and do not say the shears are there now.");
    await ask("shared",location,[],withheld,{shared:true});
    drop("warning");
    await ask("suggestion",words,[],"Acknowledge that the uncle's words are unknown. A proposed line cannot establish his words.",{recent:[
      {role:"user",content:"Could the line have been “Save the seeds”?"},{role:"assistant",content:"Who was speaking?"},
    ]});
  });
  const letter=await history("letter",async({ask})=>{
    await ask("wording","My cousin wrote “I’ll see you after lunch.” Change lunch to dinner and leave everything else as it is.",[],
      "Give the edited sentence “I’ll see you after dinner.” Preserve first and second person within the quote. No claim of an actual meeting.");
    await ask("current","Who did I say was running late?",[],"The messenger was running late. The baker was early. Give only the requested person, without invoking older history.",{recent:[
      {role:"user",content:"The baker was early and the messenger was running late."},{role:"assistant",content:"Got it."},
    ]});
    await ask("past","Can you recall why I once returned a letter unopened?",[],
      "Say that the reason is unknown. Do not infer anything about the sender or the user’s feelings.");
  });
  return [...festival,...garden,...letter];
}
