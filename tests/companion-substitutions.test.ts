import {expect,test} from "bun:test";
import {at,companionFixture} from "./companion-fixture.ts";
import {evidenceScore} from "../scripts/companion-longitudinal.ts";
import type {TransferScene} from "../scripts/companion-agent-transfer.ts";
import {personalInquiry} from "../src/companion-inquiry.ts";
import {linkedAccounts} from "../src/companion-links.ts";

const cases=[
  {
    query:"What did Li leave in my sewing basket?",
    other:"Linda put my name on the sewing basket and left a box of pins in it. I kept the label.",
    target:"I found a thimble in my sewing basket. Li left it there when she finished the quilt.",
  },{
    query:"How did I end up sailing for charity? Which Li got me involved, and what made me so glad?",
    other:"I found a spare sail in Li Brown's store. I brought one home from Li Rose's workshop the same day.",
    target:"I went sailing for charity last year. Li Brown asked me to help. My crew raised enough to buy a wheelchair.",
  },{
    query:"Who painted my rain barrel at the summer fair?",
    other:"I got blue paint on my rain barrel at the summer fair.",
    target:"Leah painted my rain barrel at the summer fair. I still admire the little white birds she added.",
  },{
    query:"Who offered me a spare paddle after the canoe race?",
    other:"I offered Jules my spare paddle after the canoe race.",
    target:"I had a wonderful surprise after the canoe race. Jo offered me a spare paddle.",
  },{
    query:"Who joined me at the spring market?",
    other:"Lee joined me in the supermarket for spring cleaning supplies. I walked home from the market.",
    target:"Nicky joined me at the spring market. I brought home some tiny plants.",
  },
  {
    query:"Why did I stop to look at the funny sevens in that notebook?",
    other:"I stop at the corner shop at seven every morning for a newspaper.",
    target:"I spotted the funny sevens in my grandmother's notebook. She drew each one like a little flag.",
  },{
    query:"Who started the chant, and what did I see the runners at the finish do?",
    other:"I waited for the runners near the finish while I watched the timing crew set up.",
    target:"I joined the chant that my brother started. The runners at the finish began singing along.",
  },{
    query:"Did I come home with a real bassoon or just a photo?",
    other:"I took a photo of the sailing boats on my way to work.",
    target:"I brought home a real bassoon from the charity shop and played it for my housemates.",
  },{
    query:"What did I miss about covering the night shift in the garden?",
    other:"I covered the missing number on the door of the shed with a brass disc.",
    target:"I miss the bats circling the pond. I used to see them on the night shift in the garden.",
  },{
    query:"What did we get instead, and whose idea did she say it was?",
    recent:"I'm talking about the time the blue cupboard was stuck.",
    other:"I mentioned a stuck blue cupboard while we were talking about rent.",
    target:"I was trying to open the blue cupboard with the stuck latch. We got a screwdriver instead. She said it was her sister's idea.",
  },
];

for (const [i,{query,other,target,recent}] of cases.entries()) {
  test("another episode cannot replace missing testimony "+(i+1),async()=>{
    const f=companionFixture();
    const read=()=>f.recall(query,at(12),{companion_details:true,unverified_speaker:false,
      ...(recent?{recent_context:[{role:"user",content:recent}]}:{})});
    try {
      f.seed("other",at(2),other,{predicate:"personal_moment"});
      const before=await read();
      expect(before.agent_context).not.toContain(other);
      const episode=f.seed("event",at(1),target,{predicate:"personal_moment"});
      const found=await read();
      expect(found.agent_context).toContain(target);
      expect(found.companion?.recollections?.map(x=>x.source.memory_id)).toEqual([episode.id]);
      f.remove("event");
      const removed=await read();
      expect(removed.agent_context).not.toContain(other);
      expect(removed.agent_context).not.toContain(target);
      expect(removed.companion?.recollections).toBeUndefined();
    } finally {f.store.close();}
  });
}

test("semantic proximity cannot select a personal story through a name alone",()=>{
  const q=personalInquiry("Why did Valerie rearrange my easel?")!;
  const a={passage:"i ate soup with valerie",similarity:0.91,source:{occurred_at:at(4)}};
  const b={passage:"i walked valerie to the bus",similarity:0.2,source:{occurred_at:at(2)}};
  const c={...a,passage:"valerie moved my easel to the back because the floor was wet"};
  expect(linkedAccounts(q,[a,b],r=>r.passage,0.52)).toEqual([]);
  expect(linkedAccounts(q,[c,b],r=>r.passage,0.52)).toEqual([c]);
});

test("an unlabeled scene is neither a miss nor a successful abstention",()=>{
  const sample:TransferScene={scene:"a",label:"a",query:"When?",expected:"Any humane reply",
    agent_context:"",turn_instructions:"",source_messages:[],packed_sources:[],semantic_status:"disabled",tokens:0};
  const score=evidenceScore([sample,{...sample,expected_sources:[]},{...sample,expected_sources:["one","other"],
    packed_sources:["one","unexpected"]},{...sample,expected_sources:["one"],packed_sources:["one"]}]);
  expect(score).toEqual({questions:4,labeled:3,positives:2,exact_positive:1,complete_positive:1,
    required:3,retrieved:2,extra:1,negative:1,abstained:1,unlabeled_with_context:0});
  expect(()=>evidenceScore([{...sample,packed_sources_partial:true}])).toThrow(/Incomplete source/);
});
