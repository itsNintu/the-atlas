import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {runStory} from "../scripts/companion-agent-transfer.ts";

// A correct place and time can repeat the whole question with the item
// still missing. Each answer must also stand on its own.
const orders=[
  ["Do you remember what I ordered from the kiosk after the concert?",
   "I ordered spiced cider from the kiosk after the concert and drank it on the train.",
   "I ordered from the kiosk after the concert and took a seat.",
   "Before the concert I ordered cocoa from the kiosk. I met Jules after the concert."],
  ["What did we order for supper at the restaurant by the river?",
   "We ordered barley soup for supper at the restaurant by the river.",
   "We ordered supper at the restaurant by the river.",
   "We ordered trout for supper at the restaurant by the post office. We walked by the river."],
  ["Which pastry did we order at the inn on our anniversary?",
   "On our anniversary we ordered a raspberry danish at the inn.",
   "We ordered a pastry at the inn on our anniversary.",
   "We ordered apple turnovers at the inn on our friends’ anniversary."],
  ["What did we order from the catalogue for our new studio?",
   "We mailed in a catalogue order for two easels for our new studio.",
   "We mailed in a catalogue order for our new studio.",
   "I ordered paint from the catalogue for our new studio."],
  ["What did I order for the opening party from the bakery?",
   "For the opening party I ordered a cheese pie from the bakery.",
   "I ordered something from the bakery for the opening party.",
   "For the opening party I ordered a walnut cake from the cafe across from the bakery."],
  ["Which fabric did I order by the yard for the window seat?",
   "I ordered blue velvet by the yard for the window seat.",
   "I ordered fabric by the yard for the window seat.",
   "I ordered blue silk by the yard for the drapes and sat on the window seat."],
  ["What was our first online purchase after we moved into the apartment?",
   "The first thing we bought online after we moved into the apartment was a striped rug.",
   "We made our first online purchase after we moved into the apartment.",
   "We bought a table online just before we moved into the apartment."],
  ["What did we get for our nephew at the science museum store?",
   "We bought our nephew a wooden robot at the science museum store.",
   "We got a little something for our nephew at the science museum store.",
   "We bought our niece a chemistry set at the science museum store."],
  ["What kind of tree did I pick up at the nursery that summer?",
   "I picked up a peach tree at the nursery that summer.",
   "I picked up a tree at the nursery that summer.",
   "I picked up a lemon tree at the nursery that spring."],
  ["What did I pick up for the drive at the gas station before the tunnel?",
   "At the gas station before the tunnel I picked up a bag of peanuts for the drive.",
   "I picked up something for the drive at the gas station before the tunnel.",
   "I picked up fresh apples for the drive at the gas station after the tunnel."],
  ["What did I order for my sister using my reward points?",
   "I used my reward points to order my sister a silk scarf.",
   "I used my reward points to order something for my sister.",
   "I used my reward points to order my cousin a cap. My sister was at lunch."],
  ["What did we order to share at the tavern after the film?",
   "After the film, we went to the tavern and ordered a plate of olives to share.",
   "We ordered something to share at the tavern after the film.",
   "We ordered tortilla chips to share at the tavern before the film."],
  ["What was it I picked up at the bakery on the way to the station?",
   "On the way to the station I picked up a loaf of bread at the bakery.",
   "I paid for what I picked up at the bakery on the way to the station.",
   "On the way home from the station I picked up muffins at the bakery."],
  ["Remember the art store next to the library? What did I buy there for my desk?",
   "I bought a folding easel at the art store next to the library for my desk.",
   "I bought a little something for my desk at the art store next to the library.",
   "I bought a gift for my sister at the art store next to the library."],
  ["What did I have delivered from the bakery for Mum on Friday?",
   "On Friday I ordered a plum tart from the bakery for Mum and had it delivered to her house.",
   "I had an order from the bakery delivered for Mum on Friday.",
   "On Friday I ordered a loaf from the bakery for Mum. I picked it up myself."],
  ["That little shop at the airport, what did we pick up there before the morning flight?",
   "The morning flight was delayed, so we picked up two magazines at the little airport shop before boarding.",
   "We paid for what we picked up at the little airport shop before the morning flight.",
   "We picked up a carton of juice at the little shop at the airport before the evening flight."],
  ["Which board game did we pick up at the toy store for the long weekend?",
   "For the long weekend we picked up a chess set at the toy store.",
   "We picked up a board game at the toy store for the long weekend.",
   "We picked up a checkers set at the toy store for the summer camp."],
] as const;

