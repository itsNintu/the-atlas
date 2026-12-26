// A non-streaming server-side example. Use a fresh prompt for each message.
// The host owns the actual audience, consent, display and original message IDs.
import { AtlasClientError, atlasActionNotice, atlasPrivacyNotice, atlasSafetyNotice, atlasCompanionInstructions, atlasTurnInstructions,
  type AtlasMessage, type AtlasOpinion } from "./client.ts";
import { deliveredAssistantMessage, openAtlasConversation, originalUserMessage, type AtlasConversationOptions } from "./conversation.ts";

type Host = {
  compose(text: string, turn: { trusted: string[]; untrusted: string; signal: AbortSignal }): Promise<string>;
  // Synchronously display to the current audience and return the exact
  // delivered assistant message, or undefined if delivery was declined.
  display(draft: string): AtlasMessage | undefined;
  // Display immediately and prominently, outside dialogue and recording.
  showNotice(text: string): void;
  blockRecording(): void;
  // Optional, synchronous and private. Check permission for this exact
  // user message after delivery. Never ask a model to decide.
  approveRelationshipReport?(messageId: string, content: string): boolean;
  memoryStatus(state: "available" | "unavailable" | "withheld" | "capture_uncertain"): void;
};

// Keep a reference to one private exchange, never its message text.
type Exchange = { receipt:string; ids:string[]; times:(string|undefined)[]; at:number };

function line(text:string,agent?:string) {
  if (text.length>600 || /[^ -~’]/.test(text)) return "";
  const value=text.toLowerCase().replace(/’/g,"'").trim().replace(/ +/g," "), name=agent?.toLowerCase();
  if (name && value.startsWith(name+", ")) return value.slice(name.length+2);
  if (name && value.endsWith(", "+name+"?")) return value.slice(0,-name.length-3)+"?";
  return value;
}

// Match the entire follow-up. A separate task or named topic stands alone.
// Atlas verifies that a historical comparison follows a named position.
const challenge = new RegExp(
  "^(?:and |but )?(?:what (?:(?:new |specific |kind of )?(?:evidence|information|change) )?" +
  "(?:would|could|might) (?:(?:it take (?:for you )?to |you need to see to |(?:convince|persuade) you to |make you )?" +
  "(?:(?:change|shift|alter) your (?:mind|position|opinion|view|stance)|(?:reconsider|rethink)(?: (?:it|this|that|them))?)" +
  "|(?:convince|persuade) you otherwise|sway you)" +
  "|(?:would|could|does|will) (?:that|this|it|anything) " +
  "(?:(?:change|shift|alter) your (?:mind|position|opinion|view|stance)|make you (?:reconsider|rethink)(?: (?:it|this|that|them))?))\\?$");
const comparison = /^(?:(?:why|when|how) )?(?:did you change|have you changed) your (?:mind|opinion|view|position|stance)\?$/;

function fresh(prior:Exchange, current?:AtlasMessage) {
  const now=Date.now();
  let earliest=now-300_000;
  if (prior.at<earliest || prior.at>now || current && prior.ids.includes(current.message_id)) return false;
  for (const stamp of [...prior.times,current?.occurred_at]) {
    if (stamp===undefined) continue;
    const t=Date.parse(stamp);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(stamp) || !(earliest<=t && t<=now) ||
        new Date(t).toISOString().slice(0,19)!==stamp.slice(0,19)) return false;
    earliest=t;
  }
  return true;
}

function reference(prior:Exchange|undefined,current:AtlasMessage,agent:string) {
  if (!prior || current.content.length>360 || !fresh(prior,current)) return;
  const ask=line(current.content,agent);
  if (challenge.test(ask) || comparison.test(ask)) return prior.receipt;
}

function connectionFailure(error: unknown) {
  if (!(error instanceof AtlasClientError) || error.code === "config" || error.code === "input") throw error;
}

