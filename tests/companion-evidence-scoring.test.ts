import {expect,test} from "bun:test";
import {runStory} from "../scripts/companion-agent-transfer.ts";
import {evidenceScore} from "../scripts/companion-longitudinal.ts";

const topic="winter ferries", reason="the port now has an icebreaker";
const query="How has your view of "+topic+" changed over time?";
const claim={subject:topic,predicate:"agent_favors",object:reason};
const statement="I favor "+topic+" because "+reason+".";

test("a dated reversal and its separately cited reaffirmation keep distinct evidence through deletion",async()=>{
  const [before,after]=await runStory("review",async({add,ask,forget})=>{
    await add("opposed",3100,"I oppose "+topic+" because the bay freezes.",
      {subject:topic,predicate:"agent_opposes",object:"the bay freezes"});
    await add("changed",3099,statement,claim,"opposed");
    await add("again",50,statement,claim);
    await ask("before",query,"The change and recent reaffirmation.",true,undefined,["opposed","changed","again"]);
    await forget("again");
    await ask("after",query,"The old change alone.",true,undefined,["opposed","changed"]);
  });
  expect(before.agent_context).toContain("reaffirmed_for");
  expect(before.source_messages).toEqual(["opposed","changed","again"]);
  expect(before.packed_sources).toEqual(["opposed","changed","again"]);
  expect(after.agent_context).toContain("older_for");
  expect(after.source_messages).toEqual(["opposed","changed"]);
  expect(evidenceScore([before,after])).toMatchObject({exact_positive:2,required:5,retrieved:5,extra:0});
});

test("one cited event cannot earn credit for a second message sharing the same memory",async()=>{
  const [row,after]=await runStory("duplicate",async({add,ask,forget})=>{
    await add("first",10,statement,claim);
    await add("second",10,statement,claim);
    await ask("before","What do you think of winter ferries?","The reason.",true,undefined,["first","second"]);
    await forget("first");
    await ask("after","What do you think of winter ferries?","The surviving reason.",true,undefined,["second"]);
  });
  expect(row.agent_context).toContain(reason);
  expect(row.source_messages).toHaveLength(1);
  expect(row.packed_sources).toEqual(row.source_messages);
  expect(after.packed_sources).toEqual(["second"]);
  expect(evidenceScore([row,after])).toMatchObject({exact_positive:1,required:3,retrieved:2,extra:0});
});

test("an ordinary fact with indistinguishable supporting messages cannot earn an exact source score",async()=>{
  const fact={kind:"assertion" as const,subject:"Field recorder",predicate:"kept_in",object:"the gray locker"};
  const [row,after]=await runStory("duplicate-fact",async({add,ask,forget})=>{
    await add("first",10,"I keep the field recorder in the gray locker.",fact);
    await add("second",10,"I keep the field recorder in the gray locker.",fact);
    await ask("before","Where is the field recorder?","The gray locker.",true,undefined,["first","second"]);
    await forget("first");
    await ask("after","Where is the field recorder?","The gray locker.",true,undefined,["second"]);
  });
  expect(row.agent_context).toContain("gray locker");
  expect(row.packed_sources_partial).toBe(true);
  expect(()=>evidenceScore([row])).toThrow(/Incomplete source/);
  expect(after.packed_sources).toEqual(["second"]);
  expect(evidenceScore([after]).exact_positive).toBe(1);
});

test("a listening cue can cite an older report outside the eight displayed influences without packing it",async()=>{
  const [before,after]=await runStory("listening",async({add,ask,forget})=>{
    await add("concern",19,"You let me down over the tickets.");
    for (let n=0;n<10;n++) await add("other-"+n,16-n,"I am happy with the exhibit from booth "+n+".");
    const share=(key:string)=>ask(key,"Can I tell you something personal?","Respect their boundary.",true,undefined,[]);
    await share("caution");
    await forget("concern");
    await share("removed");
  });
  expect(before.source_messages).toHaveLength(9);
  expect(before.source_messages).toContain("concern");
  expect(after.source_messages).not.toContain("concern");
  expect(before.agent_context).not.toContain("tickets");
  expect(evidenceScore([before,after])).toMatchObject({negative:2,abstained:2,extra:0});
});
