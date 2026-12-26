// For hosts that own the conversation lifecycle. Open a fresh instance
// and thread when the speaker, credentials or recording consent changes.
import { AtlasClientError, atlasActionNotice, atlasGeneratedNotice, atlasPrivacyNotice, atlasSafetyNotice, atlasCompanion,
  type AtlasMessage, type AtlasOpinion, type AtlasOptions, type AtlasTurn } from "./client.ts";

type Audience = "private" | "shared";
export type AtlasConversationOptions = Omit<AtlasOptions,"unverified_speaker"> & {
  agent_id:string;
  workspace_id?:string;
  thread_id:string;
  verified_owner?:boolean;
  audience?:Audience;
  capture?:boolean;
};
type Hints = Pick<AtlasTurn,"recent_context"|"session_start"|"token_budget"|"reply_style"|"withhold_history"> & {
  disable_cues?:boolean;
};

const only=(obj:unknown,keys:string[])=>obj!==null && typeof obj==="object" && !Array.isArray(obj) &&
  Object.keys(obj).every(key=>keys.includes(key));

function original(message:AtlasMessage,role:AtlasMessage["role"]) {
  const copy={...message};
  if (!only(copy,["message_id","role","content","occurred_at"]) || copy.role!==role ||
      (copy.occurred_at!==undefined && (typeof copy.occurred_at!=="string" || !copy.occurred_at.trim() || copy.occurred_at.length>40)) ||
      typeof copy.message_id!=="string" || !copy.message_id.trim() || copy.message_id.length>80 ||
      typeof copy.content!=="string" || !copy.content.trim() || atlasGeneratedNotice(copy.content))
    throw new AtlasClientError("input");
  return copy;
}

// Reuse the same boundary when a host continues without a connection.
export function originalUserMessage(user:AtlasMessage) {
  const source=original(user,"user");
  if (source.content.length>16_000) throw new AtlasClientError("input");
  return source;
}

// Validate delivery even when only the user's message may be recorded.
export function deliveredAssistantMessage(reply:AtlasMessage, userId:string) {
  const message=original(reply,"assistant");
  if (message.message_id===userId) throw new AtlasClientError("input");
  return message;
}

function current(signal:AbortSignal) {
  if (signal.aborted) throw new AtlasClientError("transport");
}

export async function openAtlasConversation(options:AtlasConversationOptions) {
  const {agent_id,workspace_id,thread_id,verified_owner=false,audience="shared",capture=false,
    companion=false,embedding_wait_ms=0,...connection}={...options};
  if (!only(options,["endpoint","token","agent_id","workspace_id","thread_id","verified_owner","audience",
      "capture","companion","companion_details","companion_curation","embedding_wait_ms","read_timeout_ms",
      "handshake_timeout_ms","write_timeout_ms","fetch"]) || typeof thread_id!=="string" || !thread_id.trim() || thread_id.length>300 ||
      typeof verified_owner!=="boolean" || typeof capture!=="boolean" || !["private","shared"].includes(audience) ||
      (connection.companion_details && (!verified_owner || !companion)) || (connection.companion_curation && !capture))
    throw new AtlasClientError("config");
  const atlas=atlasCompanion({...connection,companion,embedding_wait_ms,unverified_speaker:!verified_owner});
  const binding=await atlas.verifyAgent(agent_id,workspace_id);
  if (binding.guest!==!verified_owner) throw new AtlasClientError("binding");

  let room=audience;
  let paused=false;
  let active=new AbortController();
  function rotate() {
    const prior=active;
    const next=new AbortController();
    active=next;
    prior.abort();
    return next.signal;
  }
  function suspend() {
    current(active.signal);
    if (paused) return active.signal;
    paused=true;
    return rotate();
  }
  return Object.freeze({
    // Local veto for a host control or an opt-out understood directly by
    // the host. It sends no request. Reopening requires a host decision.
    pauseCapture() { suspend(); },
    get capturePaused() { return paused; },

    // Retire the old signal even if the audience changes back before
    // the reply arrives. A fresh private room cannot revive an old turn.
    setAudience(next:Audience) {
      current(active.signal);
      if (next===room) return;
      room=next==="private" ? "private" : "shared";
      rotate();
      if (next!=="private" && next!=="shared") throw new AtlasClientError("config");
    },

    close() { active.abort(); },

    async beforeTurn(user:AtlasMessage,hints:Hints={},exchange?:AtlasOpinion) {
      let {signal}=active;
      current(signal);
      const source=originalUserMessage(user);
      if (!only(hints,["recent_context","session_start","token_budget","reply_style","withhold_history","disable_cues"]) ||
          (hints.disable_cues!==undefined && typeof hints.disable_cues!=="boolean") ||
          (hints.withhold_history!==undefined && typeof hints.withhold_history!=="boolean"))
        throw new AtlasClientError("input");
      const {disable_cues,token_budget=300,withhold_history=false,...lookup}=hints;
      const confidential=!!atlasPrivacyNotice(source.content);
      const opinion=capture && room==="private" && !confidential && !paused && !withhold_history ? exchange : undefined;
      const packet=await atlas.beforeTurn({...lookup,thread_id,query:source.content,token_budget,
        companion:companion && !disable_cues,withhold_history:confidential || paused || room!=="private" || withhold_history},signal,opinion);
      current(signal);
      // A recording veto retires all earlier work. Keep this history-free
      // turn available for the reply. Only a new session can resume.
      if (packet.retrieval.capture_paused) {
        signal=suspend();
        current(signal);
      }
      const allowed=capture && !confidential && room==="private" && !paused && !atlasActionNotice(packet) && !atlasSafetyNotice(packet);
      const turn={
        // Pass the signal to generation. Check it again before delivery.
        signal,
        get packet() { current(signal); return packet; },
        // Call only after delivery, with the actual visible reply. Omit
        // the argument when the user was the only speaker. A cancellation
        // after dispatch cannot retract an already accepted message.
        async afterTurn(reply?:AtlasMessage) {
          current(signal);
          if (!allowed) return;
          const messages=reply===undefined ? [source] : [source,deliveredAssistantMessage(reply,source.message_id)];
          const receipt=await atlas.remember({thread_id,messages},signal,
            !packet.retrieval.history_withheld && packet.retrieval.conversation_scope==="agent" ? opinion : undefined);
          current(signal);
          return receipt;
        },
      };
      Object.defineProperty(turn,"packet",{enumerable:false});
      return Object.freeze(turn);
    },
  });
}
