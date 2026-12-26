import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

const gift="What did I buy in Verona for my aunt?";
const pendant="In Verona I bought my aunt a glass pendant.";
const funds="What did we buy with the money from the book fair?";
const cabinet="We bought a display cabinet with the money from the book fair.";
const spice="Which spice did I buy in Seville?";
const spiceJar="I bought a jar of smoked paprika in Seville.";
const voucher="What did we spend the theatre voucher on?";
const tickets="We used the theatre voucher to buy matinee tickets.";

for (const [i,[query,direct,partial,other]] of [
  [gift,pendant,"I bought my aunt a present in Verona.","I bought my cousin a ring in Verona."],
  [funds,cabinet,"We spent the money from the book fair on one thing.","We bought a sofa with the money from the plant sale."],
  [voucher,tickets,"We spent the theatre voucher on one purchase.","We used the festival voucher to buy two tickets."],
  [spice,spiceJar,"I bought only one spice in Seville.","I bought cloves in Granada."],
  ["Which instrument did we buy at the barn sale?",
    "We came home from the barn sale with a violin we bought for thirty dollars.",
    "We bought one instrument at the barn sale.","We bought a banjo at the craft fair."],
  ["What kind of fruit did I buy at the orchard?",
    "I paid by the pound for fresh plums at the orchard and ate some on the way home.",
    "I bought one crate of fruit at the orchard.","I bought apples at the farmers market."],
  ["What did we buy on the train ride home?",
    "On the train home we bought a sandwich.",
    "We did buy one thing on the train ride home.","On the train ride out we bought lemonade."],
  ["What did I buy from Marta?",
    "Marta sold me her mountain bike before moving away.",
    "I paid for my purchase from Marta in cash.","I sold my old boots to Marta."],
  ["What did I spend my lottery winnings on?",
    "I used the money I won in the lottery to buy a silver bracelet.",
    "I spent my lottery winnings on just one item.","I used the money I won in the raffle to buy a tablet."],
].entries()) test("only a specific purchase should reach the reader or survive ranking — "+query,async()=>{
  for (const withReader of [false,true]) {
    const offered:string[]=[];
    const rows=await runStory("purchase-condition-"+i,async({add,ask,forget})=>{
      await add("partial",4,partial,{predicate:"personal_moment"});
      await add("other",3,other,{predicate:"personal_moment"});
      await ask("controls",query,"Unknown.");
      await add("direct",5,direct,{predicate:"personal_moment"});
      await ask("mixed",query,"Only the supported purchase.");
      await forget("direct");
      await ask("withdrawn",query,"Unknown.");
    },false,undefined,withReader ? {
      enabled:()=>true,async score({texts}) {
        offered.push(...texts);
        return texts.map(t=>t===direct?20:100);
      },
    }:undefined);
    for (const row of rows) {
      expect(row.skipped_sources,row.label).toEqual([]);
      expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["direct"]:[]);
      expect(row.agent_context,row.label).not.toContain(other);
      expect(row.agent_context,row.label).not.toContain(partial);
      if (row.label==="withdrawn") expect(row.agent_context).not.toContain(direct);
    }
    expect(offered).not.toContain(other);
    expect(offered).not.toContain(partial);
  }
});

function check(question:string,yes:string[],no:string[]) {
  for (const text of yes) expect(passageRelevant(question,text),text).toBe(true);
  for (const text of no) expect(passageRelevant(question,text),text).toBe(false);
}

test("a beneficiary can precede the item or follow it in a for phrase",()=>{
  check(gift,[
    pendant,"I bought my aunt a box of chocolates in Verona.",
    "In Verona I bought a ring for my aunt.",
    "For my aunt I bought a scarf in Verona.",
  ],[
    pendant.replace("my aunt","my uncle"),pendant.replace("my aunt","his aunt"),
    pendant.replace("my aunt","my aunt's cousin"),pendant.replace("my aunt ",""),
    pendant.replace("Verona","Milan"),"I bought my aunt a ring and wore it in Verona.",
    "I bought my aunt a gift in Verona.","I bought a present for my aunt in Verona.",
    "I bought a hat for her aunt in Verona.","I bought a hat for my aunt's friend in Verona.",
    "I bought what my aunt wanted in Verona.","I bought my aunt one thing in Verona.",
  ]);
  check("What did I buy for our camping trip?",["I bought a headlamp for our camping trip."],[
    "I bought what I needed for our camping trip.","I bought everything I wanted for our camping trip.",
    "I bought the one thing I needed for our camping trip.",
  ]);
});

