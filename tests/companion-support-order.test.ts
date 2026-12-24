import {expect,test} from "bun:test";
import {atlasTurnInstructions,type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const guide=(p:unknown)=>atlasTurnInstructions(p as AtlasPacket);
const exchange=(offer:string)=>[{role:"user",content:"I feel overwhelmed."},{role:"assistant",content:offer}];
const a="Would you like me to listen or suggest a next step?";
const b="Would suggestions help, or would you rather I just listen?";

test("an ordinal answer follows the actual order of two complete support options",async()=>{
  const f=companionFixture();
  try {
    f.seed("old",at(1),"When I feel overwhelmed, please ask before giving advice.",{predicate:"support_preference"});
    const ask=(query:string,offer:string,extra={})=>f.recall(query,at(4),{
      unverified_speaker:false,companion_details:true,recent_context:exchange(offer),...extra,
    });
    for(const [offer,second] of [[a,"suggestions"],[b,"company"],
        ["Would you like a suggestion or would you rather I just listened?","company"],
        ["I can give you advice or just listen. Which would help?","company"],
        ["Do you want me to hear you out or offer a suggestion?","suggestions"]]) {
      for(const [q,index] of [["The second, please.",2],["Number one, please.",1],["Second one, please.",2],["The former.",1]] as const) {
        const p=await ask(q,offer), suggestions=(index===2)===(second==="suggestions");
        expect(p.companion?.response).toMatchObject({posture:suggestions?"advise":"listen",
          support_choice:suggestions?"suggestions":"company"});
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.retrieval).toMatchObject({context_messages_used:2,history_withheld:true,semantic_status:"not_requested"});
        expect(p.memories).toEqual([]);
        expect(guide(p)).toContain(suggestions?"one small, optional step":"No advice");
      }
    }
    for(const q of ["Not the second.","The second recording.","The second, please. Actually, neither.",
        "She said the second.","The latter, for my sister.","Option two. I'm in danger."])
      expect((await ask(q,a)).companion?.response.support_choice,q).toBeUndefined();
    for(const offer of ["Should I listen to the clip or give you advice?","Would you like company, advice or a book?",
        "I can't give you advice or just listen. Which would help?",'She asked “'+a+'”'])
      expect((await ask("The second, please.",offer)).companion?.response.support_choice,offer).toBeUndefined();
    for(const extra of [{session_start:true},{withhold_history:true},{reply_style:"task"},{token_budget:0}])
      expect((await ask("The second, please.",a,extra)).companion?.response.support_choice).toBeUndefined();
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});
