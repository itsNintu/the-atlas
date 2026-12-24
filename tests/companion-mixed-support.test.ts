import {expect,test} from "bun:test";
import {atlasCompanion,atlasTurnInstructions} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const disclosure="I landed the role, but my friend didn’t. I’m excited and I feel awful.";
const quiet="Would you like a suggestion or would you rather I just listened?";
const idea="Would you rather I just listened or would you like a suggestion?";
const recent=(previous:string,offer:string)=>[{role:"user" as const,content:previous},{role:"assistant" as const,content:offer}];

test("a reply after expressing two feelings chooses support without retaining the exchange",async()=>{
  const f=companionFixture(),app=new App(f.store);
  app.memory=f.memory;
  try {
    f.seed("usual",at(1),"As a rule, please ask me before giving advice.",{predicate:"support_preference"});
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,
      unverified_speaker:true,companion:true,embedding_wait_ms:0,fetch:r=>app.fetch(r)});
    for(const previous of [disclosure,"I feel grateful and overwhelmed."]) {
      for(const offer of [quiet,idea]) {
        const listen=offer===quiet;
        const p=await client.beforeTurn({thread_id:"visitor",query:"The second, please.",recent_context:recent(previous,offer)});
        expect(p.companion?.response).toMatchObject({posture:listen?"listen":"advise",support_choice:listen?"company":"suggestions"});
        expect(p.retrieval).toMatchObject({history_withheld:true,conversation_scope:"thread"});
        expect(p.companion?.response.preference).toBeUndefined();
        expect(p.companion?.grounding.sources).toEqual([]);
        expect(p.memories).toEqual([]);
        expect(p.agent_context).not.toMatch(/landed|friend|overwhelmed|Standing preference/);
        expect(atlasTurnInstructions(p)).toContain(listen?"No advice":"one small, optional step");
      }
    }
    for(const previous of ["I won a prize. My friend is happy and sad.","I’m grateful and sad. That was my line.",
        "I’m proud and sad. Don't suggest anything.","I’m glad and scared. I'm in danger.",
        "I need you to edit this. I feel grateful and overwhelmed.",'“I’m grateful and sad.”',"I’m proud and sad. My screen is shared."]) {
      const p=await client.beforeTurn({thread_id:"visitor",query:"The second, please.",recent_context:recent(previous,idea)});
      expect(p.companion?.response.support_choice,previous).toBeUndefined();
    }
    expect(f.store.one("SELECT count(*) AS n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});
