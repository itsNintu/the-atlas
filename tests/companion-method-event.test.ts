import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";
import {requestedEventDetail} from "../src/companion-event-detail.ts";

const work="How did I start my first public lecture once the lights failed?";
const repair="How did we straighten the frame of my bicycle after I fell at the park?";
const cleaning="How did we clean the straps of my backpack after I slipped at the lake?";
const cases=[
  [work,"Once the lights failed, I started my first public lecture with a riddle.",
    "The lights failed at my first public lecture. I held my notes up to a candle.",
    "I started my first public lecture once the lights failed.",
    "I started my second public lecture with a riddle once the lights failed."],
  [repair,"After I fell at the park, we straightened the frame of my bicycle with a clamp.",
    "We straightened the frame of my bicycle after I fell at the park.",
    "I straightened the frame of my bicycle with a clamp after I fell at the park.",
    "We straightened the frame of my bicycle with a clamp before I fell at the park."],
  [cleaning,"We cleaned the straps of my backpack using a brush after I slipped at the lake.",
    "We cleaned the straps of my backpack after I slipped at the lake. I found a brush.",
    "We cleaned the straps of my backpack with a brush after I slipped at the beach.",
    "We cleaned the straps of my sandals with a brush after I slipped at the lake."],
] as const;

for (const [i,[question,answer,...others]] of cases.entries()) {
  test("require the method on the requested action and occasion — "+question,()=>{
    for (const ordinary of [false,true]) {
      expect(passageRelevant(question,answer,ordinary),answer).toBeTrue();
      for (const story of others) expect(passageRelevant(question,story,ordinary),story).toBeFalse();
    }
  });

  test("a score cannot recover a missing method before or after withdrawal — "+question,async()=>{
    for (const read of [false,true]) {
      const offered:string[]=[];
      const rows=await runStory("method-"+i,async({add,ask,forget})=>{
        const check=(id:string)=>ask(id,question,"The method, if known.");
        for(const [j,story] of others.entries()) await add("topic"+j,j+1,story,{predicate:"personal_moment"});
        await check("unavailable");
        await add("method",6,answer,{predicate:"personal_moment"});
        await check("known");
        // The ordinal lookup permits a reader veto. Fully verified
        // unnumbered reports need no reader at all.
        if (read && question===work) expect(offered).toContain(answer);
        else expect(offered).toEqual([]);
        for (const story of others) expect(offered).not.toContain(story);
        offered.length=0;
        await forget("method");
        await check("withdrawn");
        for(const [j] of others.entries()) await forget("topic"+j);
        await add("alone",8,answer,{predicate:"personal_moment"});
        await check("alone");
      },false,undefined,read?{
        enabled:()=>true,
        async score({texts}) {
          offered.push(...texts);
          return texts.map(t=>t===answer?10:90);
        },
      }:undefined);
      for(const [index,row] of rows.entries()) {
        const expected=[[],["method"],[],["alone"]][index];
        expect(row.skipped_sources,row.label).toEqual([]);
        expect(row.packed_sources,row.label).toEqual(expected);
        if (expected.length) expect(row.agent_context).toContain(answer);
        else expect(row.agent_context).toBe("");
      }
      expect(offered.every(t=>t===answer)).toBe(true);
    }
  });
}

test("the method can be a named means or an action, with the earliest event at either end",async()=>{
  for (const [q,answer] of [
    [work,"I began my first public lecture by singing once the lights failed."],
    [work,"Using a hymn, I started my first public lecture once the lights failed."],
    ["How did I start my first in-person poetry reading once the ink on my pages faded?",
      "Once the ink on my pages faded, I opened my first in-person poetry reading by asking a question."],
    [work,"I opened my first public lecture with a question after the lights failed."],
    [repair,"We used a clamp to straighten the frame of my bicycle after I fell at the park. It worked."],
    [work,"The lights failed. Then I opened my first public lecture with a riddle."],
    [cleaning,"After I slipped at the lake, we cleaned the straps of my backpack by hand."],
    ["How did I polish the top of my cabinet once the oil dried?",
      "Once the oil dried I polished the top of my cabinet by rubbing it with a cloth."],
    ["After the fan stopped, how did we cool the small bedroom?",
      "We cooled the small bedroom with ice after the fan stopped."],
  ]) {
    expect(passageRelevant(q,answer),answer).toBeTrue();
    const [row]=await runStory("other-methods",async({add,ask})=>{
      await add("answer",1,answer,{predicate:"personal_moment"});
      await ask("check",q,"");
    });
    expect(row.skipped_sources,answer).toEqual([]);
    expect(row.packed_sources,answer).toEqual(["answer"]);
    expect(row.agent_context).toContain(answer);
  }
});

