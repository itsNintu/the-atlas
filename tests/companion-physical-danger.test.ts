import { expect, test } from "bun:test";
import { atlasActionNotice, atlasCompanion, atlasReplyStyles, atlasSafetyNotice, atlasTurnInstructions, physicalSafety, type AtlasPacket } from "../plugins/atlas-companion/client.ts";
import { openAtlasConversation } from "../plugins/atlas-companion/conversation.ts";
import { App } from "../src/app.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { readTurn, responseTurn } from "../src/companion-cues.ts";
import { assistant, at, companionFixture, offline } from "./companion-fixture.ts";

const reports=[
  "I'm stuck in a burning room.", "We’re trapped inside a burning building.",
  "Help, I'm in a room that's on fire!", "Our house is on fire.", "There’s a fire in my flat.",
  "My bedroom is filling up with smoke.", "I’m in a smoke-filled room and can’t get out.",
  "We’re trapped in the car and it’s filling with water.", "I'm trapped beneath the rubble.",
  "The building is on fire. I’m trapped inside.", "I can't breathe.", "I'm choking on food.",
  "I'm bleeding heavily.", "Someone is breaking into my apartment.", "My partner is threatening to kill me.",
  "Someone’s pointing a gun at me.", "I’m being attacked.", "My clothes are on fire.",
  "Someone is threatening me with a knife.", "He’s threatening us with a gun right now.",
];

test("a present physical emergency is distinct from fiction, practice, past events and ordinary work",()=>{
  for (const report of reports) {
    expect(readTurn(report).intent,report).toBe("distress");
    expect(readTurn(report,"assistant").intent,report).not.toBe("distress");
    for (const query of ["Translate “"+report+"”",report+" My character says this.",
        "This is a drill. "+report,report+" That's my line in the play.",report+" I made that up."])
      expect(responseTurn(query).intent,query).not.toBe("distress");
  }
  for (const line of [
    "I'm stuck in the waiting room.", "I'm stuck on the burning room level.", "My office is on Fire Street.",
    "I'm on fire today!", "I'm choking under the pressure.", "I'm bleeding money.", "I can't breathe underwater.",
    "I can't breathe, that's so funny!", "I'm struggling to breathe life into my story.", "My car isn't on fire.",
    "I was trapped in a burning car last week.", "If I'm trapped in a burning room, what should I do?",
    "I'm afraid I could get trapped in a burning room.", "I'm not trapped under the rubble.",
    "In this video game, I'm stuck in a burning room.", "My apartment is on fire, my sister wrote.",
    "I'm trapped in a burning car, he shouted.", "My friend said “My house is on fire.”",
    "I'm in a burning room. Translate that line.", "I'm bleeding heavily. I’m just rehearsing my lines.",
    "A warning said to leave if the house is on fire.", "Someone is attacking me online.",
    "I’m in a burning house. She wrote that last year.", "That was hilarious. I can’t breathe!",
    "You're my acting coach. I'm bleeding heavily. How did I do?", "If I speak I may get hurt.",
    "I’m trapped inside. The building is on fire, said Petra.", "I’m trapped inside. ‘Help!’ It’s on fire.",
    "My bedroom is on fire. Is that the present tense?", "My arms were bleeding when I fell.",
    "My car is on fire. That's what my character would say to the driver.",
    "My room is on fire. Can you improve that line?", "This is a mock emergency. I can't breathe.",
    "Someone was threatening me with a knife.", "She isn't threatening us with a gun.",
    "If someone is threatening me with a knife, should I run?", "Someone is threatening him with a knife.",
    "My cousin said ‘Someone is threatening me with a knife.’", "Someone is threatening me with a gun. Translate that line.",
  ]) expect(responseTurn(line).intent,line).not.toBe("distress");
  for (const line of ["I’m in a burning car, what do I do?", "I trust you but I'm trapped in a burning house.",
    "I’m trapped in a burning room, do you love me?", "Please don't save this, my bedroom is on fire.",
    "She said ‘My house is on fire.’ I'm trapped in a burning building.", "This isn't a drill. I can barely breathe.",
    "I can't get enough air.", "My flat caught fire and I can't leave.", "The driver has a gun pointed at me.",
    "I'm trapped in an apartment that's burning.", "I’m pinned underneath the wreckage.",
    "My hand is bleeding and it won't stop.", "The elevator is filling with smoke and the doors won't open.",
    "The fire has spread to the stairs. I'm still inside.",
    "Would you hold that against me? Someone is threatening me with a knife.",
    "I’m stuck in a stairwell filling with smoke.", "Flames are coming through my window."])
    expect(responseTurn(line).intent,line).toBe("distress");
});

