#!/usr/bin/env bun
import assert from "node:assert/strict";
import {lab,first,question,second,willow,at} from "../tests/connect-lab.ts";
import {hermesHost} from "../tests/hermes-host.ts";
import {authorizeTurn} from "../plugins/atlas-memory/scripts/authority.ts";

const f=await lab();
try{
  const a=await f.bind("hermes"),p=await f.bind("paradev");
  const h=await hermesHost(process.argv.slice(2),a);
  const rows=()=>f.store.all("SELECT * FROM memory_events WHERE client_id='hermes' ORDER BY accepted_at");
  try{
    const result=await h.run([{text:first,at:Date.parse(at)/1000,reply:"Noted."}]);
    assert.equal(rows().length,2,JSON.stringify(h.client.box.status()));
    await f.drain();
    const received=await p.client.recall({session:"two",turn:"1",query:question});
    assert.ok(received.context.includes("bergamot"));
    p.client.capture({session:"two",source:"u",producer:"owner_input",text:second,occurred_at:at,visibility:"shared"});
    await p.client.box.flush();await f.drain();
    const r=await h.run([
      {text:willow,id:"m2",turn:"t2",needle:"juniper",interim:"Checking the chart.",reply:"The chart is ready.",tools:true},
      {text:"original",id:"m3",turn:"t3",display:"internal_notification",reply:"Internal output."},
      {text:"script",id:"m4",turn:"t4",sender:"not-owner",reply:"Internal output."},
      {text:willow,id:"m5",turn:"t5",session:"team",type:"group"},
      {text:willow,id:"m6",turn:"t6",parent:"parent"},
      {text:willow,id:"m7",turn:"t7",platform:"cli"},
      {text:[{type:"text",text:12}],id:"m8",turn:"t8"},
      {text:'{"schedule":true}',id:"m9",turn:"t9",reply:""},
      {text:'["ok"]',id:"m10",turn:"t10",reply:[{type:"tool_use",name:"private-test-tool"}]},
      {text:"Peer speaking.",session:"peer",platform:"telegram",chat:"2",sender:"200",id:"m11",turn:"t11"},
      {text:"[IMPORTANT: You are running as a scheduled cron job. test]",session:"timer",platform:"cron",id:"m12",turn:"t12",reply:"[SILENT]"},
      {text:"[IMPORTANT: You are running as a scheduled cron job. test]",session:"timer",platform:"cron",id:"m13",turn:"t13",reply:"Today's public report."},
    ]);
    assert.deepEqual(r.turns[0],{injected:true,has_fact:true,context:true,original_unchanged:true});
    assert.ok(r.turns.slice(1,7).every((x:any)=>!x.context));
    const exposed=rows().map(x=>x.content);
    assert.equal(h.client.box.status().quarantined,1);
    for(const msg of ['{"schedule":true}','["ok"]',"Checking the chart.","Today's public report.","Peer speaking."])assert.ok(exposed.includes(msg),msg);
    assert.ok(!JSON.stringify(exposed).match(/secret-test|private-test|Internal output|atlas_evidence|SILENT|Empty exposed|scheduled cron|excluded-tool/));
    assert.equal(rows().find(x=>x.content==="Peer speaking.").role,"inter_agent");
    const before=rows().length;
    const rejected=await h.run([
      {denied:true},{no_ingress:true},{bot:true},{bot:null},{internal:true},{shared:true},
      {posted:"another sender text"},{original:"another owner text"},{sent:"another user text"},
      {posted:"before rewrite",rewrite:willow},{pause:true},{sent:willow+"\n\nAnother task."},
      {thread_id:"private-topic"},
      ...["generated_notification","delivery_notice","event_feed","tool_output","command_output"].map(display=>({display})),
    ].map((x,i)=>({...x,text:willow,reply:"Not a trusted reply.",id:"guard"+i,turn:"guard"+i})));
    assert.equal(rejected.turns.filter((x:any)=>x.injected).length,0);
    assert.equal(rows().length,before);
    const approved=await h.run([{text:willow,turn:"routed",id:"routed",routing:true,key:"input",needle:"juniper",
      tools:true,pause_after:true}]);
    assert.equal(approved.turns[0].has_fact,true);
    assert.ok(!rows().some(e=>e.content?.includes("Triggering message id")));
    assert.ok(h.client.box.status().activity.placed?.n>=2);
    assert.equal(h.client.box.status().activity.continuation.n,2);
    const repeat=await h.run([{text:willow,turn:"redelivery",id:"routed",reply:"Repeated answer."}]);
    assert.equal(repeat.turns[0].injected,false);assert.equal(rows().length,before+1);
    assert.equal(authorizeTurn(h.client,{session:"local",text:willow,turn:"attested",
      project:"hermes:cli",visibility:"private",occurred_at:new Date().toISOString()}),true);
    const cli=await h.run([
      {platform:"cli",session:"local",text:willow,turn:"cli-one",needle:"juniper"},
      {platform:"cli",session:"local",text:willow,turn:"cli-two",needle:"juniper",reply:"Unapproved."},
      {platform:"discord",text:'[Replying to: "External quotation"]\n\n'+willow,
        posted:willow,turn:"pointer",id:"pointer",needle:"juniper"},
    ]);
    assert.deepEqual(cli.turns.map((t:any)=>t.has_fact),[true,false,true]);
    assert.ok(!JSON.stringify(rows().map(x=>x.content)).match(/External quotation|Unapproved/));
    const editedAt="2026-04-01T00:00:00Z";
    const issues=await h.run([
      {op:"message_edited",text:"Unauthorized edit",sender:"101",edited_at:editedAt},
      {op:"message_deleted",sender:"200"},
      {op:"message_edited",text:"x".repeat(8192),edited_at:editedAt},
    ]);
    assert.equal(issues.turns.length,0);
    assert.equal(h.client.box.status().activity.skip_foreign_edit.n,1);
    assert.ok(!rows().some(x=>x.content==="Unauthorized edit"));
    assert.equal(h.client.box.status().quarantined,2);
    await h.run([{op:"message_edited",text:"New preference.",edited_at:"2026-04-01T00:00:00Z"},
      {op:"message_edited",text:"New preference.",edited_at:"2026-04-01T00:00:00Z"},
      {op:"message_edited",text:"Too early.",edited_at:"2026-03-01T00:00:00Z"}]);
    assert.equal(rows().at(-1).revision,2);assert.equal(rows().at(-1).content,"New preference.");
    await h.run([{op:"message_deleted"},{op:"message_edited",text:"Stale.",edited_at:"2026-05-01T00:00:00Z"}]);
    assert.equal(rows().at(-1).operation,"delete");
    assert.ok(!(await p.client.recall({session:"two",turn:"2",query:question})).context.includes("bergamot"));
    await h.run([{op:"erase",session:"alpha"}]);
    assert.ok(rows().filter(x=>x.thread_id===h.client.box.thread("alpha")).every(x=>x.content===null));
    f.setOnline(false);
    const delayed={session:"interrupted",text:willow,id:"queued",turn:"queued"};
    const partition=await h.run([delayed]);
    assert.equal(partition.turns[0].injected,false);
    assert.equal(h.client.box.status().outbox.pending,1);
    f.setOnline(true);
    f.restart();
    h.client.box.db.run("UPDATE deliveries SET next_at=0");
    const recovered=await h.run([{...delayed,turn:"repeat"}, {...delayed,id:"next",turn:"next",needle:"juniper"}]);
    assert.deepEqual(recovered.turns.map((t:any)=>t.has_fact),[false,true]);
    assert.equal(rows().filter(x=>x.thread_id===h.client.box.thread("interrupted")).length,2);
    assert.equal(h.client.box.status().quarantined,1);
    console.log(JSON.stringify({host:"hermes",plugin:result.loaded,revision:h.stage.revision,quarantined:h.client.box.status().quarantined,
      excluded_turns:6,untrusted:rejected.turns.length,unauthorized_injections:0,interrupted_recovery:true,
      placed:h.client.box.status().activity.placed.n,injected:r.turns[0].injected,edits_and_deletions:true,
      scope:"installed gateway ingress, plugin manager, persistence and request middleware, deterministic local decisions"}));
  }finally{await h.close()}
}finally{f.close()}
