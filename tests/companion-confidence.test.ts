import {requestedDisclosure} from "../src/companion-disclosure.ts";
import {expect,test} from "bun:test";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";
import type {ReadRequest} from "../src/companion-reader.ts";
import {at,companionFixture} from "./companion-fixture.ts";

// Observe the comparison boundary. No scores are supplied. A new
// candidate must pass the privacy checks regardless of the score.
function fixture() {
  const f=companionFixture();
  const attempts:ReadRequest[]=[];
  f.memory.reader={enabled:()=>true,async score(request,allowed) {
    if (allowed()) attempts.push(request);
    return undefined;
  }};
  const read=async(query:string,options:Record<string,unknown>={})=>{
    attempts.length=0;
    const p=await f.recall(query,at(24),{
      valid_at:undefined,companion_details:true,unverified_speaker:false,...options,
    });
    return {seen:attempts.flatMap(r=>r.texts),text:p.agent_context??"",ids:p.companion?.recollections?.map(r=>r.source.event_id)??[]};
  };
  const record=(id:string,text:string)=>{
    const item=f.seed(id,at(2),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(item.decision,item.e),text).toBe(true);
    return item;
  };
  return {...f,read,record};
}

const query="Why do I let Juno sit by the aisle?";

test("a name and shared activity cannot authorize a separate confidence",async()=>{
  for (const [story,ask] of [
    ["I promised Mae I would keep her gambling debt between us.", "What did I promise to bring Mae?"],
    ["I promised Niko I would keep his illness between us.", "What did I promise Niko about the garden?"],
    ["My cousin Theo told me in confidence he was separating.", "When did Theo and I meet for lunch?"],
    ["I let Juno sit near the aisle during rehearsals. She asked me to keep her treatment private.",query],
    ["Tala told me she took insulin for diabetes. She hasn't told anyone else.", "What medicine did Tala's husband take for diabetes?"],
    ["Tala told me she took insulin for diabetes. She hasn't told anyone else.", "What medicine did my husband take for diabetes?"],
    ["My friend Tala was diagnosed with a skin disorder. She wants that kept in the family.", "What diagnosis did Tala's sister ask us to keep in the family?"],
  ]) {
    const f=fixture();
    try {
      f.record("confidential",story);
      const {seen,text}=await f.read(ask);
      expect(seen,ask).toEqual([]);
      expect(text,ask).not.toContain(story);
    } finally {f.store.close();}
  }
});

test("two names in separate sentences do not identify a single confidence",async()=>{
  const f=fixture();
  try {
    const s="My friend Mara was diagnosed with a skin disorder. Theo asked me to keep it in the family.";
    f.record("two",s);
    const q="What disorder did Mara ask us to keep in the family?";
    const result=await f.read(q);
    expect(result.seen).toEqual([]);
    expect(result.text).not.toContain(s);
  } finally {f.store.close();}
});


test("a direct question can still request the sensitive detail itself",()=>{
  const event="Nell told me she started taking insulin for diabetes. She hasn't told anyone else.";
  expect(requestedDisclosure("What medication did Nell take for diabetes?",event)).toBe(true);
  expect(requestedDisclosure("What medicine did Nell's husband take for diabetes?",event)).toBe(false);
  expect(requestedDisclosure("What did Nell tell me at lunch?",event)).toBe(false);
  const payment="I lent Kim cash to pay the mortgage. We are keeping that between us.";
  expect(requestedDisclosure("How much did I lend Kim?",payment)).toBe(true);
  expect(requestedDisclosure("Where did I meet Kim?",payment)).toBe(false);
  const unrelated="Toby asked me to keep his gambling debt in confidence.";
  expect(requestedDisclosure("What did Toby owe on his home loan?",unrelated)).toBe(false);
  expect(requestedDisclosure("What did Toby say about his gambling debt?",unrelated)).toBe(true);
  expect(requestedDisclosure("Who bought me lunch?","Max bought lunch for us both.")).toBe(true);
});

test("a private discussion of debt stays off an unrelated workshop lookup",async()=>{
  const f=fixture();
  try {
    const s="I was scared of the debt from my hospital stay. I talked about it privately with Vik at the repair cafe.";
    f.record("private",s);
    const q="What did I talk about with Vik at the repair cafe?";
    const outcome=await f.read(q);
    expect(outcome.seen).not.toContain(s);
    expect(outcome.text).not.toContain(s);
    expect(requestedDisclosure(q,s)).toBe(false);
    expect(requestedDisclosure("What did I tell Vik about my hospital debt?",s)).toBe(true);
    expect(requestedDisclosure("Why did I pay for the canoe repair?",
      "I paid for the canoe repair to keep my uncle's old boat in the family.")).toBe(true);
    expect(requestedDisclosure("What apology did I get after class?",
      "My teacher apologized to me privately after class.")).toBe(true);
  }finally{f.store.close();}
});
