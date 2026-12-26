import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import {memoryTokens} from "../src/memory.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// All three accounts can be true. The nearest wording need not
// identify a cause, an owner or a particular participant.
const cases=[
  ["Why did I move the lemon tree before the street fair?",
    "I moved the lemon tree before the street fair because the wind split its pot.",
    "I moved the lemon tree before the street fair. I swept the steps later.",
    "I moved the cherry tree before the street fair because the lemon tree needed more space."],
  ["When the cafe closed, whose notebook did I return?",
    "When the cafe closed I returned Nora's notebook and cleared my table.",
    "I returned the notebook when the cafe closed. I caught the tram home.",
    "I returned Fran's umbrella when the cafe closed. The notebook was in my bag."],
  ["Whose silver bell did I borrow for the concert?",
    "I borrowed my neighbor's silver bell for the concert.",
    "I borrowed someone's silver bell for the concert. It rang beautifully.",
    "I polished Morgan's silver bell for the concert and borrowed a brass one."],
  ["Whose poem did I stand up to applaud after the recital?",
    "I gave Erin’s poem a standing ovation after the recital.",
    "I stood up to applaud a poem after the recital. The poet looked proud.",
    "I stood up to applaud Regan's speech after the recital. The poem was beautiful."],
  ["Who repaired my folding chair before the parade?",
    "I was still in the kitchen when Mina repaired my folding chair before the parade.",
    "I got my folding chair repaired before the parade. It held up all day.",
    "Before the parade Jake repaired my folding table. I still had a broken folding chair."],
  ["Where did I find the ivory button after the rehearsal?",
    "I found the ivory button under the piano after the rehearsal.",
    "I found the ivory button after the rehearsal. I was glad to have it back.",
    "After the rehearsal I found the green button by the piano. I was still missing the ivory button."],
  ["What did I take out of the picnic basket at the lake?",
    "At the lake I took a silver spoon out of the picnic basket.",
    "I took something out of the picnic basket at the lake. Then I walked back.",
    "I took a pen out of the canvas bag at the lake. I carried the picnic basket home."],
  ["Who painted my garden gate before the festival?",
    "My garden gate was painted by Ana before the festival.",
    "I hope Cy painted my garden gate before the festival.",
    "I painted my garden gate handle before the festival."],
  ["Why did I move the fish tank before the inspection?",
    "Because the floor was uneven, I moved the fish tank before the inspection.",
    "I moved the fish tank before the inspection, not because of the noise.",
    "I moved the fish tank stand before the inspection because it was dusty."],
  ["Where did I find the brass ring after the party?",
    "Under the couch I found the brass ring after the party.",
    "I found the brass ring on my own after the party.",
    "I went to the party. I found the brass ring in a bowl after the show."],
  ["What did I take out of the metal locker at the gym?",
    "Out of the metal locker at the gym I took a spare shirt.",
    "At the gym I took a few things out of the metal locker.",
    "I took a pair of socks out of the metal locker at the pool. I walked to the gym."],
  ["Whose camera did I borrow for the wedding?",
    "I borrowed a camera for the wedding. The camera belonged to Jody.",
    "I borrowed Luis's camera strap for the wedding.",
    "I borrowed Amra's camera for the festival. I used my own for the wedding."],
] as const;
const options={valid_at:undefined,unverified_speaker:false,companion_details:true,token_budget:220};

for (const [query,answer,partial,other] of cases) {
  test("only a direct answer can resolve "+query,async()=>{
    const f=companionFixture();
    try {
      const add=(id:string,text:string,day:number)=>{
        const {decision,e}=f.seed(id,at(day),text,{predicate:"personal_moment"});
        expect(companionEpisodeAllowed(decision,e),text).toBe(true);
      };
      const offered:string[]=[];
      const read=async(hit:boolean,extra={})=>{
        const p=await f.recall(query,at(15),{...options,...extra});
        expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],query).toEqual(hit ? ["answer"] : []);
        expect(p.agent_context).not.toContain(partial);
        expect(p.agent_context).not.toContain(other);
        expect(p.agent_context!.includes(answer)).toBe(hit);
        expect(memoryTokens(p.agent_context!)).toBe(p.tokens_used);
      };
      const check=async(hit:boolean)=>{
        await read(hit);
        f.memory.reader={enabled:()=>true,async score(req) {
          offered.push(...req.texts);
          return req.texts.map(s=>s===answer?18:30);
        }};
        await read(hit);
        expect(offered.every(s=>s===answer),query).toBe(true);
        f.memory.reader=undefined;
      };
      add("partial",partial,6);
      await check(false);
      add("other",other,8);
      await check(false);
      add("answer",answer,4);
      await check(true);
      await read(false,{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"});
      await read(false,{companion_details:false});
      await read(false,{withhold_history:true});
      await read(false,{token_budget:1});
      f.remove("answer");
      await check(false);
      f.remove("partial");
      await check(false);
    } finally {f.store.close()}
  });
}

