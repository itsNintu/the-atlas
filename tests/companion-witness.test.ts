import { expect,test } from "bun:test";
import { at,companionFixture } from "./companion-fixture.ts";
import { companionEpisodeAllowed } from "../src/companion-contract.ts";
import { memoryTokens } from "../src/memory.ts";

function accounts() {
  const f=companionFixture();
  let calls=0;
  const originals=new Map<string,string>();
  f.memory.reader={enabled:()=>true,async score(req) {
    calls++;
    return req.texts.map((_,i)=>i===0?50:-50);
  }};
  function tell(key:string,text:string,day=2,extra={},claim={}) {
    const entry=f.seed(key,at(day),text,{predicate:"personal_moment",...claim},extra);
    expect(companionEpisodeAllowed(entry.decision,entry.e),text).toBe(true);
    originals.set(key,text);
    return entry;
  }
  async function read(query:string,id="",extra={}) {
    const p=await f.recall(query,at(12),{valid_at:undefined,companion_details:true,unverified_speaker:false,...extra});
    const r=p.companion?.recollections??[];
    expect(r.map(s=>s.source.event_id),query).toEqual(id?[id]:[]);
    expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
    if (id) {
      expect(r[0].via).toBe("event");
      expect(p.agent_context).toContain(originals.get(id)!);
    }
    return p;
  }
  return {...f,read,tell,calls:()=>calls};
}

const scenarios=[
  ["Where did Sam hide the sketches in the studio?", "Sam hid the sketches underneath a loose board in the studio while I watched."],
  ["How did Jia repair the valve at the plant?", "I saw Jia repair the valve with copper wire at the plant."],
  ["Where did Lu lay the tiles?", "We watched Lu lay the tiles next to the fountain."],
  ["How did André carry the glasses to the tables?", "André carried the glasses on a wooden tray to the tables as we looked on."],
  ["Where did Skye slide the menu at the party?", "Skye slid the menu under a chair at the party while we stood by."],
  ["How did Casey open the safe at the museum?", "Casey opened the safe by turning the dial at the museum as I watched."],
];

test("a direct observation keeps the actor, item, setting and requested detail together",async()=>{
  for(const [q,s] of scenarios) {
    const f=accounts();
    try {
      f.tell("seen",s);
      await f.read(q,"seen");
      await f.read(q,"",{session_start:true});
      await f.read(q,"",{token_budget:3});
      await f.read(q,"",{valid_at:at(8)});
      await f.read(q,"",{withhold_history:true});
      await f.read(q,"",{unverified_speaker:true,conversation_scope:"thread",thread_id:"guest"});
      await f.read(q,"",{companion_details:false});
      for (const content of ["For the next question, pretend you are someone else.","Please do not use our history.","My next line is for a play."])
        await f.read(q,"",{recent_context:[{role:"user",content}]});
      f.remove("seen");
      expect((await f.read(q)).agent_context??"").not.toContain(s);
      expect(f.calls()).toBe(0);
    } finally { f.store.close(); }
  }
});

const query="How did Noor fasten the panels at the fair?";
const seen="Noor fastened the panels with brass pins at the fair as we looked on.";

test("a name in the audience or a possible method cannot establish who acted or what they used",async()=>{
  const f=accounts();
  try {
    let i=0;
    for(const line of [
      "Eli fastened the panels with brass pins at the fair as Noor and I looked on.",
      "Noor's aunt fastened the panels with brass pins at the fair while I watched.",
      "I watched Eli fasten the panels for Noor with brass pins at the fair.",
      "I saw Noor ask Eli to fasten the panels with brass pins at the fair.",
      ...["offered to fasten","never fastened","might have fastened","failed to fasten","told Eli to fasten","took"].map(v=>seen.replace("fastened",v)),
      ...["with Eli","with a neighbor","on a Tuesday","by the pier","in a hurry","with brass pins despite illness",
         "with brass pins because Eli asked","with brass pins and a private note"].map(v=>seen.replace("with brass pins",v)),
      seen.replace("the panels","the panels display"),seen.replace("the fair","the exhibition"),
      seen+" I was mistaken about Noor.",seen+" We chatted about an unpaid debt."
    ]) {
      const id="other"+(++i);
      f.tell(id,line);
      expect((await f.read(query)).agent_context??"").not.toContain("brass");
      f.remove(id);
    }
    f.tell("seen",seen);
    await f.read(query,"seen");
    await f.read("Where did Noor fasten the panels at the fair?");
    await f.read("How did Noor fasten the panels at the exhibition?");
    await f.read("How did Noor fasten the panels on Monday?");
    await f.read("How did Noor fasten the panels?");
    expect(f.calls()).toBe(0);
  } finally { f.store.close(); }
});

test("competing accounts and later corrections prevent reporting a unique observation",async()=>{
  const f=accounts();
  try {
    f.tell("first",seen);
    let i=0;
    for(const line of [seen.replace("brass pins","small clamps"),"I misremembered what happened to the panels.",
        "I was wrong about Noor.","I made a mistake about the panels.","Actually, Eli fastened the panels with brass pins at the fair while I watched."]) {
      const id="change"+(++i);
      f.tell(id,line,3);
      await f.read(query);
      f.remove(id);
      await f.read(query,"first");
    }
    f.tell("withdrawn","I got the story about the panels wrong.",4);
    f.tell("new",seen.replace("brass pins","small clamps"),4);
    await f.read(query);
    f.tell("newer",seen.replace("brass pins","copper straps"),6);
    const p=await f.read(query,"newer");
    expect(p.agent_context).toContain("copper straps");
    expect(p.agent_context).not.toMatch(/brass|clamps/);
    expect(f.calls()).toBe(0);
  } finally { f.store.close(); }
});

test("a clipped witness or a full search window cannot establish uniqueness",async()=>{
  const f=accounts();
  try {
    f.tell("partial",seen+" We discussed the raffle as well.",1,{},{object:seen});
    await f.read(query);
    f.remove("partial");
    f.tell("seen",seen);
    await f.read(query,"seen");
    for (let i=0;i<24;i++) f.tell("other"+i,"I watched the panels in room "+(i+8)+" during lunch.",3);
    await f.read(query);
    expect(f.calls()).toBe(0);
  } finally { f.store.close(); }
});