export async function openMessageLoop(options: AtlasConversationOptions, host: Host) {
  const agent = options.agent_id;
  const cues = !!options.companion;
  const canCurate = options.verified_owner===true && options.capture===true && options.companion_curation===true && cues;
  // Do not expose the previous dialogue to a query embedding provider.
  const followups = canCurate && options.companion_details===true && (options.embedding_wait_ms ?? 0)===0;
  let previous: Exchange | undefined;
  const chat = await openAtlasConversation(options).catch(connectionFailure);
  // A failed read may be a cancelled read. Our signal starts *before*
  // lookup and also covers a reply composed entirely without Atlas.
  let active: AbortController | undefined;
  let closed = false;

  return {
    setAudience(room: "shared" | "private") {
      previous = undefined;
      active?.abort();
      chat?.setAudience(room);
    },
    pauseCapture() {
      previous = undefined;
      active?.abort();
      if (!closed) chat?.pauseCapture();
      host.blockRecording();
    },
    close() {
      closed = true;
      previous = undefined;
      active?.abort();
      chat?.close();
    },

    async onMessage(user: AtlasMessage, withhold_history = false) {
      if (closed || active) throw new Error("Use one open loop and serialize messages");
      // Consume the preceding turn even on local notices and failed reads.
      const prior = previous, started = Date.now();
      previous = undefined;
      active = new AbortController();
      const { signal } = active;
      try {
        // A failed connection must not turn a tool event or generated
        // notice into a user message for the host's fallback reply.
        if (typeof withhold_history !== "boolean") throw new AtlasClientError("input");
        const source = originalUserMessage(user);
        const privacy = atlasPrivacyNotice(source.content);
        if (privacy) {
          host.memoryStatus("withheld");
          if (!signal.aborted) host.showNotice(privacy);
          return;
        }
        if (signal.aborted) return;
        const exchange:AtlasOpinion|undefined = followups && !withhold_history ? {previous:reference(prior,source,agent)} : undefined;
        let turn = await chat?.beforeTurn(source, { withhold_history },exchange).catch(connectionFailure);
        if (chat?.capturePaused) host.blockRecording();
        if (signal.aborted) return;
        // A delayed response may arrive after the host deadline.
        if (exchange?.previous && prior && !fresh(prior,source) && !turn?.packet.retrieval.history_withheld) turn=undefined;
        const packet = turn?.packet;
        const withheld = packet?.retrieval.history_withheld;
        host.memoryStatus(!packet ? "unavailable" : withheld ? "withheld" : "available");
        if (signal.aborted) return;
        const notice = packet && (atlasSafetyNotice(packet) || atlasActionNotice(packet));
        if (notice) return host.showNotice(notice);

        const trusted = cues && packet
          ? [atlasCompanionInstructions, atlasTurnInstructions(packet)].filter(Boolean) : [];
        const draft = await host.compose(source.content, {
          trusted, untrusted: packet?.agent_context ?? "", signal,
        });
        if (signal.aborted) return;
        if (turn && exchange?.previous && prior && !withheld && !fresh(prior,source)) return;
        const delivered = host.display(draft);
        if (!delivered || !turn || signal.aborted) return;
        if (withheld) {
          if (!canCurate || withhold_history || packet?.retrieval.history_withheld_for!=="relationship_report" ||
              chat?.capturePaused || typeof host.approveRelationshipReport!=="function") return;
          deliveredAssistantMessage(delivered,source.message_id);
          if (host.approveRelationshipReport(source.message_id,source.content)!==true || signal.aborted) return;
        }
        try {
          // Snapshot before the write yields. Do not retain drafts, user-only
          // reports, skipped messages or an unconfirmed capture.
          const eligible = followups && !withheld && packet?.retrieval.conversation_scope==="agent";
          const reply = eligible ? deliveredAssistantMessage(delivered,source.message_id) : delivered;
          const receipt = await turn.afterTurn(withheld ? undefined : reply);
          if (eligible && exchange?.received && !signal.aborted && receipt?.accepted===2 && receipt.results.every(row=>
              row.parts===1 && row.unchanged_parts===0 &&
              Object.keys(row).every(key=>["message_id","status","parts","unchanged_parts"].includes(key)))) {
            const next={receipt:exchange.received,ids:[source.message_id,reply.message_id],
              times:[source.occurred_at,reply.occurred_at],at:started};
            if (fresh(next)) previous=next;
          }
          return receipt;
        } catch (error) {
          connectionFailure(error);
          host.memoryStatus("capture_uncertain"); // Already displayed. Never retry here.
        }
      } finally {
        active = undefined;
      }
    },
  };
}
