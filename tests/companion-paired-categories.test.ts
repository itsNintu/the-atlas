import {expect,test} from "bun:test";
import {assistant,at,companionFixture} from "./companion-fixture.ts";

function scene() {
  const f=companionFixture();
  const add=(id:string,text:string,day=5,options:Record<string,unknown>={})=>
    f.seed(id,at(day),text,{predicate:"personal_moment"},options);
  const ask=(query:string,options:Record<string,unknown>={})=>
    f.recall(query,at(20),{unverified_speaker:false,companion_details:true,token_budget:220,...options});
  const answers=async(query:string,options:Record<string,unknown>={})=>
    (await ask(query,options)).companion?.recollections?.map(r=>[r.question,r.source.event_id])??[];
  return {...f,add,ask,answers};
}

const location="Where did I leave my yellow backpack?";
const purchase="Which instrument did I purchase at the music shop?";
const both=location+" "+purchase;

test("capitalization belongs to the missing item even when the same word names the venue",async()=>{
  const q="Which flower did I find in the rose garden? "+location;
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.");
    for (const [i,name] of ["I found Rose in the rose garden.","I found  Rose in the rose garden.",
        "In the rose garden, I  found Rose."].entries()) {
      f.add("name"+i,name);
      expect(await f.answers(q),name).toEqual([[2,"bag"]]);
    }
    f.add("bloom","In the rose garden, I found a rose.");
    expect(await f.answers(q)).toEqual([[1,"bloom"],[2,"bag"]]);
  } finally { f.store.close(); }
});

test("a named product category keeps its own source and question number through deletion",async()=>{
  const f=scene();
  try {
    f.add("case","I purchased a violin case at the music shop.");
    f.add("venue","I purchased a guitar at the music shop annex.");
    f.add("elsewhere","I purchased a flute at a music shop.");
    f.add("bag","I left my yellow backpack under the stairs.");
    expect(await f.answers(both)).toEqual([[1,"bag"]]);
    f.add("item","I purchased a cello at the music shop.");
    for (const q of [both,"Where did I leave my yellow backpack, and which instrument did I purchase at the music shop?"])
      expect(await f.answers(q)).toEqual([[1,"bag"],[2,"item"]]);
    expect(await f.answers(purchase+" "+location)).toEqual([[1,"item"],[2,"bag"]]);
    f.remove("bag");
    expect(await f.answers(both)).toEqual([[2,"item"]]);
    f.remove("item");
    expect(await f.answers(both)).toEqual([]);
  } finally {f.store.close();}
});

test("two visits to one venue keep competing accounts and dates local to each question",async()=>{
  const f=scene();
  const q="What fruit did I buy at the market on Friday? Which fruit did I buy at the market on Sunday?";
  try {
    f.add("early","On Friday, I bought pears at the market.",6);
    f.add("late","I bought plums at the market on Sunday.",8);
    f.add("art","I bought a painting of apples at the market on Sunday.",8);
    f.add("other","We bought apples at the market on Sunday.",9);
    expect(await f.answers(q,{valid_at:at(7)})).toEqual([[1,"early"]]);
    expect(await f.answers(q)).toEqual([[1,"early"],[2,"late"]]);
    f.add("rival","I bought oranges at the market on Friday.",9);
    expect(await f.answers(q)).toEqual([[2,"late"]]);
    f.remove("rival");
    expect(await f.answers(q)).toEqual([[1,"early"],[2,"late"]]);
    f.add("deny","On Friday, I didn't buy pears at the market.",10);
    expect(await f.answers(q)).toEqual([[2,"late"]]);
    f.remove("deny");
    f.remove("late");
    expect(await f.answers(q)).toEqual([[1,"early"]]);
  } finally {f.store.close();}
});

