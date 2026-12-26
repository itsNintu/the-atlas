import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

// Similar reports can share both the requested unit and the subject.
// The reader scores every offered account alike. It cannot supply a
// missing number or decide whether a booking proves participation.
const probes=[
  ["What distance did I cover on the track?",
    "I covered six miles on the track.",
    "I covered eight miles on the path beside the track."],
  ["What was my time for the final lap?",
    "I finished the final lap in 92 seconds.",
    "I finished the opening lap in 89 seconds."],
  ["How many guests turned up for my reading?",
    "I welcomed the audience at my reading and eighteen guests turned up.",
    "I had twenty guests sign up for my reading."],
  ["What fraction of my garden did I weed that morning?",
    "I weeded a quarter of my garden that morning.",
    "I weeded some of my garden that morning."],
  ["When I borrowed the blue wagon, what was the deposit?",
    "I left a $40 deposit when I borrowed the blue wagon.",
    "I left a deposit when I borrowed the blue wagon and returned it after ten days."],
] as const;

for (const [index,[query,direct,other]] of probes.entries()) {
  test("withhold an unsupported amount before comparison and after deletion: "+query,async()=>{
    const offers:string[]=[];
    for (const reader of [false,true]) {
      const rows=await runStory("quantity-"+index,async({add,ask,forget})=>{
        await add("other",6,other,{predicate:"personal_moment"});
        await ask("unsupported",query,"Unknown.",true);
        await add("direct",4,direct,{predicate:"personal_moment"});
        await ask("both",query,"Measurement.",true);
        await forget("direct");
        await ask("withdrawn",query,"Unknown.",true);
      },false,undefined,reader ? {enabled:()=>true,async score({texts}){
        offers.push(...texts);
        return texts.map(()=>100);
      }} : undefined);
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.agent_context).not.toContain(other);
        expect(row.packed_sources).not.toContain("other");
        if (row.label!=="both") {
          expect(row.packed_sources).toEqual([]);
          expect(row.agent_context).not.toContain(direct);
        } else if (reader) {
          expect(row.packed_sources).toEqual(["direct"]);
          expect(row.agent_context).toContain(direct);
        }
      }
    }
    expect(offers).toEqual([direct]);
  });
}

test("measurements stay attached to the requested charge, owner, action and occasion",()=>{
  for (const [query,direct,other] of [
    ["What did I spend on school supplies?", "I spent $25 on school supplies.", "I spent $9 on parking when I picked up school supplies."],
    ["What did my riding lesson cost?", "I paid £12 for my riding lesson.", "I paid £8 for lunch after my riding lesson."],
    ["How much did I end up paying for the tent?", "I paid $75 for the tent.", "I paid for the tent in cash."],
    ["What was the repair fee for my watch?", "I paid a repair fee of £50 for my watch.", "I paid £5 to park while I waited for the repair."],
    ["What did the mechanic charge me to fix my car?", "The mechanic charged me $80 to fix my car.", "The mechanic charged me $40 to tow my car."],
    ["How much did I tip the waiter?", "I tipped the waiter €4.", "I tipped the driver €3."],
    ["How much did I sell my sewing machine for?", "I sold my sewing machine for $93.", "I bought my sewing machine for $104."],
    ["How much did my parcel weigh?", "My parcel weighed 6 kg.", "I checked his parcel and it weighed 5 kg."],
    ["How many bottles did I give to the guide?", "I gave two bottles to the guide.", "I took two bottles from the guide."],
    ["How many brass buttons did I find?", "I found four brass buttons.", "I found five wooden buttons beside the brass pins."],
    ["How long did I swim on Saturday?", "I swam twenty minutes on Saturday.", "I swam thirty minutes on Monday."],
    ["How far did I ride downhill?", "I rode half a mile downhill.", "I rode 2 miles uphill."],
    ["How long was I away before lunch?", "I was away for two hours before lunch.", "I was away for an hour after lunch."],
    ["How much sugar did I use in my tea?", "I used 2 tsp sugar in my tea.", "I used sugar and 2 tsp lemon juice in my tea."],
    ["How much milk did I pour?", "I poured 5 ounces of milk.", "I bought 16 ounces of milk."],
    ["How many cups of tea did I drink?", "I drank three cups of tea.", "I spilled three cups of tea."],
    ["How much was my deposit?", "My deposit was 20 dollars.", "I paid 30 dollars on top of the deposit."],
    ["How long did I wait for the bus?", "I waited 15 minutes for the bus.", "I waited 12 minutes for a train and got on the bus."],
    ["How much wax went into my candle?", "I put 180 grams of wax into my candle.", "I heated wax for my candle for 20 minutes."],
    ["How much juice did I spill?", "I spilled half a litre of juice.", "I spilled juice and took five minutes to clean up."],
    ["How much clay did my bowl take?", "I used three pounds of clay for my bowl.", "My bowl took two days to make in clay."],
    ["How much space did my recording take up?", "My recording took up 640 MB.", "My recording was 35 minutes long."],
    ["What percentage of my vacation did I spend abroad?", "I spent 30% of my vacation abroad.", "I spent several days of my vacation abroad."],
    ["How many guests attended my fundraiser?", "Twelve guests registered but only ten attended my fundraiser.", "Twelve guests registered for my fundraiser."],
  ]) {
    for (const ordinary of [false,true]) {
      expect(passageRelevant(query,direct,ordinary),direct).toBe(true);
      expect(passageRelevant(query,other,ordinary),other).toBe(false);
    }
  }
});

test("other questions about a charge, a booking and work remain eligible",()=>{
  for (const [query,report] of [
    ["What did I spend my money on?", "I spent my money on stationery."],
    ["What did I pay for at the market?", "I paid for a basket at the market."],
    ["How many clients signed up for my seminar?", "Ten clients signed up for my seminar."],
    ["How many laps did I run?", "I ran five laps before going home."],
    ["How much care did my cat need?", "My cat needed a lot of care."],
    ["How much effort went into my garden?", "A lot of effort went into my garden."],
    ["How much space did my wardrobe take up?", "My wardrobe took up 10 square feet."],
    ["How much was my entry fee?", "I paid £7 for admission."],
    ["How much fun did I have on my birthday?", "I had a lot of fun on my birthday."],
    ["When I went to the beach, how far along did I get with my drawing?", "I drew the horizon at the beach."],
    ["How long did my break last?", "I stopped for my break. It lasted fifteen whole minutes."],
    ["How many people came to my talk?", "Fourteen people registered. Eight people came to my talk."],
  ]) expect(passageRelevant(query,report),query).toBe(true);
});
