import {expect,test} from "bun:test";
import {atlasTurnInstructions,practicalGuidance,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {readTurn,responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture,offline} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220};
const vent="Can I vent? I stayed late and my colleagues took all the credit.";
const change="For today I'd actually like some advice.";
const question="How could I bring it up without sounding angry?";
const changed=vent+" "+change+" "+question;
const worry="I'm nervous about my speech.";
const tip="This time, could you go straight to a practical tip for getting through the first few seconds?";

test("a request for help unwinding uses this turn alone and expires before the next check-in",async()=>{
  const f=companionFixture();
  try {
    const report="I've had a difficult day at school.";
    const ask=report+" Are you around?";
    const advice=report+" Could you keep it serious tonight and suggest one way to relax?";
    const read=(q:string,flags={})=>f.recall(q,at(4),{...owner,...flags});
    f.seed("place",at(1),"My school is on Lake Avenue.",{kind:"assertion",subject:"Alex",predicate:"school",object:"on Lake Avenue"});
    f.seed("style",at(2),"When I have a difficult day at school, please ask me if I'm up for a joke first.",{predicate:"support_preference"});
    const saved=async()=>expect((await read(ask)).companion?.response.preference?.style).toBe("ask_joke");
    expect((await read("Where is my school?")).context).toContain("Lake Avenue");
    await saved();
    for(const query of [advice,report+" Please suggest a way to wind down.",report+" No jokes today. Help me unwind.",
        "I'm having a rough day. Can you help me relax?", "I've had a hard day at the bakery. How can I unwind tonight?",
        "I had a tough day at work today. Can you help me find one simple way to decompress?",
        "Today was a bad day. I'd like one idea to help me unwind.",
        "I had a bad day at school. What's one thing I could do to switch off?",
        "I'm having a difficult day at work. Can you keep it serious tonight and help me find one way to unwind?"]) {
      expect(responseTurn(query,false,"wren"),query).toMatchObject({intent:"advice",direct:true,practical_help:true});
      for (const companion of [false,true]) {
        const p=await read(query,{companion,companion_details:companion});
        expect(p.retrieval,query).toMatchObject({history_withheld:true,index:"none",candidates_examined:0,semantic_status:"not_requested"});
        expect(p.context).toBe("");
        expect(p.memories).toEqual([]);
        expect(p.companion?.response.preference).toBeUndefined();
        if (companion) expect(atlasTurnInstructions(p as AtlasPacket),query).toBe(practicalGuidance.guide);
      }
    }
    for (const flags of [{recent_context:[{role:"user",content:"Check the grammar of my next statement."}]},
        {recent_context:[{role:"assistant",content:"Translate the next sentence."}]},{reply_style:"listen"},{token_budget:0}]) {
      const p=await read(advice,flags);
      expect(p.retrieval.history_withheld).toBeTrue();
      expect(atlasTurnInstructions(p as AtlasPacket)).not.toBe(practicalGuidance.guide);
    }
    await saved();
    expect((await read("Where is my school?")).context).toContain("Lake Avenue");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(2);
  } finally { f.store.close(); }
});

test("a difficult day does not turn a topic, report or refusal into permission for advice",()=>{
  const request="Can you help me unwind?";
  const report="I'm having a hard day.";
  for (const q of ["My sister is having a hard day. "+request,"I had a hard day at school last year. "+request,
      "I'm having a hard day? "+request,"We're having a hard day. "+request,
      "Translate this. "+report+" "+request,report+" Jo, "+request,report+" She said, “"+request+"”",
      report+" I can help you unwind.",report+" Can you help me unwind the wire?",
      report+" Could you help me decompress this file?",report+" Help me relax the rules.",
      report+" Do you remember how I used to unwind?",report+" Please just listen. "+request,
      report+" No advice. "+request,report+" "+request+" Don't give me advice.",
      report+" Can you tell me a joke so I can relax?",report+" I might ask for help unwinding tonight."])
    expect(responseTurn(q,false,"wren").practical_help,q).toBeUndefined();
});

