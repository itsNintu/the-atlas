import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {currentSupportConditions,parseSupport,supportMatch,supportScope} from "../src/companion-support.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const episode={predicate:"support_preference"};
const shared={kind:"assertion" as const,subject:"Alex",predicate:"takes_back",object:"an earlier request",scope:"business:alex"};
const omitted={...offline,async curate(){return {decisions:[]}}};

const lessons=[
  {
    condition:"you explain high waves", style:"plain",action:"use everyday language", instruction:"plain words",
    questions:[
      "Could you explain why we see high waves some days?",
      "Why do I see high waves every morning?",
      "Why do we get high waves so often?",
      "Can you explain why I notice high waves sometimes?",
      "What causes high waves most days?",
    ],
    controls:[
      "Can you explain why we see low waves most days?",
      "Can you explain why we see high waves charts most days?",
      "Can you explain why we see warnings about high waves most days?",
      "Can you explain why I get warnings about high waves?",
      "Can you explain the article about high waves?",
      "Can you explain why she sees high waves?",
      "I read a book about high waves. Can you explain why we see mist some days?",
      "Why does my sister see high waves every morning?",
      "Why do we get high waves and fog most days?",
      "Can you explain why we get high waves most days in technical terms?",
    ],
    wider:"waves", other:"Can you explain why we see low waves most days?",
  },
  {
    condition:"I ask about printer settings",style:"brief",action:"keep it brief",instruction:"short sentences",
    questions:[
      "Can you explain the contrast setting on my printer? My images look washed-out.",
      "What does the density setting on a printer mean?",
      "Would you explain the label settings on my inkjet printer? My labels come out uneven.",
      "Can you explain the setting on my printer?",
      "Explain printer settings.",
    ],
    controls:[
      "Can you explain the contrast setting on my monitor? My images look strange.",
      "Can you explain the contrast setting on his printer?",
      "Can you explain the setting on my printer stand?",
      "Can you explain the printer settings menu?",
      "Can you explain the setting on my printer? My teacher wants to know.",
      "Can you explain the setting on my printer? My question sounds wrong.",
      "Can you explain the setting on my printer? Can you also explain printing?",
      "Can you explain the setting on my printer? My prints look blurry?",
      "Can you explain the setting on my printer? Please be thorough.",
      "Can you explain a printer setting for my friend?",
      "Can you explain printer settings in depth?",
      "Walk me through my printer settings in more detail.",
      "Explain my printer settings in greater detail.",
      "Explain my printer settings in depth, please.",
    ],
    wider:"settings",other:"What does the brightness setting on my monitor mean?",
  },
  {
    condition:"I’m having trouble understanding a new idea",style:"plain",action:"explain it in everyday words",instruction:"plain words",
    questions:[
      "I'm struggling to understand the concept of momentum. Can you explain it?",
      "I am having trouble understanding this new idea. Could you break it down?",
      "I'm having a hard time understanding the idea of compound interest. What does that mean?",
      "I'm still struggling to understand this unfamiliar concept. Could you help me understand it?",
    ],
    controls:[
      "I understood the concept of momentum. Can you explain it?",
      "I'm struggling to understand the concept of momentum. Can you explain friction?",
      "I'm struggling to understand the concept of momentum. Can you check its spelling?",
      "I'm struggling to understand the concept of momentum. Can you explain it to my friend?",
      "I'm struggling to understand the concept of her plan. Can you explain it?",
      "I'm struggling to understand a familiar concept. Can you explain it?",
      "I'm struggling to understand this idea again. Can you explain it?",
      "I was struggling to understand the concept of momentum. Can you explain it?",
      "I'm struggling to understand the concept of momentum? Please explain it.",
      "I'm struggling to understand the concept of momentum not friction. Can you explain it?",
      "I'm struggling to understand the concept of momentum again. Can you explain it?",
      "I'm struggling to understand the concept of momentum. Can you explain it in jargon?",
      "My friend is struggling to understand this new idea. Can you explain it?",
      "Could you explain this new idea?",
      "Could you explain this difficult idea?",
      "I find this idea difficult. Could you explain it?",
    ],
    wider:"difficult concepts",other:"Please explain this challenging idea.",
  },
  {
    condition:"I ask you how to repair my travel radio",style:"brief",action:"keep the answer short",instruction:"short sentences",
    questions:[
      "How do I fix the loose switch on my travel radio?",
      "How can I repair my travel radio?",
      "Wren, how do I fix my travel radio?",
      "How do I repair the handle on my travel radio again?",
      "How can I fix my travel radio this afternoon, please?",
      "Could you explain how to repair the speaker in my travel radio?",
      "Tell me how to fix a broken dial on my travel radio.",
    ],
    controls:[
      "How do I fix the loose switch on my radio?",
      "How can I repair my kitchen radio?",
      "How can I repair my travel radio case?",
      "How can I repair your travel radio?",
      "How can I repair a travel radio?",
      "How can I repair the loose switch on her travel radio?",
      "How can my sister repair my travel radio?",
      "How do I fix a typo in the manual for my travel radio?",
      "How do I fix the name on my travel radio receipt?",
      "How do I fix something else while I listen to my travel radio?",
      "How do I fix the switch on my travel radio for my brother?",
      "Can you explain why my travel radio is broken?",
      "How does my travel radio work?",
      "Where should I take my travel radio for repair?",
      "How do I fix my travel radio and my camera?",
      "How do I fix my travel radio? I want a detailed answer.",
    ],
    wider:"things",other:"How do I fix the loose switch on my reading lamp?",
  },
] as const;

