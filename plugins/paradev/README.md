# Paradev chat integration

This directory contains the `pdev` extension, the [host composer adapter](composer.ts) and a marketplace review skill. Use the [installation and consent guide](../../docs/connectors.md). The skill can guide a source review. It cannot capture turns. These adapters work on the machine running the relevant agent. A local installation does not reach a separate cloud host.

## Verified boundary

The inspected 2.0.16 host routes chat through the Agent Client Protocol (ACP). The primary catalogue maps `pdev`, `claude`, `codex`, `agy`, `opencode` and `pi` to separate launches. A catalogue entry is no guarantee of an installed binary, model access or entitlement. The bundled `pdev` 0.2.5 agent spoke ACP v2 and advertised `pdev/auto`, `pdev/claude`, `pdev/fun`, `pdev/writing` and `pdev/free`. The tests used a custom local request sink. The other two verified launches used ACP v1. See [versions and evidence](../../docs/connector-evidence.md).

| Main launch | Installation directory | `adapter` | `observer` | Delivery |
| --- | --- | --- | --- | --- |
| `pdev acp` | `$ROOT/paradev` | `pdev-acp` | `extension` | `context` event in a loaded extension |
| Claude Agent ACP | `$ROOT/claude-code` | `claude-acp` | `inner` | Claude Code hooks and opted-in Messages transport |
| Codex ACP | `$ROOT/codex` | `codex-acp` | `inner` | Reviewed Codex hooks and an authenticated Responses gateway |

The [Paradev plugin](https://docs.paradev.com/plugins/build-a-plugin) and [SDK](https://docs.paradev.com/sdk/reference) surfaces inspected here offer no authenticated main composer callback. `pdev` reports RPC input even when a person typed it. The Claude adapter marks relayed text as human without establishing the owner. A terminal or app chat title, agent session ID or remote RPC caller cannot confer consent. Fresh installs therefore remain silent without a separate, short-lived owner approval. Use the exact-turn `attest` command in the [guide](../../docs/connectors.md#choose-a-host) or provide the small upstream integration below.

## Attended session lookup

Start with [the local identification command](../../docs/connectors.md#attended-use-with-the-bundled-agent) on the agent's machine. It prints `/atlas-session` followed by a temporary reference. Type that command into the intended tab and complete the lookup in the terminal. The app can hide agent notifications and omit extension commands from its menu. The reference provides no evidence of identity or approval. The next user message still needs its own separate authorization.

## Host change for automatic approval

Use the same process for the ownership check and the dispatch handle. At launch, select one row from the table, load `current/composer.ts` from that trusted installation, and propagate only its observer in `ATLAS_CAPTURE_HOST` (`paradev`, `claude-code` or `codex`). The root must contain the matching `client.json` and `state`. Code for one adapter cannot sign a ticket for another installation.

1. In the authenticated direct UI send handler, obtain an in-memory owner reference, the current tab object, final working directory, exact final text and current **native** ACP session ID. A newly opened session must complete `session/new` first. Retain the handle on the in-memory dispatch only. Never serialize it into a journal, SDK request or message.
2. At the main `runTurn` in `packages/chat-runtime/src/harness/acp/acpAdapter.ts`, after selections and cancellation checks, convert the content to ACP parts once. Use the approved tab and native ID with the same single text part immediately before `client.request("session/prompt", …)`. This corresponds to the installed host's main `runTurn` near line 137672 in `host-service.js`. Do not patch the installed bundle. Recheck the actual source at integration time.
3. Serialize that short approval and dispatch per session. Recheck cancellation, owner, tab and active turn after the await. On cancellation or a changed route, call `await composer.abandon(handle)` even when approval is still in progress. The handle identifies the original turn without retaining a prompt copy. A failed withdrawal can mean the host consumed the ticket or became unavailable. Prevent a second untrusted send until the original ticket is consumed or expires. If Atlas is missing or refuses the ticket, continue the normal host turn without memory. A transport error after sending may be ambiguous. Do not replay the approval.
4. Never mark SDK sends, replay, retries of a prior human turn, handoff, subagents, steer or background tasks. Issue a fresh mark for a genuine new owner action after fork, resume, tab switch or account change. Keep one observer on each route. Disable nested observers before launch. App IDs and native session IDs may differ.

The following illustrates the two callbacks. The app owns authentication, serialization and the current-turn checks. The runnable test counterpart is [the disposable ACP driver](../../tests/acp-host.ts).

```ts
const composer = createComposer(directory, currentOwner, adapter)

// Direct, authenticated button or keyboard submission
const handle = composer.mark(actor, cwd, turnId, text, visibility, tab, nativeId)

// Main dispatch after conversion to the final ACP prompt
const dispatch = {tab, sessionId: nativeId, cwd, adapter, kind: "turn", observer, prompt} as const
const paired = await composer.before(handle, dispatch)
if (!isStillCurrent()) {
  if (paired) await composer.abandon(handle)
  return
}
return client.request("session/prompt", {sessionId: nativeId, prompt})
```

The `pdev` extension observes only RPC text, current transient context and exposed assistant text. It pairs tool IDs without reading their arguments or results. With separate `allow-tools` consent, `atlas_review` checks the already placed sources. Host permissions still apply. The user can decline the tool. No permission request signs a human message.

For Claude ACP, load the staged plugin in the inner CLI. The tested v1 adapter supports the local plugin directory through `session/new` in `_meta.claudeCode.options.plugins`. Pair the real Claude session with the [approved launcher or equivalent scoped Messages transport](../atlas-memory/README.md). The app must provide that launch environment. A hook alone cannot promise transient delivery.

## Codex requests

`current/requests.js` is a Bun module for a trusted HTTP Responses gateway. Use one instance per agent process and project. Preserve the authorized model and upstream. Pass the returned `env` only to the corresponding Codex process. The host must already authenticate the gateway caller and isolate it from projects and other clients. The module opens no socket, reads no provider keys and cannot authorize anyone based on request headers.

```ts
const { createCodexRequests } = await import(directory + "/current/requests.js")
const memory = createCodexRequests(directory, cwd)
// Launch only the intended agent with memory.env merged into its environment.

// Inside its authenticated POST /v1/responses handler
const plan = await memory.prepare(headers, decodedBody)
const response = await sendToApprovedUpstream(plan?.body ?? decodedBody)
if (response.ok) plan?.placed()
return response

// On host shutdown, call memory.close().
```

Pass a Web `Headers` instance and a parsed JSON body. Send the returned copy immediately, once. Discard it on cancellation. Use normal transport failure handling and keep payloads and headers out of diagnostics. The selected request must have the original prompt, project, session, thread and native root turn. The gateway confirms again before a paired tool continuation. Background traffic has no approval. Unknown request shapes pass through unchanged. Stock hook output, saved chat history, WebSockets and arbitrary network proxies are outside this integration. Review the [Codex hooks](https://learn.chatgpt.com/docs/hooks) in the intended test profile through `/hooks`. Changes can invalidate trust.

The [host test](../../scripts/test-paradev-agents.ts) uses installed ACP adapters, a local authenticated [request sink](../../tests/responses-host.ts) and throwaway configuration. No step in this guide authorizes a change to live Paradev, Codex or Claude settings.