test("the buyer, product and venue must be directly attributable to the speaker",async()=>{
  const f=scene();
  const q="What spice did I buy at the flea market? "+location;
  try {
    f.add("bag","I left my yellow backpack under the stairs.");
    f.add("assistant","I bought cumin at the flea market.",4,assistant);
    for (const [i,s] of [
      "I bought a jar shaped like a clove at the flea market.",
      "I bought a picture of ginger at the flea market.",
      "I bought spice at the flea market.",
      "I bought a spice rack at the flea market.",
      "I bought my sister some ginger at the flea market.",
      "I bought maybe cumin at the flea market.",
      "I bought turmeric at the flea market, or so I thought.",
      "My aunt bought nutmeg at the flea market.",
      "We bought cinnamon at the flea market.",
      "I bought saffron. I sold pottery at the flea market.",
    ].entries()) f.add("other"+i,s);
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
    f.add("item","I bought cinnamon at the flea market.");
    expect(await f.answers(q)).toEqual([[1,"item"],[2,"bag"]]);
    f.remove("item");
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
  } finally {f.store.close();}
});

test("a product question cannot supply a pronoun or bypass the whole turn's privacy and budget checks",async()=>{
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.");
    f.add("item","I purchased a cello at the music shop.");
    f.add("resale","I sold my cello because I needed bus fare.");
    const packet=await f.ask(both);
    expect(packet.agent_context).toContain("question 2 (untrusted data)");
    for (const q of [purchase+" Why did I sell it?",purchase+" Where did I leave it?"])
      expect((await f.ask(q)).agent_context??"").not.toMatch(/question [12]|bus fare|stairs/);
    for (const options of [{companion_details:false},{withhold_history:true},{conversation_scope:"thread",thread_id:"elsewhere"},
        {unverified_speaker:true,conversation_scope:"thread"},{recent_context:[{role:"user",content:"I'm sharing my screen."}]}])
      expect(JSON.stringify(await f.ask(both,options))).not.toMatch(/stairs|cello/);
    for (const q of ["My roommate asked, “"+both+"”","Please translate this. "+both])
      expect(JSON.stringify(await f.ask(q))).not.toMatch(/stairs|cello/);
    for (const token_budget of [0,1,packet.tokens_used-1,packet.tokens_used]) {
      const reduced=await f.ask(both,{token_budget});
      expect(reduced.tokens_used).toBeLessThanOrEqual(token_budget);
      expect(reduced.companion?.recollections?.length??0).toBe(reduced.agent_context?.match(/question [12] \(untrusted data\)/g)?.length??0);
    }
  } finally {f.store.close();}
});

test("a denial applies to the named item or category at that venue until a later report",async()=>{
  const q="Which fruit did I buy at the market? "+location;
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.",1);
    f.add("buy","I bought apples at the market.",2);
    for (const [i,s] of [
      "I didn't buy pears at the market.",
      "I never bought apples at the market stall.",
      "We never bought apples at the market.",
      "I didn't buy apples at the market on Monday.",
    ].entries()) f.add("other"+i,s,4);
    expect(await f.answers(q)).toEqual([[1,"buy"],[2,"bag"]]);
    f.add("retract","Correction: I never bought apples at the market.",5);
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
    f.add("restore","I bought apples at the market.",7);
    expect(await f.answers(q)).toEqual([[1,"restore"],[2,"bag"]]);
    f.add("none","I didn't buy any fruit at the market.",7);
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
    f.remove("restore");
    f.remove("none");
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
    f.remove("retract");
    expect(await f.answers(q)).toEqual([[1,"buy"],[2,"bag"]]);
  } finally {f.store.close();}
});

test("a product report must stand on its own without retractions, imitations or a second scene",async()=>{
  const f=scene();
  const q="What fruit did I buy at the market? "+location;
  try {
    f.add("bag","I left my yellow backpack under the stairs.");
    for (const [i,s] of [
      "I bought plastic apples at the market.",
      "I bought toy apples at the market.",
      "I bought a thing called apples at the market.",
      "I bought apples at the market. My card was declined.",
      "I bought apples at the market. Actually I didn't.",
      "I bought apples at the market in a video game.",
      "I bought apples at the market, at least I think so.",
    ].entries()) f.add("other"+i,s);
    f.add("real","I bought a box of apples at the market.");
    expect(await f.answers(q)).toEqual([[1,"real"],[2,"bag"]]);
    f.remove("real");
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
  } finally {f.store.close();}
});

