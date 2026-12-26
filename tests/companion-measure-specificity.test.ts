import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const examples=[
  ["What did I pay to join the pottery class?",
    "I paid eight dollars to join the pottery class.",
    "I paid in cash to join the pottery class.",
    "I paid $32 to join the printmaking class.",
    "I joined a printmaking class for $14 at the same center as the pottery class.",
    "I paid twenty dollars for the pottery class handbook.",
    "I paid $7.50 for lunch at the pottery class."],
  ["Do you remember what I paid per jar for the pickles at the market?",
    "I bought the pickles at the market for €3 a jar.",
    "I got pickles at the market in a jar.",
    "I paid €9 for the pickles at the market.",
    "I paid $7 a box for the pickles at the market.",
    "I paid $3 per jar for pickles at the fair on my way back from the market.",
    "I bought a jar of pickles and a tin of crackers for $10 at the market."],
  ["What did my heaviest squash weigh at the show?",
    "My heaviest squash weighed eleven pounds at the show.",
    "I weighed my heaviest squash at the show.",
    "I weighed his heaviest squash at the show and it was 14 pounds.",
    "I sold my heaviest squash at the show for seven pounds."],
  ["What distance did I cover on foot during the outing?",
    "I covered ten kilometres on foot during the outing.",
    "I covered ten kilometres by train during the outing.",
    "I covered six miles by car during the outing before walking home."],
  ["How much green paint went into my boat?",
    "I used 20 ml of green paint on my boat.",
    "I used green paint on my boat.",
    "I mixed 15 ml of yellow paint for my boat.",
    "I had 400 ml of green paint remaining from my boat."],
  ["How many friends came to my party?",
    "I invited 20 friends but only twelve came to my party.",
    "I invited four friends to my party."],
] as const;

for (const [i,[query,direct,...others]] of examples.entries())
test("exclude an unrelated measure before comparison for "+query,async()=>{
  for (const ordinary of [false,true]) {
    expect(passageRelevant(query,direct,ordinary)).toBeTrue();
    for (const text of others) expect(passageRelevant(query,text,ordinary),text).toBeFalse();
  }
  // Record which alternatives could leave the server. An unavailable
  // comparison leaves the ordinary result unchanged.
  const offered:string[]=[];
  const rows=await runStory("bound-unit-"+i,async({add,ask,forget})=>{
    await add("direct",2,direct,{predicate:"personal_moment"});
    await ask("alone",query,"Amount.");
    for (const [j,text] of others.entries()) await add("alternative"+j,j+5,text,{predicate:"personal_moment"});
    await ask("mixed",query,"Amount.");
    await forget("direct");
    await ask("withdrawn",query,"Unknown.");
  },false,undefined,{enabled:()=>true,async score({texts}){offered.push(...texts);return undefined}});
  // A mixed search can also abstain before offering any option.
  // Across the three calls only the direct account may be offered.
  expect(new Set(offered)).toEqual(new Set([direct]));
  for (const row of rows) {
    expect(row.skipped_sources).toEqual([]);
    for (const text of others) expect(row.agent_context).not.toContain(text);
    if (row.label==="withdrawn") {
      expect(row.agent_context).not.toContain(direct);
      expect(row.packed_sources).toEqual([]);
    }
  }
});

test("the value belongs to the speaker, action, occasion and requested kind",()=>{
  for (const [query,direct,...others] of [
    ["How much did my package weigh?",
      "My package weighed four pounds.",
      "I sent my package for five pounds.",
      "I paid eleven pounds to ship my package."],
    ["What was my final score in the bowling tournament?",
      "I finished the bowling tournament with 146 points.",
      "I wrote my final score in the bowling tournament on the board.",
      "I played four games in the bowling tournament.",
      "I watched Jo finish the bowling tournament with 204 points.",
      "I recorded Lee's score in the bowling tournament as 120 points."],
    ["What was my fare for the evening ferry?",
      "I paid £16 for the evening ferry.",
      "I paid £20 for the morning ferry because the evening ferry sold out."],
    ["Do you remember how much oil I packed for my trip?",
      "I packed 50 ml of oil left in my cupboard for my trip.",
      "I watched Jo pack 2 litres of oil for my trip.",
      "I checked my luggage before my trip. Tess packed 100 ml of oil.",
      "I had 20 ml of oil left when I got back from my trip."],
    ["How much did my grocery order come to?",
      "My grocery order came to $31.",
      "My grocery order arrived on Thursday."],
    ["How far did I row down the lake?",
      "I rowed 200 meters down the lake.",
      "I rowed 300 meters up the lake."],
    ["What percentage of my rent did I pay in April?",
      "In April I paid 60 percent of my rent.",
      "In August I paid 70 percent of my rent."],
  ]) {
    expect(passageRelevant(query,direct),direct).toBeTrue();
    for (const text of others) expect(passageRelevant(query,text),text).toBeFalse();
  }
});

test("a rate, a fee and a score can be stated in several ways",()=>{
  for (const [query,direct] of [
    ["What did I pay per jar for pickles?", "I paid four dollars per jar for pickles."],
    ["What did I pay per box for apples?", "I paid $ 5.40 per box for apples."],
    ["What did I pay per jar for pickles?", "I paid $3 for each jar of pickles."],
    ["What did I pay to enter the race?", "I paid $18 for entry at the race."],
    ["What was my final score in the league?", "My final score in the league was 168."],
    ["What was our final score on the course?", "We scored 205 on the course."],
    ["What was my final score in the league?", "My final score was 75 out of 100 in the league."],
    ["What distance did I cover on foot during the outing?", "I walked five miles by noon during the outing."],
    ["How much syrup did I use in my cake?","I used two cups of syrup in my cake and had one cup left over."],
  ]) expect(passageRelevant(query,direct),direct).toBeTrue();
});