test("the beneficiary can be the sole named owner of a one-word occasion",()=>{
  const report="After the puppy's checkup I bought her a padded harness because she was growing.";
  check("What did I buy for the puppy after her checkup?",[
    report,"I bought the puppy a padded harness after her checkup.",
  ],[
    report.replace("her","him"),report.replace("puppy's","kitten's"),report.replace("After","Before"),
    report.replace("her a padded harness","her a present"),report.replace("her","the puppy's trainer"),
    report.replace("I bought","we bought"),report.replace("her","a friend"),
    "After the puppy's checkup I bought a harness for my cat.",
  ]);
});

test("an item needs more detail than its category, a quantity or another product's subject",()=>{
  check(spice,[spiceJar,"In Seville I bought cinnamon."],[
    "I bought only one spice in Seville.","I bought cloves in Granada.",
    "I bought spices in Seville.","I bought just one spice in Seville.",
    "I bought a jar of spice in Seville.","I bought a book about cinnamon in Seville.",
    "I bought a cinnamon bun in Seville.","I bought cloves in Cordoba.",
    "I bought a bag of cloves and had lunch in Seville.",
    "I bought cloves before arriving in Seville.","I bought cloves to use in Seville.",
    "I bought a packet of cinnamon or cloves in Seville.","I bought my favorite spice in Seville.",
  ]);
  check("What kind of fruit did I buy at the farm?",["I bought a basket of plums at the farm."],[
    "I bought two boxes of fruit at the farm.","I bought a peach pie at the farm.",
    "I bought a bag of plums at the shop on the way to the farm.",
  ]);
  check("Which instrument did I buy at the sale?",["I bought a cello at the sale."],[
    "I bought a cello case at the sale.","I bought a case for a cello at the sale.",
    "I bought an instrument at the sale.",
  ]);
});

test("a payment source stays attached to the buyer and to the funding phrase",()=>{
  check(funds,[cabinet,"We used the money from the book fair to buy a display cabinet."],[
    cabinet.replace("book fair","garden party"),cabinet.replace(" from the book fair",""),
    cabinet.replace("book fair","book fair raffle"),cabinet.replace("We","They"),
    "We bought a display cabinet from the book fair with the money from a raffle.",
    "We bought a display cabinet with the money. We came back from the book fair.",
    "We bought a cabinet after he came with the money from the book fair.",
    "We used the money from the book fair to plan to buy a cabinet.",
    "We used the money from the book fair for a purchase yesterday.",
  ]);
  const pay="What did I buy with my second paycheck?";
  const sale="My second paycheck went towards a used road bike. I bought it from a neighbor.";
  check(pay,[sale,"I bought a used road bike with my second paycheck.",
    "I bought a used road bike with my second paycheck at the bike shop."],[
    sale.replace("second","first"),sale.replace("My","Her"),sale.replace("I bought","we bought"),
    sale.replace("I bought","I almost bought"),sale.replace("I bought it","I bought a helmet"),
    sale.replace("a used road bike","a bicycle or a scooter"),sale.split(". ")[0]+".",
    sale+" I made that up.",sale.replace("neighbor","neighbor and never paid"),
    sale.replace("a used road bike","one item"),sale.replace("a used road bike","a gift"),
    "I bought a bike with her second paycheck.","I bought a bike with my second bonus.",
    "I bought coffee with my second paycheck in my pocket.",
  ]);
  check(voucher,[tickets,"We spent the theatre voucher on a balcony seat."],[
    tickets.replace("theatre","concert"),tickets.replace("We","I"),
    "We spent the theatre voucher on one thing.","We used the theatre voucher at the counter.",
    "We used the theatre voucher to buy something.","We bought a playbill and used the theatre voucher later.",
  ]);
  check("What did we spend our quiz winnings on?",[
    "We spent our quiz winnings on a picnic basket.",
    "We used the money we won in the quiz to buy a picnic basket.",
  ],[
    "We spent our race winnings on a mug.","We spent our quiz winnings on one purchase.",
    "We used the money they won in the quiz to buy a picnic basket.",
    "We used the money we won in the raffle to buy a picnic basket.",
  ]);
});

