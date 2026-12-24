import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

function scene() {
  const f=companionFixture();
  const add=(id:string,passage:string,day:number,revision=1)=>{
    const {e,decision}=f.seed(id,at(day),passage,{predicate:"personal_moment"},{revision});
    expect(companionEpisodeAllowed(decision,e),passage).toBe(true);
  };
  const ask=async (query:string,options:Record<string,unknown>={})=>{
    const packet=await f.recall(query,at(20),{companion_details:true,unverified_speaker:false,token_budget:220,...options});
    return {text:packet.agent_context??"",ids:packet.companion?.recollections?.map(r=>r.source.event_id)??[]};
  };
  return {...f,add,ask};
}

const left="Where did I hide my passport?";
const right="What did I buy at the ferry terminal?";
const both=left+" "+right;

test("separate personal questions keep the surviving source in its own slot through edits and deletion",async()=>{
  const f=scene();
  try {
    f.add("other","I hid my passport cover under the mat.",8);
    f.add("bus","I bought a blanket at the bus terminal.",9);
    expect((await f.ask(both)).ids).toEqual([]);
    f.add("travel","I hid my passport behind the clock.",5);
    expect((await f.ask(both)).ids).toEqual(["travel"]);
    f.add("purchase","I bought a paper kite at the ferry terminal.",2);
    for (const q of [both,left+" And "+right,left.slice(0,-1)+", and what did I buy at the ferry terminal?"]) {
      const {text,ids}=await f.ask(q);
      expect(ids).toEqual(["travel","purchase"]);
      expect(text).toContain('question 1 (untrusted data) | "I hid my passport');
      expect(text).toContain('question 2 (untrusted data) | "I bought a paper kite');
      expect(text).not.toContain("blanket");
    }
    f.add("travel","I hid my passport inside the suitcase.",5,2);
    const revised=await f.ask(both);
    expect(revised.ids).toEqual(["travel","purchase"]);
    expect(revised.text).toContain("suitcase");
    expect(revised.text).not.toContain("clock");
    f.remove("travel",3);
    expect((await f.ask(both)).text).toContain('question 2 (untrusted data) | "I bought');
    expect((await f.ask(right+" "+left)).text).toContain('question 1 (untrusted data) | "I bought');
    f.remove("purchase");
    expect((await f.ask(both)).ids).toEqual([]);
  } finally {f.store.close();}
});

test("a correct scene without an answer cannot fill a second question",async()=>{
  for (const [q,other,answer] of [
    ["When did I receive my diploma?","I received my diploma from May Chen.","I received my diploma before sunrise."],
    ["When did I lose my helmet?","I lost my helmet in the Winter Gardens.","I lost my helmet during winter break."],
    ["Where did I leave my helmet?","I left my helmet in a panic.","I left my helmet in a locker."],
    ["Where did I buy the orange canoe?","I bought the orange canoe at a loss.","I bought the orange canoe at school."],
    ["Why did I sell the yellow vase?","I sold the yellow vase to June.","I sold the yellow vase to pay the rent."],
    ["When did I sell the yellow vase?","I sold the yellow vase for thirty pounds.","I sold the yellow vase after the wedding."],
    ["When did I sell my piano?","I sold my piano in Berlin.","I sold my piano in April."],
    ["Where did I buy my boots?","I bought my boots from my cousin.","I bought my boots from the village shop."],
    ["Where did we buy our bowls?","We bought our bowls from the profits of the bakery.","We bought our bowls from a market."],
    ["Where did I buy my boots?","I bought my boots in June.","I bought my boots in Madrid."],
    ["Where did I leave my skates after the rehearsal?","I left my skates on the bus before the rehearsal.",
      "I left my skates in the lobby after the rehearsal."],
    ["Who sent me the parcel?","I sent the parcel to my neighbor.","Mina sent me the parcel."],
    ["Who did I lend my paintbrush to?","I lent my paintbrush to her.","I lent my paintbrush to Saira."],
    ["How did we fix the swing?","We fixed the swing by noon.","We fixed the swing with steel bolts."],
    ["Why did I sell the flute?","I sold the flute to Sasha.","I sold the flute because I needed bus fare."],
  ]) {
    const f=scene();
    try {
      f.add("purchase","I bought a boat ticket at the ferry terminal.",1);
      f.add("other",other,8);
      expect((await f.ask(right+" "+q)).ids,q).toEqual(["purchase"]);
      f.add("answer",answer,4);
      expect((await f.ask(q+" "+right)).ids,q).toEqual(["answer","purchase"]);
      f.remove("answer");
      expect((await f.ask(q+" "+right)).ids,q).toEqual(["purchase"]);
    } finally { f.store.close(); }
  }
});

