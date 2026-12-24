import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true};
const personal={predicate:"personal_moment"};
// Only scores are synthetic. Every source is a separately authored episode
// processed by the real evidence, permission, selection and packing code.
function fixture() {
  const f=companionFixture(), calls:ReadRequest[]=[];
  const read=(q:string,extra:Record<string,unknown>={})=>f.recall(q,at(25),{...owner,...extra});
  const add=(key:string,n:number,text:string)=>{
    const {decision,e}=f.seed(key,at(n),text,personal);
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  const score=(value?:number)=>{
    calls.length=0;
    f.memory.reader={enabled:()=>true,score:async r=>{
      calls.push(r);
      return value===undefined ? undefined : r.texts.map((_,i)=>i ? -20 : value);
    }};
  };
  return {...f,add,read,score,calls};
}

const literal=[
  ["Remember my velvet ribbon at the theatre? What shape had it been folded into?",
    "At the theatre I picked up my velvet ribbon. It had been folded into a star.",
    "At the theatre I picked up her velvet ribbon. It had been folded into a star.",
    "At the theatre I picked up my velvet ribbon. My note had been folded into a star."],
  ["Hana and I were at the winter carnival. What rolled into the canal?",
    "Hana and I visited the winter carnival. A lantern rolled into the canal.",
    "Hana and I skipped the winter carnival. A lantern rolled into the canal.",
    "Hana and I visited the winter carnival. A lantern rolled into the sea."],
  ["The brass bell Arlo made reminds me of something. What is it?",
    "Arlo gave me the brass bell he made. It reminds me of a beehive.",
    "Arlo gave me the brass bell I made. It reminds me of a beehive.",
    "Arlo gave me the brass bell he made. The meadow reminds me of a beehive."],
  ["My blue jacket was at the nursery on Wednesday. Who returned it?",
    "I left my blue jacket at the nursery on Wednesday. The janitor returned it.",
    "I left my blue jacket at the nursery on Thursday. The janitor returned it.",
    "I left my blue jacket at the nursery on Wednesday. The janitor found a purse and returned it."],
  ["I remember our first trip to the sawmill. What did we drop?",
    "On our first trip to the sawmill we dropped a biscuit.",
    "On our second trip to the sawmill we dropped a biscuit.",
    "On our first trip to the sawmill I assumed we dropped a biscuit."],
] as const;

for (const [query,answer,...others] of literal) test("a complete two-sentence reference resolves locally for "+query,async()=>{
  const f=fixture();
  try {
    f.add("answer",1,answer);
    others.forEach((s,i)=>f.add("other"+i,i+2,s));
    for(const enabled of [false,true]) {
      if (enabled) f.score(20);
      const p=await f.read(query);
      expect(p.companion?.recollections).toMatchObject([{source:{event_id:"answer"},via:"association"}]);
      expect(p.agent_context).toContain(answer);
      expect(f.calls).toEqual([]);
    }
    f.remove("answer");
    expect((await f.read(query)).companion?.recollections).toBeUndefined();
    expect(f.calls).toEqual([]);
  } finally {f.store.close();}
});

const indirect=[
  ["Remember my silk banner drying on the balcony? What shape had it been folded into?",
    "A visitor rescued my silk banner. I found it folded into an arrow on the balcony.",
    "A visitor rescued my silk banner. I found the spare towel folded into an arrow on the balcony."],
  ["The glass bead Cora made reminds me of something when it's bright inside. What is it?",
    "Cora gave me the glass bead she made in art class. In the sun the inside reminds me of a planet.",
    "Cora gave me the glass bead I made in art class. In the sun the inside reminds me of a planet."],
  ["Ari and I were at the moonlight fair. What rolled into the pond?",
    "I visited the moonlight fair with my cousin Ari. A button rolled into the pond.",
    "I visited the moonlight fair with my cousin Lia. A button rolled into the pond."],
] as const;
for (const [query,answer,other] of indirect) test("indirect follow-up preserves the whole question for "+query,async()=>{
  const f=fixture();
  try {
    f.add("other",1,other);
    f.add("answer",2,answer);
    expect((await f.read(query)).companion?.recollections).toBeUndefined();
    for(const score of [undefined,-20,5,20]) {
      f.score(score);
      const packet=await f.read(query);
      expect(f.calls).toEqual([{query,kind:"account",texts:[answer]}]);
      if (score===20) expect(packet.companion?.recollections).toMatchObject([{via:"association",source:{event_id:"answer"}}]);
      else expect(packet.companion?.recollections).toBeUndefined();
    }
    f.remove("answer");
    f.score(20);
    expect((await f.read(query)).companion?.recollections).toBeUndefined();
    expect(f.calls).toEqual([]);
  } finally {f.store.close();}
});

test("a novel follow-up needs current, explicit, private owner access and a direct question",async()=>{
  for(const [query,answer] of [literal[2],indirect[1]]) {
    const f=fixture();
    try {
      f.add("story",1,answer);
      f.score(20);
      const withheld=[
        {withhold_history:true},{companion_details:false},{valid_at:at(4)},{recorded_at:at(4)},
        {reply_style:"task"},{unverified_speaker:undefined},{session_start:true},
        {conversation_scope:"thread"},{unverified_speaker:true,conversation_scope:"thread",thread_id:"another"},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
        {token_budget:127},
      ];
      for (const options of withheld)
        expect((await f.read(query,options)).agent_context,JSON.stringify(options)).not.toContain(answer);
      for(const q of ["Please publish the answer. "+query,"Write a story. "+query,
          "Can I quote this? "+query,"Translate “"+query+"”","Mia said, "+query,"If I remember correctly, "+query])
        expect((await f.read(q)).agent_context,q).not.toContain(answer);
      expect(f.calls).toEqual([]);
      expect((await f.read(query)).agent_context).toContain(answer);
    } finally {f.store.close();}
  }
});

test("an earlier partial, uncertain or dependent source cannot support a new follow-up",async()=>{
  for (const [query,answer] of [literal[2],indirect[1]]) {
    const f=fixture();
    try {
      f.add("base",1,"I baked a plum pie at the beach.");
      f.seed("borrowed",at(2),answer,personal,{evidence_root_ids:["story:base"]});
      f.seed("weak",at(3),answer,{...personal,confidence:.25});
      f.seed("excerpt",at(4),answer+" I stayed late.",{...personal,object:answer});
      f.seed("multipart",at(5),answer,personal,{metadata:{part_count:2}});
      f.seed("noPermission",at(6),answer,personal,{companion_curation:false});
      f.score(20);
      expect((await f.read(query)).agent_context).not.toContain(answer);
      expect(f.calls).toEqual([]);
    } finally {f.store.close();}
  }
});

test("two valid versions need clarification, then a mid-read withdrawal invalidates a score",async()=>{
  const [query,answer]=indirect[1];
  const f=fixture();
  try {
    f.add("first",1,answer);
    f.add("second",2,answer.replace("planet","piano"));
    f.score(20);
    expect((await f.read(query)).companion?.recollections).toBeUndefined();
    expect(f.calls).toEqual([]);
    f.remove("second");
    const seen:boolean[]=[];
    f.memory.reader={enabled:()=>true,score:async(_,permitted)=>{
      seen.push(permitted());
      await Promise.resolve();
      f.remove("first");
      seen.push(permitted());
      return [20];
    }};
    await expect(f.read(query)).rejects.toMatchObject({status:409,code:"memory_context_changed"});
    expect(seen).toEqual([true,false]);
  } finally {f.store.close();}
});

test("the protected MCP client can revisit a literal story and forget it",async()=>{
  const [query,answer,other]=literal[2];
  const rows=await runStory("casting",async({add,ask,forget})=>{
    await add("other",12,other,personal);
    await add("answer",10,answer,personal);
    await ask("before",query,"Only the owner's association");
    await forget("answer");
    await ask("after",query,"The answer is unavailable");
  });
  expect(rows.map(r=>r.skipped_sources)).toEqual([[],[]]);
  expect(rows.map(r=>r.packed_sources)).toEqual([["answer"],[]]);
});
