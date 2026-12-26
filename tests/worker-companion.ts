// Only the disposable, loopback workerd in test-connect-worker runs these checks.
// The support decision is authored in native-provider-fixture, not inferred.
import assert from "node:assert/strict";
import {atlasCompanion} from "../plugins/atlas-companion/client.ts";
import {workerSupportRequest} from "./native-provider-fixture.ts";

function client(url:string,token:string,guest=false) {
  assert.match(url,/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/);
  return atlasCompanion({endpoint:url+"/mcp",token,companion:true,companion_curation:true,companion_details:true,
    unverified_speaker:guest,embedding_wait_ms:0,read_timeout_ms:5000,
    fetch:r=>fetch(r,{verbose:false,proxy:false,redirect:"error"})});
}

export async function workerAudience(url:string,token:string,workspace:string,owner:boolean) {
  const host=client(url,token);
  const binding=await host.verifyAgent("manual",workspace);
  assert.equal(binding.guest,!owner,"Hosted owner access must require an explicit workspace/agent pair");
  const input={thread_id:"visitor",query:"What tea do I prefer for breakfast?"};
  const packet=await host.beforeTurn(input);
  assert.equal(packet.retrieval.conversation_scope,owner?"agent":"thread");
  assert.equal(packet.context.includes("bergamot"),owner);
  const withheld=await host.beforeTurn({...input,withhold_history:true});
  assert.equal(withheld.retrieval.history_withheld,true);
  assert.ok(!JSON.stringify(withheld).includes("bergamot"));
}

export async function workerEpisode(url:string,token:string,workspace:string,enrolled:string,other:string) {
  const owner=client(url,token),guest=client(url,token,true),connected=client(url,enrolled);
  assert.equal((await owner.verifyAgent("manual",workspace)).guest,false);
  assert.equal((await guest.ready()).guest,true);
  // The two enrolled agents have the same slug in different workspaces.
  assert.equal((await connected.verifyAgent("paradev",workspace)).guest,false);
  assert.equal((await client(url,other).ready()).guest,true);
  const thread_id="companion", message_id="support";
  const input={thread_id,messages:[{role:"user" as const,message_id,content:workerSupportRequest}]};
  await assert.rejects(connected.remember(input),{code:"protocol"});
  assert.equal((await owner.remember(input)).accepted,1);
  assert.equal((await owner.remember(input)).unchanged,1);
  const query="How do I usually want you to respond when I’m nervous?";
  const lookup={thread_id:"return",query,token_budget:220};
  const end=performance.now()+14000;
  let packet;
  do {
    packet=await owner.beforeTurn(lookup);
    if(packet.companion?.recollections?.length)break;
    await Bun.sleep(100);
  }while(performance.now()<end);
  assert.equal(packet.companion?.recollections?.length,1);
  const entry=packet.companion!.recollections![0];
  assert.equal(entry.via,"preference");
  assert.equal(entry.source.role,"user");
  assert.equal(entry.source.revision,1);
  assert.ok(packet.agent_context.includes("You asked me to listen first."));
  assert.equal((await owner.beforeTurn({...lookup,query:"I'm nervous."})).companion?.response.preference?.source.memory_id,
    entry.source.memory_id);
  const hidden=await Promise.all([guest.beforeTurn(lookup),connected.beforeTurn(lookup),
    owner.beforeTurn({...lookup,withhold_history:true})]);
  assert.equal(hidden[0].retrieval.conversation_scope,"thread");
  assert.equal(hidden[2].retrieval.history_withheld,true);
  await assert.rejects(guest.forget({thread_id,message_ids:[message_id]}),{code:"tool"});
  assert.equal((await owner.forget({thread_id,message_ids:[message_id]})).deleted,1);
  hidden.push(await owner.beforeTurn(lookup));
  for (const result of hidden) {
    assert.ok(!result.companion?.recollections?.length && !result.companion?.response.preference);
    assert.ok(!JSON.stringify(result).includes(entry.source.memory_id) && !result.agent_context.includes("listen first"));
  }
  return {capture:true,source:true,owner_only:true,deleted:true};
}
