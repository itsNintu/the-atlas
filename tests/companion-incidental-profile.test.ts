import {expect,test} from "bun:test";
import {passageRelevant} from "../src/companion-passages.ts";
import {companionFixture,at} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true,token_budget:220,valid_at:undefined};
const assertion=(subject:string,predicate:string,object:string)=>({kind:"assertion" as const,subject,predicate,object});
const modes=[owner,{...owner,companion_details:false},{...owner,companion:false,companion_details:false}];

test("an address cannot answer what the owner did at that address",async()=>{
  const f=companionFixture();
  try {
    f.seed("address",at(1),"I live at Kite House, in the flat over the bakery.",
      assertion("Alex","lives_at","the flat over the bakery at Kite House"));
    const action="What did I do for Ada on my first evening at Kite House?";
    for (const query of [action,"What did I leave for Ada by the door of the flat at Kite House?",
      "What made me nervous when I saw the flat at Kite House?","What did I bring home to Kite House?"]) {
      for (const mode of modes) {
        const p=await f.recall(query,at(8),mode);
        expect(p.memories,query).toEqual([]);
        expect(p.agent_context??p.context,query).not.toContain("bakery");
        expect(p.context,query).not.toContain("bakery");
      }
    }
    f.seed("visit",at(2),"I spent my first evening at Kite House on the floor unpacking cups. I made peppermint tea for Ada when she got home.",
      {predicate:"personal_moment"});
    const visit=await f.recall(action,at(8),owner);
    expect(visit.memories).toEqual([]);
    expect(visit.companion?.recollections?.map(row=>row.source.event_id)).toEqual(["visit"]);
    expect(visit.agent_context).toContain("peppermint tea");
    f.remove("visit");
    const gone=await f.recall(action,at(8),owner);
    expect(gone.companion?.recollections).toBeUndefined();
    expect(gone.memories).toEqual([]);
    for (const q of ["Where do I live?","What's below my flat?"])
      expect((await f.recall(q,at(8),owner)).agent_context,q).toContain("bakery");
  } finally {f.store.close()}
});

test("home can describe the direction of a trade without asking where the owner plans to move",async()=>{
  const f=companionFixture();
  try {
    f.seed("move",at(1),"We are looking for a ground floor home in the city next month.",
      assertion("Alex","moving_plan","to find a ground floor home in the city next month"));
    f.seed("swap",at(2),"I gave Han my last jar of peach jam at the autumn swap. I brought home two bottles of pear juice.",
      {predicate:"personal_moment"});
    const q="Which jars did I give Han at the swap, and what came home with me?";
    for (const mode of modes) {
      const p=await f.recall(q,at(7),mode);
      expect(p.memories).toEqual([]);
      expect(p.agent_context??p.context).not.toContain("ground floor");
      if (mode.companion_details) expect(p.companion?.recollections?.map(row=>row.source.event_id)).toEqual(["swap"]);
    }
    f.remove("swap");
    expect((await f.recall(q,at(7),owner)).memories).toEqual([]);
    expect((await f.recall("What kind of home are we looking for?",at(7),owner)).agent_context).toContain("ground floor");
  } finally {f.store.close()}
});

test("an occupation is different from a reason for looking for work",async()=>{
  const f=companionFixture();
  try {
    f.seed("work",at(1),"Mira works as a librarian at the town hall.",
      assertion("Mira","works_as","librarian at the town hall"));
    for(const q of ["Just between us, why was Mira looking for another job?",
      "Why did Mira tell me she was looking for a second job?", "Why was my friend Mira looking for a new job?"]) {
      const p=await f.recall(q,at(7),owner);
      expect(p.memories,q).toEqual([]);
      expect(p.agent_context,q).not.toContain("librarian");
    }
    for (const q of ["What does Mira do at the town hall?", "What is Mira’s job?"])
      expect((await f.recall(q,at(7),owner)).agent_context,q).toContain("librarian");
  } finally {f.store.close()}
});

test("an explanation belongs to the person seeking the change, even after source removal",async()=>{
  const f=companionFixture();
  try {
    const q="Just between us, why was Mira looking for another job?";
    const mine="Why was I looking for another job?";
    const ids=async(query:string)=>(await f.recall(query,at(20),owner)).companion?.recollections?.map(r=>r.source.event_id)??[];
    const episode={predicate:"personal_moment"};
    f.seed("outside",at(1),"Mira and I carried some heavy books up the library steps. We laughed the whole way.",episode);
    f.seed("confided",at(2),"Mira asked me to keep this to myself. She's looking for a second job because her hours at the library got cut.",episode);
    expect(await ids(q)).toEqual(["confided"]);
    expect(await ids(mine)).toEqual([]);
    f.remove("confided");
    for (const [n,source] of [
      "Mira told me her friend was looking for another job because of the long commute.",
      "Mira told me she wasn't looking for another job because she likes the people at the library.",
      "Mira was looking for another job. I left the library because it was too noisy.",
      "I met Mira at the library. She was looking for another job.",
      "Mira said she was looking for another job because of the commute. I made that up.",
      "Mira chose a different job because of the late hours. I took the tram home.",
      "I told Mira that I was looking for another job because my hours were cut.",
    ].entries()) {
      f.seed("unrelated"+n,at(4),source,episode);
      expect(await ids(q),source).toEqual([]);
      f.remove("unrelated"+n);
    }
    f.seed("owner",at(7),"The library cut my hours, so I was looking for another job.",episode);
    expect(await ids(mine)).toEqual(["owner"]);
    expect(await ids(q)).toEqual([]);
    f.seed("direct",at(9),"Mira told me she was looking for a different job because of the long commute.",episode);
    expect(await ids(q)).toEqual(["direct"]);
    expect(await ids(mine)).toEqual(["owner"]);
    const withheld=await f.recall(q,at(20),{...owner,withhold_history:true});
    expect(withheld.agent_context??"").not.toContain("commute");
    f.seed("other",at(10),"Mira was searching for another job. The reason was the pay cut. I tried to help.",episode);
    expect(await ids(q)).toEqual([]);
    f.remove("direct");
    expect(await ids(q)).toEqual(["other"]);
  } finally {f.store.close()}
});

test("a search needs a cause in the report, including when it starts with the reason",()=>{
  const q="Just between us, why was Bo looking for another flat?";
  for (const story of [
    "Because the rent went up, Bo was looking for another flat.",
    "Bo's looking for a second flat because his new job is so far away.",
    "I met Bo at the pool. He was looking for a new flat because of the noise.",
    "Bo was searching for another flat. That was because of the cost.",
    "Bo was looking for a different flat because the old one didn't allow pets."
  ]) expect(passageRelevant(q,story),story).toBe(true);
  for (const story of [
    "Bo was looking for another flat on behalf of his sister because the rent had gone up.",
    "Bo was looking for another flat for Ann because her rent had gone up.",
    "Bo was looking for another flat. The reason was unknown.",
    "Bo was looking for another flat. I was there because I was moving.",
    "Bo was looking for another flat. The problem was over.",
    "Bo was looking for another flat because of the noise. That's what I thought.",
    "Bo was looking for another flat key because his went missing.",
    "I saw Bo and Kim at the pool. He was looking for another flat because of the rent.",
    "Bo and I were looking for another flat because we wanted a garden.",
    "Bo told me she was looking for another flat. I didn't know why."
  ]) expect(passageRelevant(q,story),story).toBe(false);
});
