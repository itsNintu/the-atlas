import { expect, test } from "bun:test";
import { memoryTokens } from "../src/memory.ts";
import { assistant, at, companionFixture } from "./companion-fixture.ts";

type Fixture=ReturnType<typeof companionFixture>;
const details={companion_details:true,unverified_speaker:false,valid_at:undefined};
const ask="What permission did I give you for my harbor sketch?";
const target="Does my old permission still cover using the harbor sketch in the winter leaflet?";
const original="I permit my harbor sketch only in the winter leaflet.";
const revoke="I withdraw permission to use my harbor sketch in the winter leaflet.";
const current="Please keep my harbor sketch private.";
const claim={kind:"assertion" as const,subject:"Alex",predicate:"keeps private",object:"my harbor sketch"};
const read=(f:Fixture,q=ask,extra={})=>f.recall(q,at(8),{...details,...extra});
const grant=(f:Fixture)=>f.seed("narrow",at(1),original,{...claim,predicate:"permits",object:"my harbor sketch only in the winter leaflet"});
const withdraw=(f:Fixture,target?:string)=>f.seed("take-back",at(4),revoke,{
  ...claim,predicate:"withdraws permission",object:"to use my harbor sketch in the winter leaflet",
  ...(target?{change:{type:"state_change" as const,target_ids:[target]}}:{}),
});
const sources=(p:{memories:any[]})=>p.memories.flatMap(m=>m.supports.map((s:any)=>s.event_id));
function empty(p:Awaited<ReturnType<typeof read>>) {
  expect(p.memories).toEqual([]);
  expect(p.context).toBe("");
  expect(p.companion?.recollections).toBeUndefined();
  expect(p.agent_context??"").not.toMatch(/harbor|leaflet|sketch|velvet|paper kites/i);
}

test("a private reminder quotes the owner's current limit without replaying a grant, anecdote or third party",async()=>{
  const f=companionFixture();
  try {
    const old=grant(f);
    f.seed("similar",at(2),"I permit my harbor sketches only in the summer leaflet.",
      {...claim,predicate:"permits",object:"my harbor sketches only in the summer leaflet"});
    f.seed("other",at(2),"Tess permits my harbor sketch only in the spring leaflet.",
      {...claim,subject:"Tess",predicate:"permits",object:"my harbor sketch only in the spring leaflet"});
    f.seed("story",at(3),"I made my harbor sketch on the evening I lost the velvet parcel.",{predicate:"personal_moment"});
    empty(await read(f));
    withdraw(f,old.id);
    for (const q of [ask,target,"What did I allow for my harbor sketch?",
        "Can you remind me of my privacy rule for the harbor sketch?",
        "Did I withdraw my permission for the harbor sketch?"]) {
      const p=await read(f,q);
      expect(sources(p),q).toEqual(["take-back"]);
      expect(p.context).toContain("grants no permission");
      expect(p.context).toContain("withdraws permission");
      expect(p.context).not.toMatch(/Tess|summer|spring|velvet/);
      expect(p.agent_context).toBe(p.context);
      expect(p.companion?.recollections).toBeUndefined();
      expect(p.tokens_used).toBe(memoryTokens(p.context));
      empty(await read(f,q,{token_budget:p.tokens_used-1}));
      expect((await read(f,q,{token_budget:p.tokens_used,response_format:"native-v1"})).context).toBe(p.context);
    }
    for(const q of [target.replace("winter","summer"),"What did Tess allow for my harbor sketch?",
      "What permission did I give you for the sketch?",ask.replace("sketch","sketchbook"),
      ask.replace("harbor","alpine"),ask+" Send it to my team.", "Translate this. "+ask, "‘"+ask+"’",
      "I'm sharing my screen. "+ask, ask+" Don't answer.", "No details, please. "+ask,
      "Can you share my harbor sketch publicly?", "Write a caption using my harbor sketch for the public program."])
      empty(await read(f,q));
    f.remove("take-back");
    empty(await read(f));
    empty(await read(f,target));
  }finally{f.store.close();}
});

test("owner, active detail and conversation checks also apply to an explicit privacy field",async()=>{
  const f=companionFixture();
  try{
    f.seed("limit",at(1),current,claim);
    expect(sources(await read(f))).toEqual(["limit"]);
    for(const opts of [{companion_details:false},{unverified_speaker:undefined},
      {companion:false,companion_details:false},{reply_style:"task"},{reply_style:"listen"},
      {session_start:true},{recorded_at:at(20)},{valid_at:at(20)},
      {conversation_scope:"thread",thread_id:"another"},
      {unverified_speaker:true,conversation_scope:"thread"},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
      {recent_context:[{role:"user",content:"I'm sharing my screen right now."}]}])empty(await read(f,ask,opts));
    const pending=read(f);
    f.seed("also",at(2),current,claim);
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    empty(await read(f));
    f.remove("also");
    expect(sources(await read(f))).toEqual(["limit"]);
    f.event("visitor","Hello",at(3),{author_id:"guest"});
    empty(await read(f));
  }finally{f.store.close();}
});