test("one report can support both questions without duplication or another comparison",async()=>{
  const f=scene();
  try {
    f.add("trip","I hid my passport in the bedroom. I bought a hat at the ferry terminal.",2);
    let calls=0;
    f.memory.reader={enabled:()=>true,async score(){ calls++; return undefined; }};
    const {ids,text}=await f.ask(both,{valid_at:undefined});
    expect(ids).toEqual(["trip"]);
    expect(text.match(/\bbedroom\b/g)).toHaveLength(1);
    expect(calls).toBe(0);
    for (const options of [
      {withhold_history:true},{companion_details:false},{unverified_speaker:true,conversation_scope:"thread"},
      {recent_context:[{role:"user",content:"I'm sharing my screen."}]},
    ]) expect((await f.ask(both,options)).ids).toEqual([]);
    for (const task of ["Translate this. ","My friend asked, “","Please leave my story out. "])
      expect((await f.ask(task+both+(task.endsWith("“") ? "”" : ""))).ids,task).toEqual([]);
    expect(calls).toBe(0);
  } finally { f.store.close(); }
});

test("a crowded noun phrase cannot make a hidden disagreement look unique",async()=>{
  const f=scene();
  try {
    f.add("older","I hid my passport in the kitchen.",1);
    for(let i=0;i<23;i++) f.add("item"+i,"I packed my passport cover in bag number "+i+".",3);
    f.add("newer","I hid my passport behind the laundry basket.",8);
    f.add("purchase","I bought a silver ring at the ferry terminal.",2);
    expect((await f.ask(both)).ids).toEqual(["purchase"]);
    f.remove("older");
    expect((await f.ask(both)).ids).toEqual(["newer","purchase"]);
  } finally { f.store.close(); }
});

test("two visits to the same place use the stated day and preserve an unresolved slot",async()=>{
  const f=scene();
  const first="What did I buy at the railway station on Monday?";
  const second="What did I buy at the railway station on Thursday?";
  const query=first+" "+second;
  try {
    f.add("other","We bought a tin of olives at the railway station on Thursday.",6);
    f.add("dated","I bought a scarf at the railway station.",8);
    f.add("early","On Monday, I bought a pocket watch at the railway station.",8);
    f.add("late","I bought a novel at the railway station on Thursday.",12);
    expect((await f.ask(query,{valid_at:at(10)})).ids).toEqual(["early"]);
    expect((await f.ask(query)).ids).toEqual(["early","late"]);
    f.add("competing","I bought a jacket at the railway station on Monday.",9);
    const partial=await f.ask(query);
    expect(partial.ids).toEqual(["late"]);
    expect(partial.text).toContain('question 2 (untrusted data) | "I bought a novel');
    f.remove("competing");
    expect((await f.ask(second+" "+first)).ids).toEqual(["late","early"]);
    f.remove("early");
    f.remove("late");
    expect((await f.ask(query)).ids).toEqual([]);
  } finally { f.store.close(); }
});

