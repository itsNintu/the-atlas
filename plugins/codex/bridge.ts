// No transcript, event feed, terminal parsing or role guesses. Trust is reviewed
// by the host separately from the one-use composer assertion for this turn.
import {join} from "node:path";
import {Client} from "../atlas-memory/scripts/client.ts";
import {keyOf,loadCredential,machineText,stdin} from "../atlas-memory/scripts/wire.ts";
import {consumeTicket} from "../atlas-memory/scripts/authority.ts";
import {arm,disarm} from "../atlas-memory/scripts/transient.ts";

export async function codexHook(c:Client,b:any,instance?:string){
  const {session_id:session,turn_id:id,hook_event_name:kind}=b,box=c.box;
  if(c.cred.client_id!=="codex"||!session||typeof session!=="string"||session.length>512||
    !b.cwd||typeof b.cwd!=="string"||b.agent_id||b.agent_type||b.subagent_id||b.agent_transcript_path)return;
  if(kind==="SessionEnd"||kind==="SessionStart"){
    disarm(c,session);
    if(kind==="SessionEnd")await box.flush(800);
    return;
  }
  if(!id||typeof id!=="string"||id.length>512)return;
  const key="active:codex:"+keyOf(session,id);
  if(kind==="UserPromptSubmit"){
    const text=b.prompt;
    if(typeof text!=="string"||machineText(text)||text.trimStart().startsWith("/"))return;
    box.atomic(()=>{
      if(box.get(key))return;
      disarm(c,session);
      const t=consumeTicket(c,{session,text,project:b.cwd});
      if(!t){box.tick("unattested");return}
      const captured=c.capture({session,source:"u:"+t.turn,text,producer:"owner_input",revision:1,
        occurred_at:t.occurred_at,visibility:t.visibility});
      if(captured!=="captured")return;
      box.set(key,{turn:t.turn,epoch:t.epoch,project:keyOf(b.cwd),expires:Date.now()+6*3600000});
      if(instance)arm(c,{session,turn:t.turn,query:text,prompt:id},instance);
      else box.tick("transient_unavailable");
    });
    return;
  }
  if(kind==="Stop"||kind==="Interrupt"){
    box.atomic(()=>{
      const t=box.get(key);
      if(!t)return;
      disarm(c,session,id);
      box.set(key,undefined);
      if(t.project!==keyOf(b.cwd)||t.expires<Date.now()||t.epoch!==(box.get("privacy_epoch")||0)||!c.enabled(session))return;
      if(kind==="Interrupt"){box.tick("interrupted");return}
      if(typeof b.last_assistant_message==="string"&&!machineText(b.last_assistant_message))
        c.capture({session,source:"a:"+t.turn,text:b.last_assistant_message,producer:"assistant_reply",reply_to:t.turn,revision:1,
          occurred_at:new Date().toISOString(),visibility:"private"});
    });
    await box.flush(kind==="Stop"?1250:550);
  }else if(kind==="PreCompact")await box.flush(800);
}
if(import.meta.main){
  let c:Client|undefined;
  try{
    const dir=process.argv[2], b=await stdin();
    if(!process.env.ATLAS_CAPTURE_HOST||process.env.ATLAS_CAPTURE_HOST==="codex"){
      c=new Client(loadCredential(join(dir,"client.json"),"codex"),join(dir,"state"),{project:b.cwd});
      await codexHook(c,b,process.env.ATLAS_RELAY_INSTANCE);
    }
  }catch{}finally{c?.close();process.stdout.write("{}\n")}
}