test("asking for a way to relax can include time, place or a short form of the day's report",async()=>{
  const f=companionFixture();
  try {
    f.seed("place",at(1),"My school is on Lake Avenue.",{kind:"assertion",subject:"Alex",predicate:"school",object:"on Lake Avenue"});
    for (const q of [
      "Today has been frustrating. How could I decompress this evening?",
      "My day was really stressful. Can you give me a couple of tips for relaxing before bed?",
      "I've had an awful day. No jokes, please. Tell me how to relax for a bit.",
      "I've just had a really hard day. Could you walk me through a short wind-down routine?",
      "Today was exhausting. What's one quick way for me to switch off at home?",
      "I'm still stressed after a tough day at school. Help me find a way to settle down.",
      "I've had a tiring day at school. Is there anything I can do to unwind tonight?",
      "I had a frustrating day at school. How do I wind down? Please keep it simple.",
      "What a rough day. Any suggestions for unwinding?",
      "I've had a bad day. How can I relax for the next five minutes?",
      "It's been a tough day of back-to-back calls. Can you guide me through something calming for a minute?",
      "I'm feeling tired after a long day of travel. Can you help me relax?",
      "I'm drained after a full day of meetings. Please give me a way to unwind while I wait here.",
      "I've had one of those days. I need tips for winding down. What would you suggest?",
      "I spent all day driving and I'm worn out. Could you suggest a simple way to unwind at home?",
    ]) {
      expect(responseTurn(q,false,"wren"),q).toMatchObject({intent:"advice",direct:true,practical_help:true});
      for (const companion of [true,false]) {
        const p=await f.recall(q,at(3),{...owner,companion,companion_details:companion});
        expect(p.retrieval,q).toMatchObject({history_withheld:true,index:"none",candidates_examined:0});
        expect(p.context,q).toBe("");
        if (companion) expect(atlasTurnInstructions(p as AtlasPacket),q).toBe(practicalGuidance.guide);
      }
    }
    expect((await f.recall("Where is my school?",at(3),owner)).context).toContain("Lake Avenue");
  } finally { f.store.close(); }
});

test("a self-contained request must name the speaker's own goal, even with a difficult day",()=>{
  const query="How could I decompress this evening?";
  for(const q of [
    "My daughter's day was stressful. "+query,"Today was difficult for the others. "+query,
    "It was a rough day back in July. "+query,"Today wasn't a hard day. "+query,
    "I'm worried tomorrow will be a bad day. "+query,"Today has been stressful. Don't offer advice. "+query,
    "I'm still stressed after a tough day at school. Can you remind me how I used to relax?",
    "My day was rough. Tell me how to unwind a watch before bed.",
    "I've had an awful day. Any ideas for switching off the lights?",
    "I had a rough day. Can you help my friend relax for a moment?",
    "My day was bad. What's one thing I can do to help my dog settle down?",
    "Today was stressful. How can I wind down the company?",
    "Today was exhausting. Is there anything I can do to relax the schedule?",
    "Today has been rough. Could you make a playlist called Help Me Unwind?",
    "Today was rough. I'm planning a routine to relax before bed.",
    "Today has been stressful. "+query+" That's the line I need you to correct.",
    "Today was frustrating. How should I tell her how to switch off?",
    "What a bad day. Tell me how to get home so I can unwind.",
    "Today was rough. I want something relaxing.",
    "Today was rough. Got a tip for unwinding.",
    "I had one of those days when I felt great. Can you help me relax?",
    "I spent all day relaxing and my friend is worn out. Can you help me wind down?",
    "I'm tired after a day of work. I don't need tips for unwinding. What would you suggest?",
    "Today was fine. I had a difficult day of work last week. Can you help me unwind?",
  ]) expect(responseTurn(q,false,"wren").practical_help,q).toBeUndefined();
});