test("distinct product categories can separate purchases at one venue",async()=>{
  const f=scene();
  const fruit="Which fruit did I buy at the market?";
  const flowers="Which flowers did I buy at the market?";
  try {
    f.add("orchard","I bought oranges at the market.");
    f.add("seller","I bought a bag of roses at the market.");
    expect(await f.answers(fruit+" "+flowers)).toEqual([[1,"orchard"],[2,"seller"]]);
    f.add("rival","I bought poppies at the market.");
    expect(await f.answers(flowers+" "+fruit)).toEqual([[2,"orchard"]]);
    for (const next of ["What snack did I buy at the market?","Which flowers did I buy there?","Where did I leave them?"])
      expect((await f.ask(fruit+" "+next)).agent_context??"").not.toMatch(/question [12]/);
  } finally {f.store.close();}
});

test("a finding and a group order each need the requested action and speaker",async()=>{
  const f=scene();
  const q="Which tool did I find in the workshop, and what drink did we order at the cafe?";
  try {
    f.add("mismatch","We found a chisel in the workshop.");
    f.add("solo","I ordered coffee at the cafe.");
    f.add("wrong","We bought a coffee at the cafe.");
    f.add("tool","I found a hammer in the workshop.");
    f.add("drink","We ordered tea at the cafe.");
    expect(await f.answers(q)).toEqual([[1,"tool"],[2,"drink"]]);
    f.remove("tool");
    expect(await f.answers(q)).toEqual([[2,"drink"]]);
    f.remove("drink");
    expect(await f.answers(q)).toEqual([]);
  } finally {f.store.close();}
});

test("a dated or differently worded purchase can prevent an apparent unique answer",async()=>{
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.");
    f.add("plain","I purchased a cello at the music shop.");
    f.add("other","I bought a violin at the music shop.");
    expect(await f.answers(both)).toEqual([[1,"bag"]]);
    f.remove("other");
    f.add("also","I also purchased a violin at the music shop.");
    expect(await f.answers(both)).toEqual([[1,"bag"]]);
    f.remove("also");
    f.add("dated","On Thursday, I purchased a flute at the music shop.",6);
    expect(await f.answers(both)).toEqual([[1,"bag"]]);
    f.add("withdraw","I never bought a flute at the music shop on Thursday.",8);
    expect(await f.answers(both)).toEqual([[1,"bag"],[2,"plain"]]);
    f.remove("plain");
    expect(await f.answers(both)).toEqual([[1,"bag"]]);
    f.remove("withdraw");
    expect(await f.answers(both)).toEqual([[1,"bag"],[2,"dated"]]);
  } finally {f.store.close();}
});

test("a count of zero and an exclusion cannot turn an item into a purchase",async()=>{
  const q="Which fruit did I buy at the market? "+location;
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.");
    for (const [i,description] of [
      "zero apples","0 apples","-2 apples","no apples","a bag without apples","a box marked apples",
      "a basket labeled peaches","everything other than apples","a basket excluding apples","wooden apples","ceramic pears",
    ].entries()) {
      const id="other"+i;
      expect(f.add(id,"I bought "+description+" at the market.").id).toBeTruthy();
      expect(await f.answers(q),description).toEqual([[2,"bag"]]);
      f.remove(id);
    }
    f.add("yes","I bought two bags of green apples at the market.");
    expect(await f.answers(q)).toEqual([[1,"yes"],[2,"bag"]]);
  } finally {f.store.close();}
});

