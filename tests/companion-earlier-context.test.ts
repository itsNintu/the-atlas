import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {priorRestriction,readRestriction} from "../plugins/atlas-memory/scripts/discretion.ts";
import {recordingRequest} from "../plugins/atlas-memory/scripts/recording.ts";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {App} from "../src/app.ts";

const question="Where do I live?";
const location="Persimmon Cove";
const exclusions=[
  "Don't use anything from earlier.",
  "Please leave everything from earlier out.",
  "Nothing from earlier, please.",
  "I feel sad and relieved. Don't use anything from earlier.",
  "Please omit everything from earlier this week.",
  "Don't mention anything from earlier in the day.",
  "Don't rely on any of what we covered earlier.",
  "Nothing from before.",
  "Where do I live, but don't use anything from earlier?",
];

test("a complete history exclusion suppresses the stored answer without changing recording",async()=>{
  const f=companionFixture(),previous=process.env.THE_ATLAS_MCP_OWNER_AGENTS;
  try {
    process.env.THE_ATLAS_MCP_OWNER_AGENTS=f.actor.workspace_id+"/wren";
    f.seed("town",at(1),"I live in "+location+".",
      {kind:"assertion",subject:"Alex",predicate:"lives_in",object:location,scope:"user:alex"});
    f.seed("bond",at(2),"You broke my trust by sharing my address.");
    f.event("pending","It was sunny today.",at(3));
    const app=new App(f.store);
    app.memory=f.memory;
    const client=atlasCompanion({endpoint:"https://example.invalid/mcp",token:f.owner.token,fetch:r=>app.fetch(r),
      unverified_speaker:false,companion:true,companion_details:true,embedding_wait_ms:0});
    await client.verifyAgent("wren",f.actor.workspace_id);
    const read=(query:string,prior?:string,role:"user"|"assistant"="user")=>client.beforeTurn({
      query,thread_id:"home",recent_context:prior?[{role,content:prior}]:[],token_budget:300,
    });
    expect((await read(question)).context).toContain(location);
    for(const line of exclusions){
      expect(readRestriction(line),line).toBe("boundary");
      expect(priorRestriction(question,[line]),line).toBeTruthy();
      expect(recordingRequest(line)).toBeFalsy();
      for(const packet of [await read(line.startsWith("Where")?line:line+" "+question),await read(question,line)]) {
        expect(packet.retrieval.history_withheld,line).toBeTrue();
        expect(packet.retrieval.capture_paused).toBeFalsy();
        expect(packet.context).toBe("");
        expect(packet.memories).toEqual([]);
        expect(packet.companion?.grounding.sources).toEqual([]);
        expect(packet.retrieval.semantic_status).toBe("not_requested");
        expect(JSON.stringify(packet)).not.toContain(location);
      }
      expect((await read(question,line,"assistant")).context).toContain(location);
    }
    const once="Ignore anything from earlier for this reply.";
    expect((await read(once+" "+question)).retrieval.history_withheld).toBeTrue();
    expect((await read(question,once)).context).toContain(location);
    expect((await read(question)).context).toContain(location);
  } finally {
    if(previous===undefined) delete process.env.THE_ATLAS_MCP_OWNER_AGENTS;
    else process.env.THE_ATLAS_MCP_OWNER_AGENTS=previous;
    f.store.close();
  }
});

test("ordinary edits, quotations and attributed requests are distinct from an opt-out",()=>{
  for(const line of [
    "Ignore everything from earlier drafts.",
    "Don't say any of the lines from earlier scenes.",
    "We wrote about the rule “don’t use anything from earlier”.",
    "I asked them not to use anything from earlier.",
    "How would I tell the tutor I don't want to use anything from earlier?",
  ]) {
    expect(readRestriction(line),line).toBeFalsy();
    expect(priorRestriction(question,[line]),line).toBeFalsy();
  }
});
