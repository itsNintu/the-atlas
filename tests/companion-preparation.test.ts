import { expect,test } from "bun:test";
import { at,companionFixture } from "./companion-fixture.ts";

test("an elliptical follow-up asks how the owner takes that exact item",async()=>{
  const f=companionFixture();
  try {
    const claim=(item:string,object:string,subject="Alex")=>({
      kind:"assertion" as const,subject,predicate:"takes_"+item,object,
    });
    const ask="How do I like mine?";
    const context="I'm making my first bowl of soup of the day.";
    const read=async (content=context,query=ask,options={})=>{
      const p=await f.recall(query,at(9),{unverified_speaker:false,companion_details:true,
        recent_context:[{role:"user",content}],...options});
      return p.memories.map(m=>m.supports[0].event_id);
    };
    f.seed("other",at(1),"Mira takes soup with celery.",claim("soup","soup with celery","Mira"));
    f.seed("similar",at(2),"I take miso soup with herbs.",claim("miso_soup","miso soup with herbs"));
    expect(await read()).toEqual([]);
    f.seed("owner",at(4),"I take soup with ginger.",claim("soup","soup with ginger"));
    expect(await read()).toEqual(["owner"]);
    expect(await read("I'm making a bowl of miso soup.","How do I normally take mine?")).toEqual(["similar"]);
    for (const text of ["I'm serving a bowl of split pea soup.","I have a soup spoon.",
      "I've got bread and a bowl of soup.","Mira says “I'm having a bowl of soup.”","I saw your soup."])
      expect(await read(text),text).toEqual([]);
    for (const options of [{token_budget:0},{valid_at:at(3)},{thread_id:"different",conversation_scope:"thread"},
      {companion_details:false},{unverified_speaker:true,conversation_scope:"thread",thread_id:"visitor"}])
      expect(await read(context,ask,options)).toEqual([]);
    f.seed("second",at(6),"I like soup with basil.",claim("soup","soup with basil"));
    expect(await read()).toEqual([]);
    f.remove("second");
    f.remove("owner");
    for (const day of [4,9,30]) expect(await read(context,ask,{valid_at:at(day)})).toEqual([]);
    expect(await read("I'm having a bowl of miso soup.")).toEqual(["similar"]);
  } finally {f.store.close();}
});