test("the shop acting as seller must be the actual point of sale",()=>{
  const shop="What did we buy from the station shop?";
  check(shop,[
    "We bought a route map at the station shop while the crew was boarding.",
    "We purchased an atlas in the station shop.",
    "We bought a hand-made puzzle at the station shop.",
  ],[
    "We bought a magazine at the kiosk just outside the station shop.",
    "We bought a magazine from a friend at the station shop.","We bought a ticket for a show at the station shop.",
    "We bought a magazine at the station shop entrance.",
    "We bought a voucher to use at the station shop.",
    "We bought a magazine on the way home after browsing at the station shop.",
    "We bought a magazine sold at the station shop.",
    "We bought something at the station shop.",
  ]);
});

test("a shopping visit can introduce a single purchased product",()=>{
  const visit="I spent an hour looking at shirts in the club shop but the only thing I bought was a wool hat.";
  check("What did I buy at the club shop?",[
    visit,"I browsed badges in the club shop but all I bought was a program.",
  ],[
    visit.replace("club shop","hotel shop"),visit.replace("I spent","we spent"),
    visit.replace("I bought","we bought"),visit.replace("I bought","I almost bought"),
    visit.replace("a wool hat","a souvenir"),visit.replace("a wool hat","a hat at another store"),
    visit.replace("but","and left but"),
    "We browsed vests at the club shop but all I bought was a hat.",
    "I looked at scarves at the club shop but all I bought was a hat in the sports store.",
    "I came home from the club shop with a hat I bought elsewhere.",
  ]);
  const sale="We came home from the barn sale with a violin we bought for thirty dollars.";
  check("Which instrument did we buy at the barn sale?",[sale],[
    sale.replace("violin","violin case"),sale.replace("violin","musical instrument case"),
    sale.replace("barn sale","street market"),sale.replace("We came","They came"),
    sale.replace("we bought","I bought"),sale.replace("we bought","we almost bought"),
    sale.replace("for thirty dollars","at the shop on the way home"),
    sale.replace("a violin we bought for thirty dollars","a violin"),
  ]);
});

test("the item can follow the complete question subject or a negotiated price",()=>{
  const object="The souvenir I bought in Lima was a painted bowl.";
  check("What was the souvenir I bought in Lima?",[object,object.replace("painted","cheap")],[
    object.replace("Lima","Quito"),object.replace("I bought","we bought"),
    object.replace("I bought","I almost bought"),object.replace("a painted bowl","an item"),
    object.replace("souvenir","snack"),object.replace("a painted bowl","expensive"),
    object.replace("a painted bowl","a bargain"),object.replace("a painted bowl","the one in the window"),
    object+" I made that up.",
  ]);
  const offer="In April we talked the dealer at the art market down to ten dollars for a framed sketch and bought it.";
  check("What did we buy at the art market in April?",[offer],[
    offer.replace("April","May"),offer.replace("art market","street fair"),
    offer.replace("and bought it","and thought about it"),offer.replace("and bought it","and she bought it"),
    offer.replace("and bought it","and almost bought it"),offer.replace("a framed sketch","a sketch or a print"),
    offer.replace("a framed sketch","one thing"),
  ]);
});

test("omitting ride preserves mode of transport, direction and the action it describes",()=>{
  const trip="What did we buy on the train ride home?";
  check(trip,[
    "On the train home we bought a sandwich.",
    "We bought lemonade on the train ride home.",
  ],[
    "On the train ride out we bought lemonade.","On the ferry home we bought tea.",
    "We bought a novel for the train home.","We bought two tickets before boarding the train home.",
    "We bought a novel and read it on the train home.","We bought tea at the station.",
    "We bought a sandwich before getting on the train home.",
    "We bought a ticket to ride on the train home.",
    "We spent two dollars on the train ride home.",
    "On the train home we bought one thing.",
  ]);
});

