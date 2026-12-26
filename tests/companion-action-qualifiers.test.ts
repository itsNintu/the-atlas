import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {passageRelevant} from "../src/companion-passages.ts";

// The last two reports respectively lack the requested detail and
// describe a different occasion, object or participant.
const cases=[
  ["After I left the harbor, which train did I catch?",
    "I caught the Forest Hill train after leaving the harbor.",
    "After I left the harbor I caught a train and read a book.",
    "I caught the Bayside train before leaving the harbor."],
  ["Which building could I see from the terrace during my visit?",
    "During my visit I could see Linden Hall from the terrace.",
    "During my visit I could see a building from the terrace.",
    "During my visit I could see Grand Station from the driveway. I walked up to the terrace."],
  ["What kind of insect landed on my notebook while I was drawing flowers?",
    "I was drawing flowers when a dragonfly landed on my notebook.",
    "An insect landed on my notebook while I was drawing flowers.",
    "I was drawing flowers in my notebook when a bee landed on my hand."],
  ["Which tool did I use when I cut the copper pipe in the attic?",
    "I cut the copper pipe in the attic with a hacksaw.",
    "I cut the copper pipe in the attic and cleaned the tool.",
    "I cut the iron pipe in the attic with a grinder. I saved the copper pipe for later."],
  ["Where was I reading when the alarm sounded?",
    "I was reading at the corner cafe when the alarm sounded.",
    "I was reading when the alarm sounded.",
    "My sister was reading at the library when the alarm sounded. I was reading somewhere else."],
  ["Where on my helmet did I put the silver sticker after practice?",
    "After practice I put the silver sticker on the rear panel of my helmet.",
    "After practice I put the silver sticker on my helmet.",
    "After practice I put the red sticker on the front of my helmet. I kept the silver one."],
  ["What color did I end up dyeing the canvas when we finished the set?",
    "When we finished the set I ended up dyeing the canvas indigo.",
    "I dyed the canvas when we finished the set.",
    "When we finished the set I dyed the curtain maroon. I had lost the canvas."],
  ["Do you remember what I called the puppet I made in craft class?",
    "I called the puppet I made in craft class Skipper.",
    "I made a puppet in craft class and put its name on a label.",
    "I watched my cousin make a puppet in craft class. She called it Finch."],
  ["How high was the water when I unlocked the gate?",
    "I unlocked the gate and the water was waist high.",
    "There was water everywhere when I unlocked the gate.",
    "I unlocked the garage and the water was ankle high. I never reached the gate."],
  ["What went into the pillows we made for the festival?",
    "We made the pillows for the festival and filled them with straw.",
    "We made the pillows for the festival in the dressing room.",
    "I saw the pillows my father made for the festival. He filled them with cotton."],
  ["Which direction did I walk at the statue in the park?",
    "In the park I walked east at the statue.",
    "I walked at the statue in the park. I left my bag there.",
    "I walked west at the gate in the park, just before the statue."],
  ["Where did I leave my bicycle when I went to have my coat adjusted?",
    "I left my bicycle by the bakery when I went to have my coat adjusted.",
    "I left my bicycle when I went to have my coat adjusted.",
    "I left my bicycle at the school when I went to have my coat cleaned. I got it adjusted later."],
  ["How did we get to the library while the bridge was closed?",
    "While the bridge was closed we got to the library by canoe.",
    "We got to the library while the bridge was closed.",
    "While the bridge was closed we got to the station by car. I visited the library another day."],
  ["How did I stop the gate rattling during the wind?",
    "The gate kept rattling during the wind. I tied a rope around it and that stopped it.",
    "I managed to stop the gate rattling during the wind.",
    "I stopped the window rattling during the wind by wedging it shut. The gate kept rattling."],
  ["What did I take out of the dryer vent when it started shaking?",
    "The dryer started shaking. I took a blue sock out of the vent.",
    "The dryer started shaking. I took something out of the vent.",
    "The dryer started shaking. I took a cloth out of the basket near the vent."],
];

for (const [i,[q,answer,bare,other]] of cases.entries()) {
  test("the requested detail survives competition and leaves with its source — "+q,async()=>{
    for (const reader of [false,true]) {
      const offered:string[]=[];
      const reads=await runStory("action-qualifier-"+i,async({add,ask,forget})=>{
        const put=(key:string,day:number,text:string)=>add(key,day,text,{predicate:"personal_moment"});
        await put("bare",5,bare);
        await put("other",3,other);
        await ask("absent",q,"No evidence.");
        await put("answer",8,answer);
        await ask("mixed",q,"The action with its detail.");
        await forget("answer");
        await ask("removed",q,"No evidence.");
      },false,undefined,reader?{enabled:()=>true,async score({texts}){
        offered.push(...texts);
        return texts.map(t=>t===answer?80:95);
      }}:undefined);
      for (const read of reads) {
        expect(read.skipped_sources).toEqual([]);
        expect(read.packed_sources,read.label).toEqual(read.label==="mixed"?["answer"]:[]);
        expect(read.agent_context).not.toContain(bare);
        expect(read.agent_context).not.toContain(other);
        if (read.label==="removed") expect(read.source_messages).not.toContain("answer");
      }
      expect(offered).not.toContain(bare);
      expect(offered).not.toContain(other);
    }
  });
}

