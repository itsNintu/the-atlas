// Optional middleware for one trusted, authenticated Responses gateway.
// There is no HTTP listener here. Headers identify an already approved
// request inside that gateway, and cannot confer authority on their own.
import {randomBytes} from "node:crypto";
import {join,isAbsolute} from "node:path";
import {Client} from "../atlas-memory/scripts/client.ts";
import {loadCredential} from "../atlas-memory/scripts/wire.ts";
import {prepareMessages,type Live} from "../atlas-memory/scripts/transient.ts";

export function createCodexRequests(directory:string,project:string) {
  if(!isAbsolute(directory)||!isAbsolute(project))throw Error("bad_input");
  const client=new Client(loadCredential(join(directory,"client.json"),"codex"),join(directory,"state"),{project});
  if(!client.observes()){client.close();throw Error("observer_mismatch")}
  const instance=randomBytes(32).toString("hex");
  const live=new Map<string,Live>();
  let closed=false;
  async function prepare(headers:Headers,payload:any) {
    try{
      const session=headers.get("session-id");
      const raw=headers.get("x-codex-turn-metadata");
      if(closed||!session||session.length>512||headers.has("origin")||headers.get("thread-id")!==session||
         !raw||raw.length>16384||!Array.isArray(payload?.input)||payload.store===true)return;
      const meta=JSON.parse(raw);
      if(meta?.request_kind!=="turn"||meta.session_id!==session||meta.thread_id!==session||
        typeof meta.turn_id!=="string"||!meta.turn_id||meta.root_turn_id!==meta.turn_id)return;
      // Mutate only a disposable outbound copy, never the caller's history.
      const body={...payload,input:payload.input.map((x:any)=>x?.role==="user"?{...x}:x)};
      if(!await prepareMessages(client,session,instance,body,live,meta.turn_id))return;
      const packet=live.get(session);
      if(!packet||closed)return;
      let acknowledged=false;
      // Only the host can report that it actually used the modified request.
      return {body,placed(){
        if(acknowledged||closed||live.get(session)!==packet)return false;
        acknowledged=true;
        try{
          client.box.tick("placed");
          client.injected(session,packet.turn,packet.id);
          return true;
        }catch{return false}
      }};
    }catch{return}
  }
  return {prepare,env:{ATLAS_RELAY_INSTANCE:instance,ATLAS_CAPTURE_HOST:"codex"},close(){
    if(!closed){closed=true;live.clear();client.close()}
  }};
}