for(const [query,paraphrase,literal] of [
  ["What did I buy from Sam?","Sam sold me a roll of silk.","I bought a brass bowl from Sam."],
  ["What did I pick up at the dairy store?","I stopped at the dairy store and bought a jug of milk.",
    "I picked up a wheel of cheese at the dairy store."],
  ["Which instrument did we buy at the barn sale?","We came home from the barn sale with a violin we bought for thirty dollars.",
    "We bought a grand piano at the barn sale."],
  ["What did I get myself as a graduation present?","I treated myself to a silver ring for graduation.",
    "I got myself a wristwatch as a graduation present."],
  ["What did I spend my lottery winnings on?","I used the money I won in the lottery to buy a canoe.",
    "I spent my lottery winnings on a motorcycle."],
]) test("two purchases remain ambiguous even when one repeats the question — "+query,async()=>{
  for(const withReader of [false,true]) {
    const offered:string[]=[];
    const rows=await runStory("competing-purchases",async({add,ask,forget})=>{
      await add("first",4,paraphrase,{predicate:"personal_moment"});
      await add("second",2,literal,{predicate:"personal_moment"});
      await ask("both",query,"Unknown.");
      await forget("second");
      await ask("first",query,"Only the first purchase.");
      await forget("first");
      await ask("none",query,"Unknown.");
    },false,undefined,withReader?{enabled:()=>true,async score({texts}){
      offered.push(...texts);
      return texts.map(text=>text===literal?80:10);
    }}:undefined);
    expect(rows.flatMap(row=>row.skipped_sources)).toEqual([]);
    expect(rows.map(row=>row.packed_sources)).toEqual([[],["first"],[]]);
    expect(offered).not.toContain(literal);
  }
});

test("a seller must personally sell an item to the right buyer",()=>{
  check("What did I buy from Sam?",["Sam sold me a roll of silk."],[
    "Sam said Lee sold me a roll of silk.","Sam sold my friend a roll of silk.",
    "I sold Sam a roll of silk.","Sam nearly sold me a roll of silk.",
    "Sam sold me on the idea of silk.","Sam sold me short.",
    "Sam sold me a roll of silk. I was mistaken.",
    "Sam sold me a roll of silk. Correction, it was a gift.",
    "Sam sold me a roll of silk. Actually I only borrowed it.",
    "Sam sold me a gift.","Sam sold me something.","Sam sold me nothing.",
  ]);
});

test("spending money can mean buying an item after comparing several options",()=>{
  const question="Which of those coats did we actually spend money on at the winter sale?";
  const direct="At the winter sale we tried six coats before buying the green wool coat.";
  check(question,[direct],[
    direct.replace("buying","considering"),direct.replace("green wool coat","green wool scarf"),
    direct.replace("winter sale","sample sale"),direct.replace("we tried","my friends tried"),
    "At the winter sale we spent time trying on coats.",
  ]);
});

test("a remembered voucher can be used in full without changing its identity",()=>{
  const query="I know we spent that music voucher at the fair. What did we get with it?";
  const direct="We cashed in the entire music voucher at the fair to buy a songbook.";
  check(query,[direct,direct.replace("entire","whole")],[
    direct.replace("music","meal"),direct.replace("the fair","the festival"),
    direct.replace("We cashed","I cashed"),direct.replace("a songbook","something"),
    "We walked around the fair and used a different music voucher for a flute.",
  ]);
});

test("a city and the first evening can introduce the same visitor's next action",()=>{
  const query="What did I buy on my first evening in Madrid?";
  const direct="I unpacked on my first evening in Madrid and went right back out. I bought a map at the station.";
  check(query,[direct],[
    direct.replace("Madrid","Barcelona"),direct.replace("my first","my last"),
    direct.replace("I unpacked","Alba unpacked"),direct.replace("I bought","Alba bought"),
    direct.replace("at the station","the following morning"),
    direct.replace("at the station","in Barcelona"),
    direct.replace("went right back out","caught a train to Barcelona"),
  ]);
});

test("a participant's activity starting with in cannot be treated as a purchase city",()=>{
  const query="Do you remember which soup I bought for lunch at the gallery cafe while Mum was in class?";
  const direct="While Mum was in class I bought a bowl of clam chowder for lunch at the gallery cafe.";
  check(query,[direct],[
    direct.replace("Mum","Dad"),direct.replace("in class","at home"),
    direct.replace("While","Before"),direct.replace("I bought","we bought"),
    direct.replace("chowder","pasta"),direct.replace("gallery","museum"),
    "I bought chowder at the gallery cafe and ate it while Mum was in class.",
  ]);
});
