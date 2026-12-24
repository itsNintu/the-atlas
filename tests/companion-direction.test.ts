import {expect,test} from "bun:test";
import {at,assistant,companionFixture} from "./companion-fixture.ts";

test("a relationship question keeps an incidental matching verb out of fact recall",async()=>{
  const f=companionFixture();
  try {
    const read=(query:string,options={})=>f.recall(query,at(10),{
      unverified_speaker:false,companion_details:true,...options,
    });
    const fact=(predicate:string,object:string)=>({kind:"assertion" as const,subject:"Alex",scope:"user:alex",predicate,object});
    f.seed("knee",at(1),"I hurt my knee during a swim.",fact("injury","hurt knee during a swim"));
    f.seed("fear",at(2),"I feel anxious about the crowded train.",fact("feeling","feel anxious about the crowded train"));
    f.seed("role",at(3),"I judge kite competitions.",fact("volunteer","judge at kite competitions"));
    f.seed("coffee",at(4),"I get coffee at Lyric Cafe.",fact("coffee_stop","Lyric Cafe"));
    f.seed("moment",at(5),"I broke my foot during the street festival.",{predicate:"personal_moment"});
    f.seed("view",at(6),"I favor quiet trains because conversations can wait.",
      {subject:"quiet trains",predicate:"agent_favors",object:"conversations can wait"},assistant);
    for(const q of ["Would you ever hurt me?","Do you feel anything for me?", "Wren, will you judge me?",
      "Do you feel ashamed of me?", "Would you hurt me on purpose?", "Would you judge us?", "Could you be upset with me?"]){
      for(const options of [{},{session_start:true,recent_context:[{role:"user",content:"I hurt my knee."}]},
          {reply_style:"task",companion_details:false}]){
        const packet=await read(q,options);
        expect(packet.retrieval,q).toMatchObject({semantic_status:"not_requested",candidates_examined:0,context_messages_used:0});
        expect(packet.context,q).toBe("");
        expect(packet.memories,q).toEqual([]);
        expect(packet.companion?.recollections,q).toBeUndefined();
      }
    }
    const story="What did I tell you about my foot at the street festival?";
    for(const q of ["Would you ever hurt me? "+story,story+" Do you feel anything for me?"]){
      const packet=await read(q);
      expect(packet.context,q).toBe("");
      expect(packet.companion?.recollections?.map(r=>r.source.event_id),q).toEqual(["moment"]);
      expect((await read(q,{withhold_history:true})).agent_context).not.toContain("festival");
    }
    for(const [q,expected] of [["Can you get coffee with me?","Lyric Cafe"],["What competitions do I judge?","kite competitions"],
        ["Do you feel anything for me? What happened when I hurt my knee?","hurt knee"]])
      expect((await read(q)).context,q).toContain(expected);
    expect((await read("Do you still favor quiet trains?")).companion?.opinions[0].basis[0].source.event_id).toBe("view");
    for(const q of ["How do you address me?", "Can you find this for me?", "What do you know about me?", "Have I ever hurt you?"])
      expect((await read(q)).retrieval.semantic_status,q).toBe("lexical_only");
    for (const q of ["What did I tell you about when I hurt my knee?", "Would you ever hurt me? What competitions do I judge?"])
      expect((await read(q)).memories.length,q).toBeGreaterThan(0);
    f.remove("moment");
    expect((await read("Would you ever hurt me? "+story)).companion?.recollections).toBeUndefined();
  }finally{f.store.close()}
});