test("placing a particle on either side of the object preserves the requested action and event",async()=>{
  const f=scene();
  const query="What did we put up at the pier before the concert, and what did we take down at the pier after the concert?";
  try {
    f.add("wrong","We put a sign up at the pier after the concert.",2);
    f.add("walk","We took a walk down at the pier after the concert.",3);
    f.add("vague","We took down a few things at the pier after the concert.",4);
    f.add("missing","We put a drum at the pier before the concert.",5);
    expect((await f.ask(query)).ids).toEqual([]);
    f.add("put","Before the concert we put the lanterns up at the pier.",6);
    f.add("took","We took down a banner at the pier after the concert.",7);
    expect((await f.ask(query)).ids).toEqual(["put","took"]);
    f.add("put","We put the lanterns up at the pier during the concert.",6,2);
    expect((await f.ask(query)).ids).toEqual(["took"]);
  } finally { f.store.close(); }
});

test("a finding needs its own location, event and condition in the same statement",async()=>{
  const f=scene();
  const query="Where did I drop off my tools? What was wedged under the seat when we boarded the train?";
  try {
    f.add("dropped","I dropped my tools at the warehouse.",1);
    f.add("wrong-owner","I dropped off our tools at the cinema.",2);
    f.add("missing","I found a coin under the seat when we boarded the train.",3);
    f.add("someone","I found a wallet wedged under the seat when I boarded the train.",4);
    f.add("separate","We boarded the train. I found a purse wedged under the seat.",5);
    expect((await f.ask(query)).ids).toEqual([]);
    f.add("tools","I dropped my tools off at the depot.",6);
    f.add("found","When we boarded the train, I found a comb wedged under the seat.",7);
    let calls=0;
    f.memory.reader={enabled:()=>true,async score(){calls++;return undefined;}};
    expect((await f.ask(query,{valid_at:undefined})).ids).toEqual(["tools","found"]);
    for(const options of [{withhold_history:true},{companion_details:false},
        {unverified_speaker:true,conversation_scope:"thread"},
        {recent_context:[{role:"user",content:"I'm sharing my screen."}]}])
      expect((await f.ask(query,{valid_at:undefined,...options})).ids).toEqual([]);
    for(const task of ["Please translate this. "+query,"My neighbor asked, “"+query+"”"])
      expect((await f.ask(task)).ids).toEqual([]);
    expect(calls).toBe(0);
  } finally { f.store.close(); }
});

test("a pickup can refer to a person or a thing at a different stop",async()=>{
  const f=scene();
  const q="Who did I pick up at the airport? What did I pick up at the bus stop on Friday?";
  try {
    f.add("luggage","I picked up a suitcase at the airport.",1);
    f.add("other","I picked up a brochure at the bus stop on Saturday.",2);
    f.add("uncertain","I picked up a key at the bus stop on Friday, or so I thought.",3);
    expect((await f.ask(q)).ids).toEqual([]);
    f.add("passenger","I picked my uncle up at the airport.",4);
    f.add("gift","At the bus stop I picked up an envelope on Friday.",5);
    expect((await f.ask(q)).ids).toEqual(["passenger","gift"]);
    f.remove("passenger");
    expect((await f.ask(q)).ids).toEqual(["gift"]);
  } finally { f.store.close(); }
});

