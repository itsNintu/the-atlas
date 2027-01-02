import { randomBytes } from "node:crypto";
import { grokBot } from "./connector-oauth-protocol.ts";

const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function page(heading: string, content: string, status = 200, grok = false) {
  const callbacks = grok ? grokBot.redirect_uris.join(" ") : "https://chatgpt.com https://claude.ai";
  const nonce = randomBytes(20).toString("base64url");
  const headers = {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    // Native same-origin form POSTs need a non-null Origin for the CSRF check.
    "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": `default-src 'none'; script-src-elem 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'nonce-${nonce}'; img-src 'self'; font-src 'self'; form-action 'self' ${callbacks}`,
  };
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src-elem 'none'; script-src 'none'"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(heading)} · The Atlas</title><link rel="icon" href="/brand/creator-labs-white.svg">
<link rel="stylesheet" href="/brand.css"><style nonce="${nonce}">
main{max-width:45rem;padding-block:clamp(28px,7vh,72px);overflow-wrap:anywhere}
h1{margin-bottom:.8rem}p{margin:0 0 1rem}.eyebrow{margin-bottom:.5rem}
.card{padding:0;margin:.8rem 0}summary{font:500 18px/1.4 "Space Grotesk",Arial,sans-serif;padding:16px 20px}
summary:hover{background:var(--raised)}.card[open] summary{border-bottom:1px solid var(--line)}
fieldset{border:0;padding:14px 20px 8px;min-width:0;margin:0}
legend{padding:18px 0 0;font-size:14px;color:var(--muted)}
label{display:flex;align-items:center;gap:14px;min-height:56px;color:var(--text);font-size:16px;cursor:pointer}
label+label{border-top:1px solid var(--line)}code{display:block;color:var(--muted);font-size:12px}
.actions{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:1.4rem 0}
.card .actions{margin:8px 20px 20px}.actions p{margin:0}
.notice{padding:16px 20px;border-left:3px solid var(--signal);background:var(--panel)}
.signin{display:inline-block;background:var(--text);color:var(--bg);font-weight:500;padding:12px 20px;text-decoration:none}
.signin:hover{text-decoration:underline}.small{font-size:14px;color:var(--muted)}
</style></head><body>
<header><a class="publisher" href="/brain"><img width="36" height="29" src="/brand/creator-labs-white.svg" alt="Creator Labs"></a>
<div class="product"><a class="brand" href="/connect">The Atlas <span>/ Connections</span></a></div></header>
<main><p class="eyebrow"><span class="brand-slashes" aria-hidden="true">//</span>PRIVATE WORKSPACE</p>
<h1>${escape(heading)}</h1>${content}</main></body></html>`, { status, headers });
}

export function signIn(client: string) {
  return page(`Connect ${client} to Atlas`, `<p>Sign in to choose which memories ${escape(client)} can read. You’ll review the request before sharing anything.</p>
<p><a class="signin" href="/auth/login?target=oauth">Sign in with Creator Labs</a></p><p class="small">Close this tab to cancel the request.</p>`);
}

export function consentError(status: number) {
  return page("Connection paused", `<p>${status >= 500
    ? "Atlas couldn’t verify your Creator Labs session. Please try again shortly."
    : "This request is invalid or has expired. Start a new connection from your app."}</p>
<a href="/connect">Manage connections</a>`, status);
}

export type Selection = { agent: string; name: string; scopes: string[]; notebook?: "private" | "personal" };
function scopeLabel(scope: string, notebook: Selection["notebook"]) {
  if (scope === "user:alex") return notebook === "personal"
    ? "Personal space · Includes notebook memories and personal memories shared by other agents"
    : "Personal space · Shared across agents";
  if (scope === "business:alex") return "Business space · Shared across agents";
  if (notebook === "private") return "Private space · Memories from this notebook";
  if (notebook === "personal") return "Private space · Excludes shared notebook entries";
  return "Private space · Memories specific to this agent";
}

export function consent(input: {
  client: string; workspace: string; nonce: string; offline: boolean;
  selections: Selection[]; missingScope?: string; canStartPrivate?: boolean;
}) {
  const { client, workspace, nonce, offline, selections, missingScope } = input;
  const grok = client === grokBot.client_name;
  const proof = `<input type="hidden" name="nonce" value="${nonce}">`;
  const retry = selections.find(s => s.agent === missingScope);
  const book = selections.find(s => s.notebook);
  const first = retry ?? book ?? (selections.length === 1 ? selections[0] : undefined);
  const choices = first ? [first, ...selections.filter(s => s !== first)] : selections;
  const forms = choices.map(({ agent, name, scopes, notebook }) => `
<details class="card" name="agent"${first?.agent === agent ? " open" : ""}>
<summary>${notebook ? "" : "Agent · "}<bdi>${escape(name)}</bdi>${grok && notebook ? " · Private space" : notebook === "personal" ? " · Personal space" : notebook ? " · Notebook only" : ""}
<code>${escape(agent)}</code></summary>
<form method="post" action="/oauth/consent" autocomplete="off">
${proof}<input type="hidden" name="agent" value="${escape(agent)}">
<fieldset><legend>Which spaces can ${escape(client)} read?</legend>
${!grok && notebook === "personal" && !scopes.includes("user:alex") ? '<p class="notice">Personal access is unavailable for this notebook.</p>' : ""}
${scopes.map(scope => `<label><input type="checkbox" name="scope" value="${escape(scope)}"><span>${scopeLabel(scope, notebook)}<code>${escape(scope)}</code></span></label>`).join("")}
</fieldset><div class="actions"><button class="primary" type="submit" name="decision" value="allow">Allow read access</button></div>
</form></details>`).join("");
  const choose = book ? "Choose your notebook or one agent." : "Choose one agent.";
  const access = grok
    ? "Grok Bot can read one private space. Shared Personal and Business memories stay out of this connection."
    : escape(client) + " can search and read current memories in the spaces you select.";
  const setup = grok && input.canStartPrivate ? `
<form method="post" action="/oauth/consent" class="card" autocomplete="off">
${proof}<fieldset><legend>Set up your own space</legend>
<label><input type="checkbox" name="setup" value="private" required>
<span>Private space · Start with a new, empty Atlas notebook</span></label>
<p class="small">This account will keep its own notebook and can’t be linked to an earlier workspace later. Creating it gives Grok Bot no access. You’ll review sharing on the next screen.</p>
<button type="submit" name="decision" value="create_private" class="primary">Create private space</button>
</fieldset></form>` : "";
  const empty = grok
    ? "This account has no private space available. Looking for existing memories? Restart the connection with the Creator account and workspace you used before."
    : "This workspace has no available agents. Enable your notebook in Atlas, then return here and refresh the list.";
  const intro = selections.length ? `
<p>${selections.length > 1 ? choose + " " : ""}${access} It can’t add, edit or delete memories.</p>
<p class="small">${offline
    ? "The app can renew access while you’re away, until this Creator Labs session ends."
    : "Access lasts up to one hour and ends if you sign out."}
You can <a href="/connect">disconnect at any time</a>.</p>
${missingScope ? `<p class="notice" role="alert">${retry ? "Choose at least one scope by selecting a space below." : "That agent is no longer available. Review the remaining choices."}</p>` : ""}
${forms}` : `
<p>${empty}</p>${setup}
<p><a class="signin" href="/connect" target="_blank" rel="noopener noreferrer">Open Atlas in a new tab</a></p>
<p><a href="/oauth/consent">Refresh available agents</a></p>`;
  return page(`Connect ${client}?`, `<p>Workspace · <strong>${escape(workspace)}</strong></p>${intro}
<form method="post" action="/oauth/consent" class="actions">${proof}
<button type="submit" name="decision" value="deny">Deny access</button>
<p class="small">Only continue if you started this request.</p></form>`, missingScope ? 400 : 200, grok);
}