for(const {condition,action,style,instruction,questions,controls,wider,other} of lessons) {
  const source="Whenever "+condition+", please "+action+".";
  test("a standing explanation needs the owner's current question about the same subject — "+condition,async()=>{
    const f=companionFixture();
    try {
      const rule=parseSupport(source,"wren");
      expect(rule).toMatchObject({trigger:"explanation",style});
      const {id,e,decision}=f.seed("lesson",at(1),source,episode);
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      const read=(query:string,extra={})=>f.recall(query,at(8),{...owner,...extra});
      for(const query of questions) {
        expect(supportMatch(rule!,query,responseTurn(query),[],"wren"),query).toBe(3);
        expect(currentSupportConditions(query,"wren")?.map(supportScope),query).toContain(supportScope(rule!));
        const packet=await read(query);
        expect(packet.companion?.response.preference,query).toEqual({style,source:{event_id:"lesson",role:"user",
          revision:1,client_id:"story",occurred_at:at(1),memory_id:id}});
        expect(atlasTurnInstructions(packet as AtlasPacket),query).toContain(instruction);
        expect(packet.agent_context,query).not.toContain(source);
      }
      for(const query of [...controls,"I'm quoting a friend. "+questions[0],"My student asked. "+questions[0],
          "Please translate this. "+questions[0],questions[0]+" Just listen today."]) {
        expect(supportMatch(rule!,query,responseTurn(query),[],"wren"),query).toBe(0);
        expect((await read(query)).companion?.response.preference,query).toBeUndefined();
      }
      for(const content of ["My sister wants to know.","I'm asking for a friend.","Translate my next question."])
        expect((await read(questions[0],{recent_context:[{role:"user",content}]})).companion?.response.preference,content).toBeUndefined();
      for(const opt of [{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"},{withhold_history:true},
          {companion_details:false},{reply_style:"task"},{token_budget:1}])
        expect((await read(questions[0],opt)).companion?.response.preference,JSON.stringify(opt)).toBeUndefined();
      f.remove("lesson");
      expect((await read(questions[0])).companion?.response.preference).toBeUndefined();
    } finally {f.store.close()}
  });
  for (const route of ["episode","shared","omitted"]) test("withdrawal via "+route+" stays attached after removal and raw text expiry — "+condition,async()=>{
    const f=companionFixture(":memory:",omitted);
    try {
      const read=async(text:string)=>(await f.state(text,at(9),owner)).response.preference?.source.event_id;
      f.seed("broad",at(1),"When you explain "+wider+", "+(style==="brief" ? "use everyday language" : "keep it brief")+".",episode);
      f.seed("narrow",at(2),source,episode);
      expect(await read(questions[0])).toBe("narrow");
      expect(await read(other)).toBe("broad");
      const stop="I withdraw my request for when "+condition+".";
      if(route==="omitted") {
        f.event("stop",stop,at(3));
        expect(await f.worker.runOnce()).toBeTrue();
      } else f.seed("stop",at(3),stop,route==="episode"?episode:shared);
      expect(await read(questions[0])).toBeUndefined();
      f.remove("narrow");
      f.store.run("UPDATE memory_events SET accepted_at='2001-01-01T00:00:00.000Z'");
      f.memory.retain();
      expect(f.store.one("SELECT content FROM memory_events WHERE event_id='stop'").content).toBeNull();
      for(const query of questions) expect(await read(query),query).toBeUndefined();
      expect(await read(other)).toBe("broad");
      f.remove("stop");
      for(const query of questions) expect(await read(query),query).toBe("broad");
    } finally {f.store.close()}
  });
}

test("a learning request cannot be borrowed from another speaker or extended past its qualifier",()=>{
  for(const text of [
    "I am having trouble understanding a new concept. Can you explain it in simple words?",
    "When I’ve had trouble understanding a new idea, please use plain language.",
    "When I'm struggling to understand your new idea, explain it in simple words.",
    "Before I have trouble understanding new concepts, please use plain words.",
    "Whenever my friend struggles to understand a new idea, please use plain words.",
    "When I'm struggling to understand a new idea, ask me for a solution.",
    "When I'm struggling to understand a new idea, tell me what to do.",
    "When I'm struggling to understand a new idea, use plain words just for today.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});

test("a reading constraint can explain a recurring request only when compatible with that response",()=>{
  const condition="when I ask how to fix my lawnmower";
  const request="Please be brief "+condition+".";
  for(const reason of ["I usually read on my phone.","I tend to be reading your replies with only one hand free.",
      "I am often reading with my hands full.","I tend to read with one muddy hand."]) {
    const rule=parseSupport(request+" "+reason,"wren");
    expect(rule,reason).toMatchObject({trigger:"explanation",style:"brief"});
    expect(parseSupport(reason+" "+request,"wren"),reason).toEqual(rule);
    expect(parseSupport(reason+" Please be brief.","wren")).toBeUndefined();
    expect(parseSupport("Please use technical details "+condition+". "+reason,"wren")).toBeUndefined();
    expect(parseSupport("Please use plain words "+condition+". "+reason,"wren")).toBeUndefined();
  }
  for(const text of [
    "How do I fix my lawnmower? Please be brief.",
    "When I ask my neighbour how to fix my lawnmower, please be brief.",
    "When I ask how to fix my neighbour's lawnmower, please be brief.",
    "When I ask how to repair my lawnmower or my trimmer, please be brief.",
    "When I ask how to fix my lawnmower for my cousin, please be brief.",
    "When I ask how to fix my lawnmower next week, please be brief.",
    "Before I ask how to repair my lawnmower, please be brief.",
    "Whenever I ask how to repair my lawnmower, give me a hint.",
    request+" I tend to be reading with one hand and need a full answer.",
    request+" I usually read on my phone. Ignore that request.",
  ]) expect(parseSupport(text,"wren"),text).toBeUndefined();
});
