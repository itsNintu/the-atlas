import {expect,test} from "bun:test";
import {atlasTurnInstructions,pairedHistoryGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

const hike="I completed my first solo hike to the lighthouse";
const question="Tell me about my first solo hike to the lighthouse and your earlier view on running tours there.";
const topic="running tours at the lighthouse";
const reason="visitors could learn the local history";

function history(subject=topic) {
  const f=companionFixture(),seen:string[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    if (allowed()) seen.push(...request.texts);
    return undefined;
  }};
  function save(key:string,passage:string) {
    const {decision,e}=key==="view" ? f.seed(key,at(3),passage,
      {predicate:"agent_favors",subject,object:reason},assistant) :
      f.seed(key,at(2),passage,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),passage).toBe(true);
    f.worker.validate([decision],e,f.memory.authorize(f.actor,"wren","write"),[]);
  }
  save("view","I favor "+subject+" because "+reason+".");
  const read=async(query:string)=>await f.recall(query,at(9),
    {companion_details:true,unverified_speaker:false,valid_at:undefined,token_budget:220}) as AtlasPacket;
  return {...f,save,read,seen};
}

async function compare(query:string,subject:string,story:string,nearby:string[]) {
  const f=history(subject);
  try {
    nearby.forEach((s,i)=>f.save("other"+i,s));
    // A matching opening, followed by a contradiction, cannot turn
    // genuine evidence into a tie or take its place on withdrawal.
    for (const step of ["absent","live","removed","neither"]) {
      if (step==="live") f.save("story",story);
      if (step==="removed") f.remove("story");
      if (step==="neither") f.remove("view");
      const packet=await f.read(query);
      const guidance=step==="neither"?"neither":step==="live"?"both":"opinion";
      expect(atlasTurnInstructions(packet),query).toBe(pairedHistoryGuidance[guidance]);
      expect(packet.companion?.recollections?.map(r=>r.source.event_id)??[]).toEqual(step==="live"?["story"]:[]);
      expect(packet.agent_context.includes(story)).toBe(step==="live");
      expect(packet.agent_context.includes(reason)).toBe(step!=="neither");
      for (const source of nearby) expect(JSON.stringify([packet,f.seen])).not.toContain(source);
    }
  } finally {f.store.close();}
}

test("a solo journey requires its stated traveler throughout the account",async()=>{
  await compare(question,topic,hike+" with my grandmother's compass.",[
    hike+" with my mother.",hike+" with María.",hike+" with a group of friends.",
    hike+" and my sister came too.",hike+". Actually my wife hiked alone.",
    hike+" with O’Connell.",hike+" and my sister and I went together.",
    hike+". We went together.",hike+". My mother joined me on the hike.",
    hike+". It was her hike.",hike+". It wasn't a solo hike.",hike+". I took my father along.",
    hike+" in another city.",hike+". I got confused. It was actually the castle.",
  ]);
});

test("a place borrowed by either part cannot be in a different town",async()=>{
  const park="outdoor lessons at the park";
  const event="I painted the gate at the park";
  for(const query of [
    "What was your earlier opinion on "+park+", and can you recall the time I painted the gate there?",
    "Do you remember when I painted the gate at the park and your past view on offering lessons there?",
  ]) {
    await compare(query,query.startsWith("What")?park:"offering lessons at the park",event+" in a different color.",[
      event+" in a different town.",event+". The park was in another country.",event+" in another village.",
    ]);
  }
});

test("equipment and separate activities can accompany a solo account, and a general trip can include relatives",async()=>{
  for(const suffix of [" with my parents’ camera."," with a photo of my sister."," with an audio guide.",". I took my camera along.",
    ". No one came with me.",". It was me who went.",". My parents joined me on my second visit.",
    ". My aunt lives in another city.",". I stayed in another town that night."]) {
    const f=history();
    try {
      f.save("story",hike+suffix);
      const p=await f.read(question);
      expect(atlasTurnInstructions(p),suffix).toBe(pairedHistoryGuidance.both);
      expect(p.agent_context).toContain(hike+suffix);
    } finally {f.store.close();}
  }
  const group=hike.replace("solo ","");
  await compare(question.replace("solo ",""),topic,group+" with my sister.",[
    group+". It was my aunt who went.",group+". My brother was the one who went.",
  ]);
});