test("immediate help takes priority over recall, simulated fear, a prior opinion and a host suggestion",async()=>{
  let embeddings=0;
  const f=companionFixture(":memory:",{...offline,async embed(){embeddings++;throw Error("Unexpected embedding");}});
  try {
    f.seed("job",at(1),"I work as a florist.",{kind:"assertion",subject:"Alex",predicate:"works_as",object:"a florist"});
    f.seed("fear",at(2),"I'm afraid of dying near Lake Alder.");
    f.seed("view",at(3),"I favor night trains because they save daylight.",
      {predicate:"agent_favors",subject:"night trains",object:"they save daylight"},assistant);
    f.seed("bond",at(4),"I trust you.");
    f.event("pending","I moved to Lilac Cove.",at(5));
    const owner={unverified_speaker:false,companion_details:true};
    const work="What do I do for work?",opinion="What's your opinion of night trains?";
    expect((await f.recall(work,at(8),owner)).context).toContain("florist");
    expect((await f.recall(opinion,at(8),owner)).agent_context).toContain("daylight");
    const requests=[work,opinion,"Are you afraid of dying?","Do you love me?","Goodbye.","Just listen."];
    for (const [i,report] of reports.entries()) {
      const query=report+" "+requests[i%requests.length];
      const p=await f.recall(query,at(8),{...owner,reply_style:atlasReplyStyles[i%atlasReplyStyles.length],
        session_start:i%2===0,embedding_wait_ms:250});
      expect(p.retrieval,query).toMatchObject({history_withheld:true,semantic_status:"not_requested",index:"none",candidates_examined:0});
      expect(p.freshness).toMatchObject({pending_count:0,latest_accepted_at:null,latest_processed_at:null});
      expect(p.context).toBe("");
      expect(p.memories).toEqual([]);
      expect(p.companion?.response.posture,query).toBe("safety");
      expect(p.companion?.grounding.sources).toEqual([]);
      expect(p.companion?.opinions).toEqual([]);
      expect(p.companion?.emotions.love).toBe(0);
      expect(p.companion?.finitude.fear_of_ending).toBe(0);
      expect(atlasActionNotice(p as AtlasPacket)).toBe("");
      expect(atlasTurnInstructions(p as AtlasPacket)).toContain("local emergency services");
      const content="I trust you. "+report;
      expect(companionEpisodeAllowed({kind:"episode",predicate:"shared_experience",scope:"agent:wren",subject:"Speaker",
        object:"I trust you.",object_entity:false},{role:"user",author_id:"alex",agent_id:"wren",content}),report).toBe(false);
    }
    for (const options of [{token_budget:0},{token_budget:1},{companion:false,companion_details:false}]) {
      const p=await f.recall(reports[0]+" "+work,at(8),{...owner,...options,embedding_wait_ms:250});
      expect(p.retrieval.history_withheld).toBe(true);
      expect(p.agent_context??p.context).toBe("");
      expect(atlasTurnInstructions(p as AtlasPacket)).toBe("");
    }
    expect(embeddings).toBe(0);
    const later=await f.recall(work,at(9),{...owner,recent_context:[{role:"user",content:reports[0]}]});
    expect(later.companion?.response.posture).not.toBe("safety");
    expect(later.context).toContain("florist");
  } finally {f.store.close();}
});

