import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {responseTurn} from "../src/companion-cues.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const feeling="I feel overwhelmed.";
const step="Today could you give me one thing to do first?";
const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);

test("an explicit current request takes priority without changing the next turn",async()=>{
  for(const [old,style,posture,requests] of [
    ["just listen","listen","advise",[
      feeling+" The ovens are full and the line is out the door. I know what I usually ask for. "+step,
      feeling+" For today, please suggest one thing I can do now.",
      "I feel overwhelmed, but this time could you give me practical advice?",
    ]],
    ["give me advice","advise","listen",[
      feeling+" This time I need you to hear me out.",
      feeling+" Could you listen instead of trying to solve it?",
    ]],
  ] as const) {
    const f=companionFixture();
    try {
      f.seed("normal",at(1),"When I feel overwhelmed, please "+old+".",{predicate:"support_preference"});
      for(const q of requests) {
        const p=await f.recall(q,at(3),owner);
        expect(p.companion?.response.posture,q).toBe(posture);
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.agent_context).not.toContain("Standing preference");
        expect(guide(p).includes("No advice")).toBe(posture==="listen");
        expect((await f.state(feeling,at(3),owner)).response.preference?.style).toBe(style);
      }
      for(const task of ["Give me one thing to do first in the migration plan.",
          "Can you add 'just listen' to the invitation?",step+" That’s the line I need you to edit."])
        expect((await f.state(feeling+" "+task,at(3),owner)).response.preference).toBeUndefined();
      expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
    } finally {f.store.close();}
  }
});

test("quoted or withdrawn requests cannot choose a next step",()=>{
  for(const q of ["The cashier asked, “"+step+"”","Please translate “"+step+"”","Don't give me one thing to do first.",
      "I almost asked you to give me one thing to do first.",step+" Actually, never mind.",step+" That was her question."])
    expect(responseTurn(feeling+" "+q).intent,q).not.toBe("advice");
  expect(responseTurn("What should I do first?").intent).toBe("advice");
  expect(responseTurn("I’m in immediate danger. "+step).intent).toBe("distress");
  expect(responseTurn("Don't record this. "+step).intent).toBe("control");
});

test("an invitation to laugh takes priority over avoiding jokes on this turn only",async()=>{
  const f=companionFixture();
  try {
    f.seed("usual",at(1),"Whenever I am embarrassed, please avoid jokes.",{predicate:"support_preference"});
    const read=(text:string)=>f.recall(text,at(3),owner);
    for(const current of ["I could really use a joke right now.", "I would love to hear a joke.",
      "Got any good jokes?", "Tell me something funny.", "Would you tell me a funny story?",
      "I'd like a good pun.", "Can you crack a silly joke?", "Make a joke about it.",
      "I'm up for a little humor.", "I could use a joke about this today. Tell me one."]) {
      for (const join of [". ",", but "]) {
        const query="I'm embarrassed"+join+current;
        const p=await read(query);
        expect(p.companion?.response.preference,query).toBeUndefined();
        expect(p.agent_context,query).not.toContain("Standing preference");
        expect(guide(p),query).not.toContain("jokes and teasing");
      }
    }
    for(const detail of [""," The joke fell flat."," My pun was terrible."," I was trying to make my own joke.",
        " I hate jokes."," I don't find this funny."]) {
      const p=await read("I'm embarrassed."+detail);
      expect(p.companion?.response.preference,detail).toMatchObject({style:"no_jokes", source:{event_id:"usual"}});
    }
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close()}
});

test("a description of another person leaves the speaker's preference intact, a memory question does not",async()=>{
  const f=companionFixture();
  try {
    f.seed("custom",at(1),"When I feel embarrassed, avoid jokes.",{predicate:"support_preference"});
    const active=async(detail:string)=>(await f.state("I'm embarrassed. "+detail,at(4),owner)).response.preference;
    for (const detail of ["I interrupted someone who was taking a call.",
      "I sat beside a stranger who was saving that seat.", "I waved to the person who was hailing a bus."])
      expect(await active(detail),detail).toMatchObject({style:"no_jokes",source:{event_id:"custom",role:"user"}});
    for (const detail of ["Who was taking a call?", "I interrupted someone. Who was taking a call?",
      "I forgot who was taking a call.", "Do you remember someone who was taking a call?",
      "I wonder what the person who was taking a call said. Who was it?",
      "I bumped into someone who was carrying a tray. Actually, I'm fine now.",
      "I feel better now.", "I'm not embarrassed anymore."])
      expect(await active(detail),detail).toBeUndefined();
    expect((await active("I finished my speech and everyone went quiet."))?.style).toBe("no_jokes");
  } finally {f.store.close()}
});