test("an apparent answer inside a denial, quotation or later correction is insufficient",()=>{
  for (const [q,a] of cases) {
    expect(passageRelevant(q,a),q).toBeTrue();
    expect(passageRelevant(q,'He said "'+a+'"'),q).toBeFalse();
    expect(passageRelevant(q,a+" I was wrong."),q).toBeFalse();
  }
  const trip=cases[12][0];
  for (const phrase of ["by noon","on time","in a hurry","by myself"]) {
    expect(passageRelevant(trip,"While the bridge was closed we got to the library "+phrase+".")).toBeFalse();
  }
});

test("two equally specific alternatives remain ambiguous regardless of their order",async()=>{
  const [q,first]=cases[0];
  const other=first.replace("Forest Hill","Brook Valley");
  for (const [i,[a,b]] of [[first,other],[other,first]].entries()) {
    const rows=await runStory("ambiguous-qualification-"+i,async({add,ask})=>{
      await add("earlier",1,a,{predicate:"personal_moment"});
      await add("later",3,b,{predicate:"personal_moment"});
      await ask("unknown",q,"Ambiguous.");
    },false);
    expect(rows[0].skipped_sources).toEqual([]);
    expect(rows[0].packed_sources).toEqual([]);
  }
});

// A well-formed noun phrase can name something of the wrong type.
// Likewise an adverb can follow the item without supplying its color.
const invalidDetails:[number,string[]][]=[
  [1,["Oliver","a bus","a street lamp","an oak tree","a friend","the sky","Harbor Road"]
    .map(x=>"During my visit I could see "+x+" from the terrace.")],
  [2,["a leaf","a bird","a small stone","a balloon","a feather","a rubber insect","a spider"]
    .map(x=>"I was drawing flowers when "+x+" landed on my notebook.")],
  [3,["my brother","care","the instructor","a steady hand","a grin","no trouble","my neighbor"]
    .map(x=>"I cut the copper pipe in the attic with "+x+".")],
  [6,["twice","together","quickly","later","more","upstairs","again","indoors","in a hurry"]
    .map(x=>"When we finished the set I ended up dyeing the canvas "+x+".")],
  [8,["very","too","rather","nearly","pretty","quite"]
    .map(x=>"I unlocked the gate and the water was "+x+" high.")],
  [10,["I nearly walked east at the statue in the park.",
    "I dreamed I walked east at the statue in the park.",
    "I walked east at the statue in the zoo. I saw the park.",
    "I walked east at the statue in the park entrance.",
    "I walked east when my friend stopped at the statue in the park.",
    "I walked east from the library before stopping at the statue in the park.",
    "I walked east at the bench in the park. I saw the statue in the park.",
    "I heard I walked east at the statue in the park.",
    "I walked east at the statue in the park. I was mistaken.",
    "I walked east at the statue in the park or west at the fountain."]],
  [12,["by Friday","in the rain","on a dare","in the winter","on a whim","by mistake","on time","with my uncle"]
    .map(x=>"While the bridge was closed we got to the library "+x+".")],
];

for (const [i,invalid] of invalidDetails) {
  const [q,answer]=cases[i];
  test("requires the requested kind of detail on the reported action — "+q,async()=>{
    for (const wrong of invalid) expect(passageRelevant(q,wrong),wrong).toBeFalse();
    const rows=await runStory("wrong-values-"+i,async({add,ask,forget})=>{
      const addEvent=(key:string,day:number,s:string)=>add(key,day,s,{predicate:"personal_moment"});
      for (const [j,wrong] of invalid.slice(0,3).entries()) await addEvent("other"+j,j+1,wrong);
      await ask("wrong",q,"No evidence.");
      await addEvent("answer",5,answer);
      await ask("mixed",q,"The detail is stated.");
      await forget("answer");
      await ask("removed",q,"No evidence.");
    },false);
    for (const row of rows) expect(row.packed_sources,row.label).toEqual(row.label==="mixed"?["answer"]:[]);
  });
}

test("alternative descriptions can still identify the requested kind of detail",()=>{
  for (const [i,value,alternatives] of [
    [1,"Linden Hall",["the Old Courthouse","a cathedral","the town library"]],
    [2,"a dragonfly",["a bumblebee","a green beetle","a moth"]],
    [3,"a hacksaw",["a pipe cutter","my electric saw","a rotary tool"]],
    [6,"indigo",["light green","violet","red"]],
    [8,"waist",["shoulder","chest","three feet"]],
    [12,"by canoe",["by train","on foot","on the school bus","in a taxi"]],
  ] as const) {
    const [q,answer]=cases[i];
    for(const detail of alternatives) {
      const text=answer.replace(value,detail);
      expect(passageRelevant(q,text),text).toBeTrue();
    }
  }
  for(const text of ["In the park I walked east at the statue.","At the statue in the park I walked east."])
    expect(passageRelevant(cases[10][0],text),text).toBeTrue();
});
