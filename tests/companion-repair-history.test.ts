import {expect,test} from "bun:test";
import {atlasTurnInstructions as guide,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const query="How did things change between us after I told you I felt hurt?";
const concern="You made a remark about my handwriting after I asked you to stop. I felt hurt and I couldn't trust you with that anymore.";
const acceptance="I accept your apology about the handwriting remark. I want to try again, slowly.";
const restored="I trust you again.";
const owner={unverified_speaker:false,companion_details:true};
const keys=(p:AtlasPacket)=>p.companion?.reflection?.observations?.map(row=>row.source.event_id)??[];
function history(){
  const f=companionFixture();
  const say=(id:string,day:number,content:string,options={})=>{
    const {decision,e}=f.seed(id,at(day),content,{},options);
    expect(companionEpisodeAllowed(decision,e),content).toBe(true);
  };
  const ask=async(q=query,extras={})=>{
    const p=await f.recall(q,at(30),{...owner,...extras}) as AtlasPacket;
    expect(p.tokens_used).toBe(memoryTokens(p.agent_context));
    expect(p.tokens_used).toBeLessThanOrEqual(p.token_budget);
    // A reference to the hurt is not an invitation to repeat the issue.
    expect(p.agent_context+guide(p)).not.toMatch(/handwriting|remark|Zuri|cousin/i);
    return p;
  };
  return {...f,say,ask};
}

test("a report of hurt and a tentative repair are separate dated steps",async()=>{
  const f=history();
  try {
    f.say("friend",1,"I felt hurt when Zuri mocked me.");
    f.say("before",2,restored);
    f.say("loss",4,concern);
    f.say("other",6,"I forgave my cousin for the handwriting remark. I felt relieved.");
    f.say("wrong",7,"I accept your apology about the handwriting lesson.");
    const alone=await f.ask();
    expect(keys(alone)).toEqual(["loss"]);
    expect(guide(alone)).toContain("hurt");
    expect(guide(alone)).toContain("with that");
    expect(guide(alone)).not.toMatch(/forgav|accepted|trust me again/i);
    f.say("right",10,acceptance);
    for (const tail of ["I felt hurt","I’d been hurt","I was hurt","I had been hurt"]) {
      const step=await f.ask(query.replace("I felt hurt",tail));
      expect(keys(step)).toEqual(["loss","right"]);
      expect(guide(step)).toContain("accepted my apology");
      expect(guide(step)).toContain("slowly");
      expect(guide(step)).not.toMatch(/forgav|trusted me again/i);
    }
    f.say("renewed",11,restored);
    const changed=await f.ask();
    expect(keys(changed)).toEqual(["loss","right","renewed"]);
    expect(guide(changed)).toContain("said you trusted me again");
    expect(guide(changed)).not.toMatch(/forgav|now trust|today you|fully/i);
    for(let token_budget=0;token_budget<=changed.tokens_used+1;token_budget++){
      const p=await f.ask(query,{token_budget});
      expect(keys(p)).toEqual(token_budget<changed.tokens_used?[]:keys(changed));
    }
    f.remove("right");
    expect(keys(await f.ask())).toEqual(["loss"]);
    f.remove("loss");
    expect(keys(await f.ask())).toEqual([]);
  } finally {f.store.close();}
});

test("the event, its participants and chronology must survive counterevidence",async()=>{
  for(const alt of ["your handwriting remark about Zuri","her handwriting remark","the remark about my old handwriting",
     "the handwriting remark at lunch","the comment about my handwriting","that","the handwriting remark, but I haven't forgiven you"]) {
    const f=history();
    try {
      f.say("first",1,concern);
      f.seed("disputed",at(2),"I accept your apology about "+alt+".");
      expect(keys(await f.ask()),alt).toEqual(["first"]);
    } finally {f.store.close();}
  }
  for (const [id,problem] of [["also",concern.replace("handwriting","drawing")],
      ["correct","I was mistaken. You didn't hurt me. I feel relieved."],["withdraw","I take back what I said about being hurt. I'm sorry."]]){
    const f=history();
    try {
      f.say("first",1,concern);
      f.say("step",3,acceptance);
      f.say(id,4,problem);
      expect(keys(await f.ask()),id).toEqual([]);
    } finally {f.store.close();}
  }
  for (const day of [1,2]){
    const f=history();
    try {
      f.say("first",2,concern);
      f.say("step",day,acceptance);
      f.say("later",3,restored);
      expect(keys(await f.ask())).toEqual(["first"]);
    } finally {f.store.close();}
  }
});

test("a relationship review requires a direct, original report from the authorized speaker",async()=>{
  const f=history();
  try {
    f.seed("echo",at(1),concern,{},assistant);
    f.say("step",2,acceptance);
    expect(keys(await f.ask())).toEqual([]);
    f.say("actual",5,concern);
    for (const restriction of [{companion_details:false},{conversation_scope:"thread"},{reply_style:"task"},
        {session_start:true},{withhold_history:true},{recent_context:[{role:"user",content:"My class can see our conversation."}]}])
      expect(keys(await f.ask(query,restriction))).toEqual([]);
    for (const what of ["you told me I felt hurt","I told her I felt hurt","I told you she felt hurt","I told you I felt hurt in a game","I told you I'd hurt you"])
      expect(keys(await f.ask(query.replace("I told you I felt hurt",what)))).toEqual([]);
    f.event("actual",concern,at(6),{revision:2});
    expect(keys(await f.ask())).toEqual([]);
  } finally {f.store.close();}
});

test("trust questions keep the speaker and the whole object and leave qualified reports alone",async()=>{
  const f=history();
  try {
    f.say("loss",4,"You criticized my blue jacket. I felt hurt and I couldn't trust you with that anymore.");
    f.say("forgiven",6,"I forgive you for criticizing my blue jacket.");
    const ask="How did my trust in you change after you criticized my blue jacket?";
    const check=async(phrase:string)=>{
      const p=await f.ask(phrase);
      expect(p.agent_context+guide(p)).not.toContain("jacket");
      return p;
    };
    for (const altered of [ask.replace("you criticized","I criticized"),ask.replace("blue","black"),
        ask.replace("blue ",""),ask.replace("my trust in you","your trust in me")]){
      expect(keys(await check(altered))).toEqual([]);
    }
    const explicit=await check(ask);
    expect(keys(explicit)).toEqual(["loss","forgiven"]);
    expect(guide(explicit)).toContain("forgave me");
    expect(guide(explicit)).not.toContain("accepted my apology");
    for(const [i,line] of ["I trust you again, but only at work.","I trust you again. I appreciate how you kept pretending to care."].entries()){
      f.say("qualified"+i,9,line);
      expect(keys(await check(ask))).toEqual(keys(explicit));
      f.remove("qualified"+i);
    }
    f.say("confirmed",11,"I trust you again. Thank you for listening.");
    expect(keys(await check(ask))).toEqual(["loss","forgiven","confirmed"]);
    f.store.run("UPDATE memory_events SET content=NULL,metadata_json='{}' WHERE event_id='loss'");
    expect(keys(await check(ask))).toEqual([]);
  } finally {f.store.close();}
});