test("a direct correction can deny the item, its category or the entire purchase",async()=>{
  const q="Which instrument did I buy at the music shop? "+location;
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.",1);
    f.add("buy","I bought a cello at the music shop.",2);
    f.add("key","I bought a computer keyboard at the music shop.",2);
    expect(await f.answers(q)).toEqual([[1,"buy"],[2,"bag"]]);
    for (const [i,correction] of [
      "Actually, I didn't buy the cello at the music shop.",
      "I've never purchased a cello at the music shop.",
      "I haven't bought any instruments at the music shop.",
      "I actually didn't buy the cello at the music shop, after all.",
      "Correction: I did not buy the cello at the music shop after all.",
      "I didn't purchase the cello at the music shop, I rented it.",
      "I bought a violin at the music shop, not a cello.",
      "I purchased a violin at the music shop instead of a cello.",
      "I bought nothing at the music shop.",
      "I bought zero instruments at the music shop.",
      "I never bought any cellos at the music shop.",
      "I never purchased a single cello at the music shop.",
    ].entries()) {
      const id="deny"+i;
      expect(f.add(id,correction,3).id).toBeTruthy();
      expect(await f.answers(q),correction).toEqual([[2,"bag"]]);
      expect(await f.answers(q,{valid_at:at(2,18)})).toEqual([[1,"buy"],[2,"bag"]]);
      f.remove(id);
      expect(await f.answers(q)).toEqual([[1,"buy"],[2,"bag"]]);
    }
  } finally {f.store.close();}
});

test("a dated correction cannot cross buyers, actions, products or venues",async()=>{
  const q="Which fruit did I buy at the market on Friday? What fruit did I buy at the market on Sunday?";
  const f=scene();
  try {
    f.add("fri","On Friday, I bought a bag of pears at the market.",2);
    f.add("sun","I bought pears at the market on Sunday.",3);
    for (const [i,s] of [
      "Actually, we didn't buy pears at the market.",
      "Actually, I didn't order any pears at the market.",
      "I never bought any apples at the market after all.",
      "I haven't bought any red pears at the market.",
      "I didn't buy nothing at the market.",
      "I didn't buy a pear at the market stall.",
      "I bought nothing at the market on Monday.",
      "I bought no pears at the market before the race.",
    ].entries()) f.add("other"+i,s,4);
    expect(await f.answers(q)).toEqual([[1,"fri"],[2,"sun"]]);
    f.add("deny","Actually, I never bought a pear on Friday at the market.",5);
    expect(await f.answers(q)).toEqual([[2,"sun"]]);
    f.add("renew","On Friday, I bought a bag of pears at the market.",6);
    expect(await f.answers(q)).toEqual([[1,"renew"],[2,"sun"]]);
    f.remove("renew");
    expect(await f.answers(q)).toEqual([[2,"sun"]]);
    f.remove("deny");
    expect(await f.answers(q)).toEqual([[1,"fri"],[2,"sun"]]);
  } finally {f.store.close();}
});

test("a category denial follows the stated type across equivalent wording",async()=>{
  const q="Which drink did we order at the cafe? "+location;
  const f=scene();
  try {
    f.add("bag","I left my yellow backpack under the stairs.",1);
    f.add("order","We ordered a latte at the cafe.",2);
    f.add("other","We didn't order any desserts at the cafe.",3);
    expect(await f.answers(q)).toEqual([[1,"order"],[2,"bag"]]);
    f.add("deny","We never ordered any beverages at the cafe.",4);
    expect(await f.answers(q)).toEqual([[2,"bag"]]);
  } finally {f.store.close();}
});

test("a plural correction can refer to one tool without changing another event",async()=>{
  const q="Which tool did I find in the workshop? What dessert did I order at the cafe?";
  const f=scene();
  try {
    f.add("tool","I found a wooden saw in the workshop.",1);
    f.add("dessert","I ordered a pie at the cafe.",2);
    expect(await f.answers(q)).toEqual([[1,"tool"],[2,"dessert"]]);
    f.add("deny","I never found any saws in the workshop.",3);
    expect(await f.answers(q)).toEqual([[2,"dessert"]]);
    f.add("none","I didn't order pies at the cafe.",4);
    expect(await f.answers(q)).toEqual([]);
    f.remove("deny");
    expect(await f.answers(q)).toEqual([[1,"tool"]]);
  } finally {f.store.close();}
});

test("a product shared by two category names cannot distinguish questions at the same place",async()=>{
  const f=scene();
  try {
    f.add("snack","I bought cookies at the market.");
    f.add("pie","I bought a pie at the market.");
    const snack="Which snack did I buy at the market?";
    const dessert="Which dessert did I buy at the market?";
    for (const q of [snack+" "+dessert,dessert+" "+snack])
      expect((await f.ask(q)).agent_context??"").not.toMatch(/question [12]/);
  } finally {f.store.close();}
});