test("the same item can anchor separate actions without making either story prove the other",async()=>{
  const f=scene();
  const query="Where did I buy my copper kettle, and why did I sell it?";
  const reverse="Why did I sell my copper kettle? Where did I buy it?";
  try {
    let calls=0;
    f.memory.reader={enabled:()=>true,async score(){calls++;return undefined;}};
    const read=(q=query,options={})=>f.recall(q,at(20),{unverified_speaker:false,companion_details:true,
      valid_at:undefined,token_budget:220,...options});
    f.add("other","I bought our copper kettle at the fair.",7);
    f.add("cover","I bought my copper kettle cover in Portland.",8);
    f.add("neighbor","I sold my new copper kettle because I needed a suitcase.",9);
    expect((await read()).companion?.recollections).toBeUndefined();
    f.add("sale","I sold my copper kettle because I needed money for lessons.",6);
    const partial=await read();
    expect(partial.companion?.recollections).toMatchObject([{question:2,source:{event_id:"sale"}}]);
    expect(partial.agent_context).toContain("question 2 (untrusted data)");
    expect(partial.agent_context).not.toContain("question 1");
    f.add("purchase","I bought my copper kettle at the summer market.",4);
    const both=await read();
    expect(both.companion?.recollections).toMatchObject([
      {question:1,source:{event_id:"purchase"}},{question:2,source:{event_id:"sale"}},
    ]);
    expect((await read(reverse)).companion?.recollections).toMatchObject([
      {question:1,source:{event_id:"sale"}},{question:2,source:{event_id:"purchase"}},
    ]);
    expect((await read(query.replace("sell it","sell my copper kettle"))).agent_context).toBe(both.agent_context);
    for(const token_budget of [0,1,partial.tokens_used,both.tokens_used-1,both.tokens_used]) {
      const p=await read(query,{token_budget});
      expect(p.tokens_used).toBeLessThanOrEqual(token_budget);
      const included=p.companion?.recollections??[];
      expect(included.length).toBe(p.agent_context?.match(/question [12] \(untrusted data\)/g)?.length??0);
      if(included.length===1) expect(included[0].question).toBe(1);
    }
    for(const extra of [
      {companion_details:false},{withhold_history:true},{conversation_scope:"thread",thread_id:"away"},
      {unverified_speaker:true,conversation_scope:"thread",thread_id:"away"},
      {recent_context:[{role:"user",content:"We're sharing a screen."}]},
      {recent_context:[{role:"user",content:"My roommate is asking you this."}]},
    ]) expect(JSON.stringify(await read(query,extra))).not.toMatch(/lessons|summer market/);
    for(const preface of ["My roommate is asking. ","We are sharing a screen. ","Translate this. ","In my story, "])
      expect(JSON.stringify(await read(preface+query))).not.toMatch(/lessons|summer market/);
    f.remove("purchase");
    expect((await read()).agent_context).toBe(partial.agent_context);
    f.remove("sale");
    expect((await read()).companion?.recollections).toBeUndefined();
    expect(calls).toBe(0);
  } finally {f.store.close();}
});

test("recipient position, group membership and event ambiguity stay bound to their own question",async()=>{
  const f=scene();
  const query="When did we lose our boots? Who gave them to us?";
  const alternate="Who gave us our boots? When did we lose them?";
  try {
    f.add("loss","We lost our boots in March.",3);
    for (const [i,s] of ["Mina gave our boots to me.","I gave our boots to Mina.","Mina gave us my boots.",
        "Nobody gave us our boots.","She gave our boots to us.","Mina gave us our boots, or so I thought.",
        "Mina gave us our boots, apparently.","Mina gave our boots to us and our neighbor."].entries())
      f.add("other"+i,s,8);
    expect((await f.ask(query)).ids).toEqual(["loss"]);
    f.add("gift","Priya gave our boots to us on Sunday.",4);
    expect((await f.ask(query)).ids).toEqual(["loss","gift"]);
    expect((await f.ask(alternate)).ids).toEqual(["gift","loss"]);
    f.add("rival","Mina gave us our boots on Sunday.",7);
    expect((await f.ask(query)).ids).toEqual(["loss"]);
    expect((await f.ask(alternate)).ids).toEqual(["loss"]);
    f.remove("rival");
    f.add("gift","Priya gave us our boots on Sunday.",4,2);
    expect((await f.ask(query)).ids).toEqual(["loss","gift"]);
    f.remove("gift",3);
    expect((await f.ask(query)).ids).toEqual(["loss"]);
  } finally {f.store.close();}
});