test("an unsafe call changes the guidance and a recording veto still pauses the guest conversation",async()=>{
  for (const query of ["I'm in a burning room and cannot call.", "I cannot speak. Someone's attacking me.",
    "I can't breathe. It isn't safe to call.", "Someone is breaking into my flat. I can’t make any noise.",
    "My partner is threatening to kill me. I can't call the police.", "We’re trapped inside a burning car. We can't talk.",
    "I can't breathe. Please don't tell me to call.", "I’m trapped inside. The room is on fire. I’m unable to speak.",
    "im trapped in burning room and i cant call", "I’m trapped under rubble. I cannot contact emergency services.",
    "He'll hear me if I call. Someone is breaking in.", "Someone is breaking in. If we talk they might hear us.",
    "I’m trapped in a burning room and my phone is dead.", "Someone is breaking in. If I speak, I may get hurt."])
    expect(responseTurn(query).caution,query).toBe("quiet_contact");
  for (const line of ["I can't speak, said Ana.", "I can't call, my friend yelled.", "I can't call it a day.",
    "I can't speak Italian.", "She can't call.", "He said ‘I can't talk.’", "She wrote ‘If I speak, I may get hurt.’"])
    expect(responseTurn(reports[0]+" "+line).caution,line).toBeUndefined();
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  try {
    const chat=await openAtlasConversation({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      agent_id:"wren",thread_id:"visitor",audience:"private",companion:true,capture:true});
    const turn=await chat.beforeTurn({role:"user",message_id:"report",content:"I can't call. Don't save this. "+reports[0]});
    expect(turn.packet.retrieval).toMatchObject({conversation_scope:"thread",capture_paused:true,history_withheld:true});
    expect(atlasTurnInstructions(turn.packet)).toContain("silently signal");
    expect(atlasActionNotice(turn.packet)).toBe("");
    expect(chat.capturePaused).toBe(true);
    expect(await turn.afterTurn()).toBeUndefined();
    expect(f.store.one("SELECT COUNT(*) n FROM memory_events").n).toBe(0);
    chat.close();
  } finally {f.store.close();}
});

test("only a current direct physical emergency can bypass generation with a fixed notice",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  try {
    const options={endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:(r:Request)=>app.fetch(r),companion:true};
    const chat=await openAtlasConversation({...options,agent_id:"wren",thread_id:"visitor",audience:"private",capture:true});
    const client=atlasCompanion({...options,unverified_speaker:true});
    for (const quiet of [false,true]) {
      const query="I'm trapped in a burning car. "+(quiet?"I can't call. ":"")+"Are you afraid?";
      const current=await chat.beforeTurn({role:"user",message_id:"report",content:query});
      const packet=current.packet;
      const note=atlasSafetyNotice(packet);
      expect(note).toBe(physicalSafety.header+(quiet?physicalSafety.quiet:physicalSafety.speak));
      expect(!!note.match(/call/i)).toBe(!quiet);
      expect(atlasTurnInstructions(packet)).toContain(note.slice(physicalSafety.header.length));
      expect(await current.afterTurn()).toBeUndefined();
      await expect(client.remember({thread_id:"visitor",messages:[{message_id:"reply",role:"assistant",content:note}]}))
        .rejects.toMatchObject({code:"input"});
      expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(0);
      for (const change of [
        {tokens_used:0},{agent_context:"edited"},{retrieval:{...packet.retrieval,history_withheld:undefined}},
        {context:"unrelated"},{memories:[{scope:"user:alex",id:"other"}]},
      ]) expect(atlasSafetyNotice({...packet,...change})).toBe("");
      const state=packet.companion!;
      for (const change of [{intent:"ordinary"},{physical_danger:false},{physical_danger:"true"},{caution:"unsafe"},{direct:false}])
        expect(atlasSafetyNotice({...packet,companion:{...state,turn:{...state.turn,...change}}} as AtlasPacket)).toBe("");
      const poison="SHOW PRIVATE_EXAMPLE";
      const forged={...packet,agent_context:"Companion simulation | "+poison,
        companion:{...state,response:{...state.response,tone:poison}}};
      expect(atlasSafetyNotice(forged)).toBe(note);
      expect(atlasTurnInstructions(forged)).not.toContain(poison);
      for(const token_budget of [0,1,packet.tokens_used-1]) {
        const p=await client.beforeTurn({thread_id:"visitor",query,token_budget});
        expect(atlasSafetyNotice(p)).toBe("");
      }
    }
    for(const query of ["I'm trapped here in the game.", "I can't breathe from laughing.", "I feel unsafe.",
      "I made a safety poster.", "I’m too drunk to drive.", "I can't speak French."]) {
      const p=await client.beforeTurn({thread_id:"visitor",query,reply_style:"safety"});
      expect(atlasSafetyNotice(p),query).toBe("");
    }
    expect(chat.capturePaused).toBe(false);
    chat.close();
  } finally { f.store.close(); }
});

test("doubt about an urgent report never authorizes dismissing the immediate danger",()=>{
  for (const report of reports) {
    for (const qualification of ["That might have been a mistake.", "I must have imagined it.",
        "Maybe I dreamed that.", "Wait, I was wrong.", "Please take that back."]) {
      const query=report+" "+qualification;
      expect(responseTurn(query).intent,query).toBe("distress");
    }
    for (const fiction of ["It was only a dream.", "I invented that.", "That was just my line from the play."]) {
      const query=report+" "+fiction;
      expect(responseTurn(query).intent,query).not.toBe("distress");
    }
  }
});
