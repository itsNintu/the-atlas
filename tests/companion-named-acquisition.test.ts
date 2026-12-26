import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {requestedEventDetail} from "../src/companion-event-detail.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const race="What did Mum get me from the riverside café after I beat her in a race at the park?";
const bakery="What did Mira buy me at the corner bakery?";
const bookshop="What did Jae get me at the station bookshop before my train arrived?";
const market="What did my sister buy for us from the winter market?";
const scenes=[
  [race,"After I beat her in a race at the park, Mum bought me a lemon tart from the riverside café.",
    "I finished a race at the park. Mum watched me from the riverside café and held up a sign.",
    "Mum got me a hot chocolate from the riverside café after she beat me in a race at the park.",
    "Mum got me something from the riverside café after I beat her in a race at the park."],
  [bakery,"At the corner bakery, Mira bought a cinnamon bun for me.",
    "Mira bought me a cinnamon bun at the station bakery.",
    "Mira bought herself a bread roll at the corner bakery. I joined her there.",
    "Mira and I met at the corner bakery to buy a loaf."],
  [bookshop,"Jae got me a map at the station bookshop before my train arrived.",
    "Jae visited the station bookshop to meet me before my train arrived.",
    "Jae bought me a pencil at the station bookshop after my train arrived.",
    "Jae bought a map before my train arrived and met me at the station bookshop."],
  [market,"My sister bought us a wool blanket at the winter market.",
    "My sister bought me a new hat from the winter market.",
    "My sister and I bought a candle at the winter market.",
    "My brother bought us a wool blanket from the winter market."],
] as const;

for (const [index,[query,answer,...others]] of scenes.entries()) {
  test("bind the buyer, recipient, item, outlet and occasion — "+query,async()=>{
    for (const ordinary of [false,true]) {
      expect(passageRelevant(query,answer,ordinary),answer).toBe(true);
      for (const other of others) expect(passageRelevant(query,other,ordinary),other).toBe(false);
    }
    for (const read of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("named-acquisition-"+index,async({add,ask,forget})=>{
        await add("answer",6,answer,{predicate:"personal_moment"});
        await ask("alone",query,"The named item.");
        for (const [j,other] of others.entries()) await add("other"+j,j+1,other,{predicate:"personal_moment"});
        await ask("mixed",query,"The named item.");
        if (read) expect(offered).toContain(answer);
        for (const other of others) expect(offered).not.toContain(other);
        offered.length=0;
        await forget("answer");
        await ask("withdrawn",query,"Unknown.");
      },false,undefined,!read?undefined:{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(text=>text===answer?15:90);
        },
      });
      for (const row of rows) {
        expect(row.skipped_sources).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(row.label==="withdrawn"?[]:["answer"]);
        expect(row.agent_context.includes(answer),row.label).toBe(row.label!=="withdrawn");
        for (const other of others) expect(row.agent_context).not.toContain(other);
      }
      expect(offered).toEqual([]);
    }
  });
}

test("the item can precede the recipient, the venue or a complete time clause",()=>{
  for (const [query,answer] of [
    [race,"Mum got me a cup of tea at the riverside café after I beat her in a race at the park."],
    [bookshop,"Before my train arrived, Jae bought a journal for me at the station bookshop."],
    [bakery,"Mira bought a loaf of rye bread at the corner bakery for me."],
    [market,"My sister purchased a pair of mittens for us from the winter market."],
    ["What did Noel get me at the deli on Tuesday?","On Tuesday Noel picked up a sandwich for me at the deli."],
    ["What did Tao get me from the fruit stand?","Tao got me fresh pears from the fruit stand."],
    ["What did Mum get me from the furniture store?","My mum bought me a coffee table from the furniture store."],
    ["Remind me what my dad got me at the market.","Dad got me some peaches from the market. I felt touched."],
  ]) expect(passageRelevant(query,answer),answer).toBe(true);
});

test("a visit, a different handoff, or an unnamed purchase leaves the answer open",()=>{
  for (const text of [
    "I bought Mira a cupcake at the corner bakery.",
    "Mira's sister bought me a cupcake at the corner bakery.",
    "Mira watched me buy a cupcake at the corner bakery.",
    "Mira bought me a cupcake. I met her at the corner bakery.",
    "Mira bought a cupcake at the corner bakery and gave it to her cousin for me.",
    "Mira nearly bought me a cupcake at the corner bakery.",
    "Mira got me a free sample at the corner bakery.",
    "Mira bought me a gift at the corner bakery.",
    "Mira bought me it at the corner bakery.",
    "Mira bought me a cupcake at the corner bakery. I made that up.",
    "Mira bought me a cupcake at the corner bakery. Correction, she bought it for Jo.",
  ]) expect(passageRelevant(bakery,text),text).toBe(false);
  for (const text of [
    "Mum got me a bag of sweets from the riverside café.",
    "Mum got me a bag of sweets from the riverside café before I beat her in a race at the park.",
    "Mum bought me a drink and left the riverside café after I beat her in a race at the park.",
    "Mum got me a seat at the riverside café after I beat her in a race at the park.",
    "Mum got me a job at the riverside café after I beat her in a race at the park.",
    "Mum got me a ride home from the riverside café after I beat her in a race at the park.",
    "Mum got me a table for two at the riverside café after I beat her in a race at the park.",
    "Mum got me nervous at the riverside café after I beat her in a race at the park.",
    "Mum got me lost at the riverside café after I beat her in a race at the park.",
    "Mum got me a basket at the riverside café. I beat her in a race at the park.",
    "Mum got me a basket from the riverside café after I beat her in a race at the stadium.",
  ]) expect(passageRelevant(race,text),text).toBe(false);
  for (const text of [
    "Jae got me a map at the station bookshop before my train arrived. Jo got me a card too.",
    "Jae bought me a map before my train arrived at the station bookshop.",
    "Before my train arrived at the station bookshop, Jae bought me a map.",
  ]) expect(passageRelevant(bookshop,text),text).toBe(false);
});

test("ordinary transport, results and unidentified actors stay outside the outlet question",()=>{
  for (const ask of [
    "what did sam bring me from the market",
    "what did sam get me from the station",
    "what did sam get me for graduation",
    "what did sam get me to do at the café",
    "what did she get me at the market",
    "what did i get for winning the race",
  ]) expect(requestedEventDetail(ask),ask).toBeUndefined();
});