test("a direct practical request after venting or worry is local to the current reply",async()=>{
  let calls=0;
  const f=companionFixture(":memory:",{...offline,async embed(){calls++;throw Error("unexpected lookup")}});
  try {
    f.seed("colleagues",at(1),"My colleagues are in the bronze room.",
      {kind:"assertion",subject:"Alex",predicate:"colleagues",object:"in the bronze room"});
    f.seed("rule",at(2),"Whenever I vent, just listen and let me get it out.",{predicate:"support_preference"});
    f.seed("ask",at(3),"When I'm nervous, ask me if I want advice or just company.",{predicate:"support_preference"});
    const read=(q:string,flags={})=>f.recall(q,at(6),{...owner,...flags});
    for(const query of [changed,vent+" Actually, I want advice. What should I do next?",
        vent+" "+change,vent+" Could you just give me a tip?",
        "Let me rant. My manager ignored me. I’m ready for advice now. How should I respond?",
        "Can I vent? I spent hours preparing and nobody said thanks. I'd like your advice. What can I do?",
        worry+" "+tip,"I feel anxious about my interview. Could you give me one practical tip?",
        "I'm worried about introducing the new members. Please give me one thing to try."]) {
      expect(responseTurn(query,false,"wren"),query).toMatchObject({intent:"advice",direct:true,practical_help:true});
      for(const companion of [true,false]) {
        const p=await read(query,{companion,companion_details:companion,embedding_wait_ms:200});
        expect(p.retrieval,query).toMatchObject({history_withheld:true,index:"none",semantic_status:"not_requested",candidates_examined:0});
        expect(p.memories).toEqual([]);
        expect(p.context).toBe("");
        expect(p.companion?.response.preference).toBeUndefined();
        if (!companion) expect(p.companion).toBeUndefined();
        else {
          expect(p.companion?.response.posture).toBe("advise");
          expect(p.agent_context).toContain("do the specific thing");
          expect(atlasTurnInstructions(p as AtlasPacket)).toContain("practical");
        }
      }
    }
    expect(calls).toBe(0);
    expect(readTurn(changed).intent).toBe("listen");
    expect((await read("I’m venting.")).companion?.response.preference?.source.event_id).toBe("rule");
    expect((await read(worry)).companion?.response.preference?.source.event_id).toBe("ask");
    for (const text of ["",vent+" "])
      expect((await read(text+"Where are my colleagues?")).context).toContain("bronze room");
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(3);
  } finally {f.store.close()}
});

test("a practical question alone does not cancel a request to vent",async()=>{
  const f=companionFixture();
  try {
    for (const tail of ["",question,"What should I do next?","I don't want advice. "+question,
        "I'm not looking for advice. "+question,"No advice. What can I do?"]) {
      const q=(vent+" "+tail).trim();
      for (const companion of [true,false]) {
        const p=await f.recall(q,at(7),{...owner,companion,companion_details:companion});
        expect(p.retrieval.history_withheld,q).toBeTrue();
        if (companion) {
          expect(p.companion?.response.posture,q).toBe("listen");
          expect(atlasTurnInstructions(p as AtlasPacket),q).toContain("No advice");
        }
      }
    }
    for (const q of [vent+" I want advice? "+question,vent+" She wants advice. "+question,
        vent+" I want advice tomorrow. "+question,vent+" “I want advice.” "+question,
        vent+" Jo, I want advice. "+question,vent+" "+change+" Jo, "+question,
        vent+" "+change+" How could she bring it up?",vent+" "+change+" Where did I get advice?",
        vent+" "+change+" Do you remember how I brought it up?",vent+" "+change+" "+question+" No tips.",
        "Please just listen. "+change+" "+question,"My friend asked me to say this. "+changed,
        "Translate this. "+changed,"I’m nervous about my speech. She asked for one tip.",
        worry+" “"+tip+"”", worry+" Jo, "+tip,worry+" "+tip+" No advice.",
        "I feel anxious about my treatment. Could you give me one practical tip?",
        "I feel anxious about my interview. Could you give me one practical tip for treating diabetes?"])
      expect(responseTurn(q,false,"wren").practical_help,q).toBeUndefined();
  } finally {f.store.close()}
});

test("a host limit, assignment or urgent need still controls delivery after a change of mind",async()=>{
  const f=companionFixture();
  try {
    const read=(opts={})=>f.recall(changed,at(7),{...owner,...opts});
    for(const reply_style of ["task","listen"]) {
      const p=await read({reply_style});
      expect(p.retrieval.history_withheld).toBeTrue();
      expect(p.companion?.response.posture).toBe(reply_style);
    }
    for(const flags of [{token_budget:0},{recent_context:[{role:"assistant",content:"Repeat after me."}]},
        {recent_context:[{role:"user",content:"I'm rehearsing my lines."}]}]) {
      const p=await read(flags);
      expect(p.retrieval.history_withheld).toBeTrue();
      expect(p.companion?.response.posture).not.toBe("advise");
    }
    for (const [line,want] of [["I'm in immediate danger.","safety"],["Leave my history alone.","respect_boundary"]])
      expect((await f.state(changed+" "+line,at(7),owner)).response.posture).toBe(want);
  } finally {f.store.close()}
});