test("unlinked changes, fragments, invented claims and indirect reports are inconclusive",async()=>{
  const f=companionFixture();
  try {
    grant(f);withdraw(f);
    empty(await read(f));
    f.remove("narrow");f.remove("take-back");
    for(const [i,[statement,options,extra]] of ([
      ["I heard someone say "+current],["If you don't mind, "+current],["‘"+current+"’"],
      [current+" I take that back."],[current+" Please send my notes."],[current+" Don't store that."],
      [current.replace(".","?")],[current.replace("sketch","sketches")],[current.replace("private","public")],
      [current,assistant],[current,{companion_curation:false}],[current,{metadata:{part_index:0,part_count:2}}],
      [current,{}, {scope:"user:alex"}],[current,{}, {confidence:0.4}],[current,{}, {subject:"Tess"}],
      [current,{}, {valid_to:at(3)}],
    ] as const).entries()) {
      const id="trial-"+i;
      f.seed(id,at(2),statement,{...claim,...extra},options);
      empty(await read(f));
      f.remove(id);
    }
    f.seed("recalled",at(2),current,claim);
    const pending=read(f);
    f.remove("recalled");
    await expect(pending).rejects.toMatchObject({code:"memory_context_changed",retryable:true});
    empty(await read(f));
  }finally{f.store.close();}
});

test("an earlier phrasing can locate a linked withdrawal, never the older content or a guessed release",async()=>{
  const q="Does my earlier consent still cover using the walk home in the museum brochure?";
  const original="You may include my walk home with the silver kite in our museum brochure.";
  const previous={...claim,predicate:"authorizes",object:"the silver kite walk only in our museum brochure"};
  const limit="Please keep my silver kite walk private. Take it out of the museum brochure.";
  for(const [i,before] of [original,"Mira said "+original,original.replace("silver","green"),
    original.replace("the silver","his silver"),original.replace("museum","college"),
    original.replace("with the silver kite","and the silver kite"),"I never wrote that. ‘"+original+"’"].entries()){
    const f=companionFixture();
    try {
      const old=f.seed("initial",at(1),before,previous);
      f.seed("later",at(4),limit,{...previous,object:"the silver kite walk only in private conversation, with brochure permission withdrawn",
        change:{type:"state_change",target_ids:[old.id]}});
      const p=await read(f,q+" I’m certain I approved that before.");
      if (i) empty(p);
      else {
        expect(sources(p)).toEqual(["later"]);
        expect(p.context).toContain("brochure permission withdrawn");
        expect(JSON.stringify(p)).not.toContain("You may include");
        for(const other of [q.replace("walk home","walk back"),q.replace("museum","college"),q+" I gave fresh permission too."])
          empty(await read(f,other));
        f.remove("initial");
        empty(await read(f,q));
        expect(sources(await read(f,"What are my sharing limits for my silver kite walk?"))).toEqual(["later"]);
      }
    }finally{f.store.close();}
  }
});

test("controls on an ordinary restriction include whole proof, source ownership and bounded ambiguity",async()=>{
  const f=companionFixture();
  try {
    f.seed("root",at(1),"An earlier walk.");
    for(const [i,opts] of [{evidence_root_ids:["story:root"]},{evidence_root_ids:["one","two"]},
      {metadata:{atlas_partial_statement:true}}].entries()){
      const key="echo-"+i;
      f.seed(key,at(2),current,claim,opts);
      empty(await read(f));
      f.remove(key);
    }
    const source=f.seed("visible",at(3),current,claim);
    expect(sources(await read(f))).toEqual(["visible"]);
    for(let i=0;i<33;i++)f.seed("guest-"+i,at(4),"Keep my morning note private.",
      {...claim,object:"my morning note "+i},{author_id:"guest",thread_id:"elsewhere"});
    expect(sources(await read(f))).toEqual(["visible"]);
    expect(sources(await read(f,ask,{conversation_scope:"thread"}))).toEqual(["visible"]);
    for(let i=0;i<32;i++)f.seed("separate-"+i,at(4),"Please keep my evening note private.",
      {...claim, object:"my evening note "+i});
    empty(await read(f));
    f.remove("separate-0");
    expect(sources(await read(f))).toEqual(["visible"]);
    f.store.run("UPDATE memory_events SET content=NULL WHERE id=?",source.e.id);
    empty(await read(f));
  }finally{f.store.close();}
});

test("work permits, an office policy and the private rule keep their own meanings",async()=>{
  const f=companionFixture();
  try {
    f.seed("limit",at(1),current,claim);
    f.seed("paper",at(1),"My building permit expires in August.",{...claim,subject:"Building permit",predicate:"expires",object:"August"});
    f.seed("office",at(1),"Willow House allows only small pets.",{...claim,subject:"Willow House",predicate:"allows",object:"only small pets"});
    expect(sources(await read(f,"When does my building permit expire?"))).toEqual(["paper"]);
    expect(sources(await read(f,"What pets does Willow House allow?"))).toEqual(["office"]);
    expect(sources(await read(f))).toEqual(["limit"]);
    f.store.run("DELETE FROM memory_grants WHERE principal_id=? AND scope='agent:wren' AND action='read'",f.actor.id);
    await expect(read(f)).rejects.toMatchObject({code:"memory_grant_required"});
  }finally{f.store.close();}
});