test("a scene, participant or unrelated task cannot supply the method",()=>{
  for (const text of [
    "I started my first public lecture with Maya once the lights failed.",
    "I started my first public lecture with my sister once the lights failed.",
    "I started my first public lecture with her once the lights failed.",
    "I started my first public lecture with something once the lights failed.",
    "I started my first public lecture with the instructor once the lights failed.",
    "I started my first public lecture by doing it once the lights failed.",
    "I started my first public lecture by doing it for them once the lights failed.",
    "I started my first public lecture with my usual method once the lights failed.",
    "With Maya, I started my first public lecture once the lights failed.",
    "With perhaps a question, I started my first public lecture once the lights failed.",
    "The lights failed. I started my first public lecture with a song before the show.",
    "“Once the lights failed, I started my first public lecture with a riddle.”",
    "Once the lights failed, I started my first public lecture with a riddle in a dream.",
    "I started my first public lecture by noon once the lights failed.",
    "I started my first public lecture by the stage once the lights failed.",
    "I started my first public lecture after the lights flickered.",
    "The lights failed. I started my first public lecture with a question after the microphone failed.",
    "Once the lights failed, I started my first public lecture and ended with a question.",
    "Once the lights failed, I almost started my first public lecture with a riddle.",
    "Once the lights failed, I started my first public lecture with a riddle. I made that up.",
    "Once the lights failed, I started my first public lecture with a riddle. I was mistaken.",
    "Once the lights failed, I started my first public lecture with a riddle. Actually it was a song.",
    "Did I start my first public lecture with a riddle once the lights failed?",
    "I heard that I started my first public lecture with a song once the lights failed.",
    "I started my first public lecture with a question.",
    "I watched her start my first public lecture with a question once the lights failed.",
    "I started my first public lecture notes with a question once the lights failed.",
  ]) expect(passageRelevant(work,text),text).toBeFalse();
  for (const text of [
    "We straightened the frame of my bicycle after I fell at the park with a clamp.",
    "We used a clamp to straighten my bicycle seat after I fell at the park. It worked.",
    "We used a clamp to straighten the frame of my bicycle after I fell at the park.",
    "We used a clamp to straighten the frame of my bicycle after I fell at the park. It failed.",
    "I fell at the park. We straightened the frame of my bicycle with a clamp after we slipped.",
    "After I fell at the park, I watched the mechanic straighten the frame of my bicycle with a clamp.",
  ]) expect(passageRelevant(repair,text),text).toBeFalse();
});

test("other kinds of questions still use their usual checks",()=>{
  for (const q of [
    "how did the school play start once the lights failed",
    "how did i feel once the lights failed",
    "how did i get my bicycle back after the race",
    "how should i start my lecture after the lights fail",
    "how did i start my first public lecture once the lights failed and who was there",
    "how did i start my first once upon a time lecture",
    "how did i open my first open mic once again",
  ]) expect(requestedEventDetail(q),q).toBeUndefined();
});

test("once inside an ordinal title stays part of that title",async()=>{
  const rows=await runStory("once-title",async({add,ask})=>{
    const query="How did I start my first Once Upon a Time lecture?";
    await add("other",7,"I started my first Halloween lecture with a quiz and played Once Upon a Time.",{predicate:"personal_moment"});
    await ask("wrong title",query,"");
    await add("title",6,"I started my first Once Upon a Time lecture with a quiz.",{predicate:"personal_moment"});
    await ask("right title",query,"");
  });
  expect(rows.map(r=>r.packed_sources)).toEqual([[],["title"]]);
  for (const row of rows) expect(row.skipped_sources).toEqual([]);
});