for (const [index,[query,answer,...others]] of orders.entries()) {
  test("an order needs a product and every stated detail — "+query,()=>{
    for (const ordinary of [true,false]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for (const text of others) expect(passageRelevant(query,text,ordinary),text).toBe(false);
    }
  });
  test("only the matching order can reach the host or the reader — "+query,async()=>{
    for (const compare of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("order-"+index,async({add,ask,forget})=>{
        await add("answer",4,answer,{predicate:"personal_moment"});
        await ask("alone",query,"The order.");
        for(const [i,s] of others.entries()) await add("other"+i,2+i,s,{predicate:"personal_moment"});
        await ask("mixed",query,"The order.");
        await forget("answer");
        await ask("removed",query,"Item unknown.");
      },false,undefined,compare ? {enabled:()=>true,async score({texts}){
        offered.push(...texts);
        return texts.map(text=>text===answer ? 20 : 95);
      }}:undefined);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="removed" ? [] : ["answer"]);
        expect(row.agent_context.includes(answer),row.label).toBe(row.label!=="removed");
        for (const text of others) expect(row.agent_context).not.toContain(text);
      }
      for (const text of others) expect(offered).not.toContain(text);
    }
  });
}

test("a different shop, date or location on a separate activity cannot identify an order",()=>{
  const question=orders[0][0];
  for (const text of [
    "I heard I ordered a ginger tea from the kiosk after the concert.",
    "I nearly ordered a sandwich from the kiosk after the concert.",
    "I ordered a mug from the kiosk for delivery after the concert.",
    "I ordered a sandwich after the concert and bought a postcard from the kiosk.",
    "I ordered a sandwich from the kiosk. We ate it after the concert.",
    "I ordered a sandwich from the kiosk before the concert and again after the concert.",
    "I ordered a sandwich after I came back from the kiosk after the concert.",
    "I ordered a bagel from a shop just down the street from the kiosk after the concert.",
    "I ordered coffee from the kiosk after the concert. Actually, it was tea.",
    "I ordered coffee from the kiosk after the concert. I made that up.",
  ]) expect(passageRelevant(question,text),text).toBe(false);
});

test("a second recipient, another delivery or a command cannot identify the requested goods",()=>{
  for(const [query,text] of [
    [orders[0][0],"After the concert I ordered a book from the kiosk before the concert."],
    [orders[3][0],"We mailed in a catalogue order for a table for our new studio. Actually, no."],
    [orders[6][0],"Our first online purchase after we moved into the apartment was a disappointment."],
    [orders[6][0],"Our first purchase after we moved into the apartment was a lamp."],
    [orders[7][0],"We bought our nephew a train at the science museum store for our aunt."],
    [orders[7][0],"We got a hug for our nephew at the science museum store."],
    [orders[9][0],"I picked up a hitchhiker for the drive at the gas station before the tunnel."],
    [orders[10][0],"I used my reward points to order my sister a cake for my brother."],
    [orders[11][0],"After the film, we went to the tavern and ordered the diners to share."],
    [orders[11][0],"After the film, we went to the tavern and ordered the servers to share."],
    [orders[13][0],"I bought a scarf at the art store next to the library for my desk. I was only dreaming."],
    [orders[14][0],"On Friday I ordered bread from the bakery for Mum and ordered a mug and had it delivered to her house."],
    [orders[15][0],"We picked up the flight crew at the little airport shop before the morning flight."],
    [orders[16][0],"We picked up a chess clock at the toy store for the long weekend."],
  ]) expect(passageRelevant(query,text),text).toBe(false);
});

test("the requested qualifier can follow the product directly",()=>{
  for (const [index,text] of [
    [10,"I ordered a wool hat for my sister using my reward points."],
    [11,"After the film we ordered a pizza to share at the tavern."],
    [11,"We ordered a hot fudge sundae to share at the tavern after the film."],
    [14,"I ordered a loaf from the bakery for Mum on Friday and had it delivered."],
  ] as const) expect(passageRelevant(orders[index][0],text),text).toBe(true);
});
