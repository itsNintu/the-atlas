import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {companionEpisodeAllowed} from "../src/companion-contract.ts";

const owner={valid_at:undefined,unverified_speaker:false,companion_details:true};
const examples=[
  ["I found my pearl brooch near the red archway. What colour was it?",
    "I found my pearl brooch near the red archway. It was pale blue.",
    "I found my pearl brooch near the red archway. It was heavy.",
    "I found my pearl brooch near the red archway. Its ribbon was pink.",
    "I found my pearl brooch near the red archway. It was beside a blue leaf.",
    "I found my pearl brooch near the red archway. My shoe was red."],
  ["I found my bronze locket near the archway. What shape was it?",
    "I found my bronze locket near the archway. It was shaped like a star.",
    "I found her bronze locket near the archway. It was shaped like a star.",
    "I found my bronze locket near the archway. Its ribbon was shaped like a star.",
    "I found my bronze locket near the archway. It was in good shape.",
    "I found my bronze locket near the archway. It had a tag shaped like a star.",
    "I found my gold locket near the archway. It was shaped like a star.",
    "I found my bronze locket near the gate. It was shaped like a star.",
    "I lost my bronze locket near the archway. It was shaped like a star.",
    "I found my bronze locket near the archway. My biscuit was shaped like a star."],
  ["We bought our camp seats at the harbour. What colour were they?",
    "We bought our camp seats at the harbour. They were teal.",
    "I bought our camp seats at the harbour. They were teal.",
    "We bought our camp seats at the railway. They were teal.",
    "We bought our camp seats at the harbour. The ribbons were teal."],
] as const;

for (const [query,answer,...others] of examples) test("an object property belongs to the introduced event for "+query,async()=>{
  const f=companionFixture();
  const read=async()=> (await f.recall(query,at(25),owner)).companion?.recollections?.map(r=>r.source.event_id) ?? [];
  const add=(key:string,n:number,text:string)=>{
    const {decision,e}=f.seed(key,at(n),text,{predicate:"personal_moment"});
    expect(companionEpisodeAllowed(decision,e),text).toBe(true);
  };
  try {
    for (const [i,other] of others.entries()) {
      const key="alone"+i;
      add(key,i+1,other);
      expect(await read(),other).toEqual([]);
      f.remove(key);
    }
    add("answer",10,answer);
    others.forEach((text,i)=>add("other"+i,i+11,text));
    expect(await read()).toEqual(["answer"]);
    f.remove("answer");
    expect(await read()).toEqual([]);
  } finally {f.store.close();}
});