for (const [question,answer,other,no,unrelated] of [
  [work,cases[0][1],"I started my first public lecture with a story once the lights failed.",
    "Once the lights failed, I never started my first public lecture.",
    "Once the lights failed, I never started my second public lecture."],
  [repair,cases[1][1],"We straightened the frame of my bicycle with a hammer after I fell at the park.",
    "We didn't straighten the frame of my bicycle by using a clamp after I fell at the park.",
    "We didn't straighten the frame of my bicycle using a file after I fell at the park."],
]) test("a competing account or later denial cannot win on score — "+question,async()=>{
  const offered:string[][]=[];
  const rows=await runStory("method-conflicts",async({add,ask,forget})=>{
    const tell=(key:string,age:number,text:string)=>add(key,age,text,{predicate:"personal_moment"});
    const check=(id:string)=>ask(id,question,"");
    await tell("first-denial",12,no);
    await tell("method",10,answer);
    await tell("different",9,unrelated);
    await check("a later direct account");
    await tell("other",8,other);
    await check("unresolved conflict");
    await forget("other");
    await check("one left");
    await tell("retraction",7,answer+" I was mistaken.");
    await check("retracted");
    await forget("retraction");
    await tell("same-denial",6,no);
    await check("denial repeated later");
    await tell("retold",5,answer);
    await check("account repeated later");
    await forget("retold");
    await check("newer denial remains");
    await forget("same-denial");
    await check("original available again");
    await tell("never",4,question===work?"I never started my first public lecture.":"We never straightened the frame of my bicycle.");
    await check("whole action withdrawn");
  },false,undefined,{enabled:()=>true,async score({texts}){
    offered.push([...texts]);
    return texts.map(()=>90);
  }});
  expect(offered).toEqual(question===work?[[answer],[answer],[answer],[answer]]:[]);
  for (const row of rows) expect(row.skipped_sources,row.label).toEqual([]);
  expect(rows.map(r=>r.packed_sources)).toEqual([
    ["method"],[],["method"],[],[],["retold"],[],["method"],[],
  ]);
});

test("overflow cannot conceal another account of the method",async()=>{
  const rows=await runStory("method-window",async({add,ask})=>{
    await add("method",30,cases[1][1],{predicate:"personal_moment"});
    for (let i=0;i<23;i++) await add("other"+i,i+1,"I looked at the frame of my bicycle on day "+(i+1)+".",{predicate:"personal_moment"});
    await ask("full",repair,"");
    await add("overflow",24,"I looked at the frame of my bicycle today.",{predicate:"personal_moment"});
    await ask("over",repair,"");
  });
  for (const row of rows) expect(row.skipped_sources,row.label).toEqual([]);
  expect(rows.map(r=>r.packed_sources)).toEqual([["method"],[]]);
});

for (const [tool,name,other] of [
  ["a hammer","hammer","a brass hammer"],
  ["an adjustable wrench","adjustable wrench","a socket wrench"],
]) test("the same named tool survives a change of article or preposition — "+tool,async()=>{
  const rows=await runStory("instrument-identity",async({add,ask,forget})=>{
    const tell=(key:string,age:number,method:string,denied=false)=>
      add(key,age,"We "+(denied?"didn't straighten":"straightened")+
        " the frame of my bicycle "+method+" after I fell at the park.",{predicate:"personal_moment"});
    const check=(id:string)=>ask(id,repair,"");
    await tell("first",15,"with "+tool);
    await tell("again",14,"using the "+name);
    await check("same tool");
    await forget("again");
    await tell("denial",13,"by using the "+name,true);
    await check("later denial");
    await forget("denial");
    await tell("different",12,"using "+other,true);
    await tell("owned",11,"with my "+name,true);
    await check("different tools denied");
    await tell("competing",10,"by using "+other);
    await check("qualifier matters");
    await forget("competing");
    await tell("personal",9,"with our "+name);
    await check("ownership matters");
  });
  for (const row of rows) expect(row.skipped_sources,row.label).toEqual([]);
  expect(rows.map(row=>row.packed_sources)).toEqual([["first"],[],["first"],[],[]]);
});
