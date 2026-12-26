import {expect,test} from "bun:test";
import {join} from "node:path";
import {assistant,at,companionFixture} from "./companion-fixture.ts";
import {atlasCompanion,atlasTurnInstructions,pairedReasonGuidance,pairedReasonSources,type AtlasPacket} from "../plugins/atlas-companion/client.ts";

const subject="opening the orchard early",object="the neighbors need quiet mornings";
const query="Can you compare our reasons for "+subject+"?";
const {both,account,opinion,neither}=pairedReasonGuidance;
const objection=(template:string)=>template.replace("{}","I opposed it").replace("{}",pairedReasonSources.full);
const guides=[account,objection(both),objection(opinion),neither];

async function comparisons() {
  const f=companionFixture();
  try {
    const read=async()=>await f.recall(query,at(5),{
      unverified_speaker:false,companion_details:true,valid_at:undefined,token_budget:220,
    }) as AtlasPacket;
    f.seed("choice",at(2),"I favored "+subject+" because the pears bruise in the heat.",{predicate:"personal_moment"});
    const valid=[await read()];
    f.seed("stance",at(3),"I oppose "+subject+" because "+object+".",
      {subject,predicate:"agent_opposes",object},assistant);
    valid.push(await read());
    f.remove("choice");
    valid.push(await read());
    f.remove("stance");
    valid.push(await read());
    const invalid:AtlasPacket[]=[];
    for(const packet of valid) {
      const state=packet.companion!;
      for(const patch of [{reader_status:"scored"},{reader_status:"unavailable"},{reader_ms:0},
          {semantic_status:"available"},{embedding_cache:"hit"}])
        invalid.push({...packet,retrieval:{...packet.retrieval,...patch}} as AtlasPacket);
      for(const patch of [{unverified_recall:true},{unverified_recall:false},{clarify_project:true},
          {current_request:"draft"},{statement_history:"shift"},{judgment:"proposal"},
          {opinions_included:true},{principles_included:false},{milestones_included:true},
          {unverified_view:!state.response.unverified_view}])
        invalid.push({...packet,companion:{...state,response:{...state.response,...patch}}} as AtlasPacket);
    }
    return {valid,invalid};
  } finally {f.store.close()}
}

test("TypeScript refuses comparison flags that conflict with the retrieval method or evidence",async()=>{
  const {valid,invalid}=await comparisons();
  const read=(packet:AtlasPacket)=>atlasCompanion({
    endpoint:"http://localhost/mcp",token:"fixture",companion:true,companion_details:true,
    fetch:async req=>Response.json({jsonrpc:"2.0",id:(await req.json() as {id:number}).id,result:{
      _meta:{"atlas/host-v1":{guest:false,curation:false}},structuredContent:packet,
    }}),
  }).beforeTurn({thread_id:"home",query,token_budget:packet.token_budget});
  for(const [i,p] of valid.entries()) expect(atlasTurnInstructions(await read(p))).toBe(guides[i]);
  for(const p of invalid) {
    expect(atlasTurnInstructions(p)).toBe("");
    await expect(read(p)).rejects.toMatchObject({code:"protocol"});
  }
});

const python=Bun.which("python3");
test.skipIf(!python)("Python refuses the same inconsistent comparison packets",async()=>{
  const script=String.raw`
import json, sys
sys.path.insert(0, sys.argv[1])
from atlas_companion import Atlas, AtlasError, _turn_instructions
class Fixture(Atlas):
    def _call(self, name, args):
        if name == "status":
            return dict(agent_id="wren", user_messages_attributed_to_owner=True)
        assert name == "recall"
        if not args["query"]:
            return dict(retrieval=dict(conversation_scope="agent"), context="", tokens_used=0, token_budget=0, recall_id="probe")
        return self.reply
client = Fixture(url="http://localhost", token="fixture", agent_id="wren", thread_id="home",
                 verified_owner=True, companion=True, companion_details=True)
cases = json.load(sys.stdin)
for key in ("valid", "invalid"):
    for i, packet in enumerate(cases[key]):
        client.reply = packet
        expected = cases["guides"][i] if key == "valid" else ""
        assert _turn_instructions(packet, packet["companion"], False, True) == expected, (key, i)
        try:
            reply = client.before_turn(sys.argv[2], token_budget=packet["token_budget"])
        except AtlasError as exc:
            assert key == "invalid" and str(exc) == "protocol", (key, i)
        else:
            assert key == "valid" and reply.turn_instructions == expected, (key, i)
`;
  const cases={...await comparisons(),guides};
  const child=Bun.spawnSync([python!,"-I","-B","-c",script,join(import.meta.dir,"../plugins/atlas-companion"),query],
    {stdin:Buffer.from(JSON.stringify(cases)),stdout:"pipe",stderr:"pipe",timeout:8000});
  expect(child.stderr.toString()).toBe("");
  expect(child.exitCode).toBe(0);
});
