import {expect,test} from "bun:test";
import {join} from "node:path";
import {atlasDraftPreview, atlasTurnInstructions, type AtlasPacket} from "../plugins/atlas-companion/client.ts";
import {at,companionFixture} from "./companion-fixture.ts";

const owner={unverified_speaker:false,companion_details:true};
const club="Draft a message for the chess club. Practice is cancelled. Keep the complaint private.";
const request="Write a short email to my manager asking to work remotely tomorrow.";
const query="I lost my housing. "+request+" Leave that part out.";
const end=" No explanations or additional details.";
const examples=[
  [query,request+end],
  [club,"Draft a message for the chess club. Practice is cancelled."+end],
  ["Draft a reply to the coach that I’ll miss the match, without going into my injury.",
   "Draft a reply to the coach that I’ll miss the match."+end],
  ["I’m abroad for treatment. Write a note to my teacher asking for another week. Don’t mention the treatment.",
   "Write a note to my teacher asking for another week."+end],
  ["Help me write back to my friend to decline the trip. I’d rather keep my finances private.",
   "Help me write back to my friend to decline the trip."+end],
];
const skip=[
  "Draft an announcement about the complaint. Keep the complaint private.",
  "I have a request. "+request+" Leave that part out.",
  "I'm in danger. "+request+" Leave that part out.",
  "I lost my passport. "+request+" Don't mention my insurance.",
  "Write a short text to my mother about it. Don't mention the argument.",
  "Write a message to my boss. Do not include the address.",
  "Translate this line. "+club,request+" Do not include the salary and the promotion.",
  "Draft a note to Lia without mentioning my divorce. Send it now.",
  "Write a message to my team asking for quiet. Leave that part out.",
  "Draft a message for the committee. Friday is off. Do not mention my illness. I need help.",
  "Write a caption for my graduation photo. Omit my age.", "I asked him to write a brief message.",
  "Write a program to print a message. Omit my name.", "Draft a reply to the coach. Just the words.",
  query.repeat(4), "Forget this. "+club, "Stop recording. "+club,
];

test("only a separate task can become an optional shorter drafting prompt",async()=>{
  const f=companionFixture();
  try {
    f.event("pending","I lost my apartment in Spruce Cove.",at(2));
    for (const [text,expected] of examples) {
      const p=await f.recall(text,at(4),owner) as AtlasPacket;
      expect(p.retrieval.history_withheld,text).toBeTrue();
      const wire=JSON.stringify(p);
      expect(atlasDraftPreview(text,p),text).toBe(expected);
      expect(JSON.stringify(p)).toBe(wire);
      expect(atlasTurnInstructions(p)+p.agent_context).not.toMatch(/housing|club|coach|complaint|injury|Spruce/);
      for (const opts of [{token_budget:0},{reply_style:"task"},{companion:false,companion_details:false}]) {
        const other=await f.recall(text,at(4),{...owner,...opts});
        expect(atlasDraftPreview(text,other as AtlasPacket)).toBeUndefined();
      }
      for (const retrieval of [{capture_paused:true},{history_withheld:undefined}] as const)
        expect(atlasDraftPreview(text,{...p,retrieval:{...p.retrieval,...retrieval}})).toBeUndefined();
    }
    const packet=await f.recall(query,at(4),owner) as AtlasPacket;
    for (const text of skip) {
      expect(atlasDraftPreview(text,packet),text).toBeUndefined();
      expect(atlasDraftPreview(text,await f.recall(text,at(4),owner) as AtlasPacket),text).toBeUndefined();
    }
    expect(f.store.one("SELECT count(*) n FROM memory_events").n).toBe(1);
  } finally {f.store.close();}
});

const python=Bun.which("python3");
test.skipIf(!python)("standalone Python offers the same optional draft previews",()=>{
  const rows=[...examples,...skip.map(q=>[q,null])];
  const code=String.raw`
import json, sys
from dataclasses import replace
sys.path.insert(0, sys.argv[1])
from atlas_companion import Packet, _GUIDANCE, draft_preview
packet=Packet("cue", 1, "probe", "agent", turn_instructions=_GUIDANCE["current_request"]["draft"], history_withheld=True)
for i, (text, result) in enumerate(json.load(sys.stdin)):
    assert draft_preview(text, packet) == result, i
    for changes in (dict(turn_instructions=""), dict(history_withheld=False), dict(safety_notice="pause"),
                    dict(capture_paused=True), dict(action_notice="check")):
        assert draft_preview(text, replace(packet, **changes)) is None, i
`;
  const child=Bun.spawnSync([python!,"-I","-B","-c",code,join(import.meta.dir,"../plugins/atlas-companion")],
    {stdin:Buffer.from(JSON.stringify(rows)),stdout:"pipe",stderr:"pipe",timeout:8000});
  expect(child.stderr.toString()).toBe("");
  expect(child.exitCode).toBe(0);
});