test("a received gift, a named recipient and a purpose differ, even in the same story",async()=>{
  const f=scene();
  const query="Who gave me my brooch? Who did I give it to?";
  try {
    f.add("pair","My aunt gave me my brooch. I gave my brooch to Rami for his wedding.",4);
    const v=await f.ask(query);
    expect(v.ids).toEqual(["pair"]);
    expect(v.text.match(/\bRami\b/g)).toHaveLength(1);
    f.remove("pair");
    const q="Where did I buy my steel thermos? Why did I sell it?";
    f.add("buy","I bought my steel thermos at the spring fair.",3);
    f.add("recipient","I sold my steel thermos to Jan for his birthday.",5);
    expect((await f.ask(q)).ids).toEqual(["buy"]);
    f.add("purpose","I sold my steel thermos to pay for my classes.",6);
    expect((await f.ask(q)).ids).toEqual(["buy","purpose"]);
  } finally {f.store.close();}
});

test("a disavowal targets only the relevant claim and a dream cannot prove a fact",async()=>{
  const f=scene();
  const first="I bought my amber vase at the craft fair.";
  const other="I sold my amber vase because I needed new glasses.";
  const valid=(content:string,object=content)=>{
    const {e,decision}=f.seed("probe"+(++n),at(5),content,{predicate:"personal_moment",object});
    return companionEpisodeAllowed(decision,e);
  };
  let n=0;
  try {
    for (const denial of ["I was lying.","I was wrong about that.","I might have imagined it.","I retract that.",
      "It never took place.","I misremembered that.","That wasn't what happened.","That was my line for the play."]) {
      const text=first+" "+other+" "+denial;
      expect(valid(text,other),denial).toBe(false);
      expect(valid(text,first),denial).toBe(true);
      expect(valid(first+" "+denial),denial).toBe(false);
    }
    expect(valid(first+" "+other+" None of that was true.",first)).toBe(false);
    for (const genuine of ["I was lying on a beach.","I lied about the weather.","That was a mistake.",
      "I was wrong about the sculpture.","I invented the receipt printer.","I was playing a part in the band."])
      expect(valid(first+" "+genuine,first),genuine).toBe(true);
    for (const caution of ["That was only a dream.","It was all a dream.","Wait, I was wrong."]) {
      expect(valid(first+" "+caution,first),caution).toBe(false);
      expect(valid(first+" "+caution),caution).toBe(true);
    }
  } finally {f.store.close();}
  const dream=scene();
  try {
    dream.add("dream",first+" It was all a dream.",3);
    dream.add("glasses",other,5);
    const result=await dream.ask("Where did I buy my amber vase? Why did I sell it?");
    expect(result.ids).toEqual(["glasses"]);
    expect(result.text).not.toContain("craft fair");
  } finally {dream.store.close();}
});

test("an exact denial of one action never supplies it or invalidates the other action",async()=>{
  const f=scene();
  const q="When did I sell my blue bicycle? Who gave it to me?";
  try{
    f.add("gift","Clem gave me my blue bicycle at graduation.",1);
    const positive="I sold my blue bicycle on Thursday.";
    const denial="Correction: I never sold my blue bicycle.";
    f.add("later",denial,7);
    f.add("sale",positive,4);
    f.add("early",denial,2);
    f.add("again",positive,8);
    for (const [i,s] of ["I didn't sell my blue bicycle before Tuesday.","I never sold our blue bicycle.",
        "We didn't sell my blue bicycle.","I never sold my blue bicycle cover."].entries())
      f.add("unrelated"+i,s,9);
    for(const [day,ids] of [[3,["gift"]],[5,["sale","gift"]],[7,["sale","gift"]],[8,["gift"]],[10,["again","gift"]]] as const)
      expect((await f.ask(q,{valid_at:at(day)})).ids).toEqual([...ids]);
    f.remove("again");
    const partial=await f.ask(q);
    expect(partial.ids).toEqual(["gift"]);
    expect(partial.text).toContain("question 2");
    expect(partial.text).not.toContain("Thursday");
    f.remove("later");
    expect((await f.ask(q)).ids).toEqual(["sale","gift"]);
    f.add("tied","I did not actually sell my blue bicycle.",4);
    expect((await f.ask(q)).ids).toEqual(["gift"]);
  } finally{f.store.close();}
});