const askWhy=cases[0][0],askWho=cases[4][0];
for (const [query,description,expected] of [
  [askWhy,"I moved the lemon tree before the street fair and I swept the steps because I had visitors.",false],
  [askWhy,"I moved the lemon tree before the street fair and swept the steps because I had visitors.",false],
  [askWhy,"I thought I moved the lemon tree before the street fair because the pot was cracked.",false],
  [askWhy,"I moved the lemon tree before the street fair because of something.",false],
  [askWhy,cases[0][1]+" I was wrong about why.",false],
  [askWhy,"I moved the lemon tree before the street fair. It was because the pot was cracked.",true],
  [askWhy,"I moved the lemon tree before the street fair. The problem was that the container had cracked.",true],
  [askWhy,"I moved the lemon tree before the street fair once I realized the wall was unstable.",true],
  [askWhy,"I moved the lemon tree before the street fair because I didn't want the wind to break the pot.",true],
  [askWhy,"The floor was wet, so I moved the lemon tree before the street fair.",true],
  [askWhy,"I moved the lemon tree before the street fair, maybe because the floor was wet.",false],
  [askWhy,"I moved the lemon tree after the street fair because of the frost.",false],
  [askWho,"I was impressed when he repaired my folding chair before the parade.",false],
  [askWho,"They repaired my folding chair before the parade.",false],
  [askWho,"I watched my sister as she repaired my folding chair before the parade.",true],
  [askWho,"I got my folding chair repaired by Elise before the parade.",true],
  [askWho,"It was Elise who repaired my folding chair before the parade.",true],
  [askWho,"I was in the kitchen when my folding chair was repaired by Elise before the parade.",true],
  [askWho,"I noticed my folding chair was repaired by the door before the parade.",false],
  [askWho,"I saw Tim at the parade. Tim repaired my folding chair before the concert.",false],
  [askWho,"I got my folding chair repaired by Tuesday before the parade.",false],
  [askWho,"I repaired my folding chair before the parade.",true],
  [askWho,"I noticed my folding chair was usable again. My neighbor had repaired it before the parade.",true],
  [askWho,"I had my folding chair repaired before the parade. My neighbor had fixed his fence.",false],
  [cases[2][0],"I borrowed a silver bell for the concert. It belonged to our music teacher.",true],
  [cases[2][0],"The silver bell I borrowed for the concert was Alba’s.",true],
  [cases[2][0],"My teacher owns the silver bell I borrowed for the concert.",true],
  [cases[2][0],"I borrowed a silver bell for the concert. A gold bell belonged to my sister.",false],
  [cases[2][0],"I borrowed my cousin's silver bell for the wedding.",false],
  [cases[2][0],"I borrowed my cousin's silver bell for another concert. I bought tickets for the concert.",false],
  [cases[2][0],"Noor lent me her silver bell for the concert. I borrowed it for a week.",true],
  [cases[2][0],"I borrowed the silver bell from Noor for the concert. The silver bell was hers.",true],
  [cases[5][0],"I found the ivory button after the rehearsal under the piano.",true],
  [cases[5][0],"I found the ivory button by accident after the rehearsal.",false],
  [cases[5][0],"I attended the rehearsal. I found the ivory button under a chair after the performance.",false],
  ["What did I take from the case?","I took a scarf from the staircase. I bought a case at the mall.",false],
  [cases[6][0],"The first thing I took out of the picnic basket at the lake was a wool blanket.",true],
  [cases[6][0],"I took something out of the picnic basket at the lake. It turned out to be a brass key.",true],
  [cases[6][0],"I took something out of the picnic basket at the lake. I had a spare notebook in my car.",false],
] as const) {
  test((expected?"keep a supported detail in ":"omit a missing detail in ")+description,async()=>{
    const f=companionFixture();
    try {
      const {decision,e}=f.seed("one",at(1),description,{predicate:"personal_moment"});
      expect(companionEpisodeAllowed(decision,e)).toBe(true);
      let offered=false;
      f.memory.reader={enabled:()=>true,async score(req){
        offered=true;
        return req.texts.map(()=>22);
      }};
      for (const extra of [{},{valid_at:at(8)},{recent_context:[{role:"user",content:"Hi."}]}]) {
        const p=await f.recall(query,at(9),{...options,...extra});
        expect(p.companion?.recollections?.map(x=>x.source.event_id)??[],JSON.stringify(extra)).toEqual(expected?["one"]:[]);
        if (!expected) expect(offered).toBe(false);
      }
    } finally {f.store.close();}
  });
}
