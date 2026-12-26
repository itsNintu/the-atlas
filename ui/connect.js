// Hosted Atlas account. Browser authentication uses the HttpOnly Creator session.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const api = "/auth/connections";
  const review = $("review");
  const message = $("message");
  const correction = $("correction");
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const when = (value) => value == null ? "Unknown" : date.format(new Date(value));
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  function action(title, fn) {
    const button = el("button", title);
    button.type = "button";
    button.onclick = fn;
    return button;
  }

  // Only keep the two opaque citation handles for the round trip through SSO.
  // Atlas rechecks the current reader's access on every protected lookup.
  const returnKey = "atlas.citation";
  function handles(id, agent) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
    if (typeof agent !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(agent)) return null;
    return { id, agent };
  }
  function citationTarget() {
    const params = new URLSearchParams(location.search);
    let pending;
    try {
      const item = sessionStorage.getItem(returnKey);
      sessionStorage.removeItem(returnKey);
      pending = JSON.parse(item);
    } catch { /* Storage may be disabled. A direct link still works. */ }
    if (params.has("source") || params.has("agent"))
      return handles(params.get("source"), params.get("agent"));
    if (pending?.until > Date.now()) return handles(pending.id, pending.agent);
    return null;
  }
  let target = citationTarget();
  $("citation-login").hidden = !target;
  $("close-citation").onclick = event => {
    event.preventDefault();
    target = null;
    $("citation-login").hidden = $("citation").hidden = true;
    $("source").replaceChildren();
    history.replaceState(null, "", "/connect");
  };
  $("login").onclick = () => {
    if (!target) return;
    try {
      sessionStorage.setItem(returnKey, JSON.stringify({ ...target, until: Date.now() + 600000 }));
    } catch { /* Reopening the original link works after sign-in. */ }
  };

  function chooseApp() {
    const selected = document.querySelector('input[name="app"]:checked').value;
    for (const id of ["chatgpt", "claude"]) $(id).hidden = selected !== id;
  }
  document.querySelector(".switcher").onchange = chooseApp;
  chooseApp();
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText($("endpoint").textContent);
      $("copied").textContent = "Server URL copied.";
    } catch {
      const range = document.createRange();
      range.selectNodeContents($("endpoint"));
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      $("copied").textContent = "Server URL selected. Copy it with your device’s copy command.";
    }
  };

  let account, prompt, controller, timer, draftId, pendingSignOut, busy = false;
  const maxPolls = 8;
  function setBusy(value) {
    busy = value;
    $("account").setAttribute("aria-busy", String(value));
    for (const button of document.querySelectorAll("#account button, #review button, #retry"))
      button.disabled = value;
  }
  function feedback(notice = "", error = "", retry = false) {
    $("notice").textContent = notice;
    $("error").textContent = error;
    $("retry").hidden = !retry;
    if (error) $("error").focus();
  }
  function clearPrompt() {
    if (review.open) review.close();
    prompt = null;
    correction.value = "";
    for (const key of ["review-detail", "review-error", "review-title", "accept"]) $(key).replaceChildren();
  }
  function updateCount() {
    message.setCustomValidity("");
    $("count").textContent = message.value.length + " / 4000";
  }
  function resetNotebook() {
    $("enable").reset();
    draftId = null;
    message.value = "";
    updateCount();
  }
  function clearAccount() {
    clearTimeout(timer);
    controller?.abort();
    account = null;
    pendingSignOut = null;
    clearPrompt();
    resetNotebook();
    $("account").hidden = $("sign-out").hidden = $("citation").hidden = true;
    $("public").hidden = false;
    for (const key of ["workspace", "source", "connections", "agents", "entries", "access-info",
      "total", "sharing", "audience", "worker"]) $(key).replaceChildren();
    setBusy(false);
  }
  function start() {
    clearTimeout(timer);
    controller?.abort();
    controller = new AbortController();
    setBusy(true);
    return controller.signal;
  }
  async function request(path, signal, body, context = account?.view_context) {
    const response = await fetch(path, {
      credentials: "same-origin", mode: "same-origin", cache: "no-store", redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      headers: { ...(context ? { "X-Atlas-View-Context": context } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {})
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      const error = new Error(result?.error?.message || "Atlas couldn’t complete this request.");
      error.status = response.status;
      error.code = result?.error?.code;
      throw error;
    }
    return result;
  }

  function changedSession(error) {
    if (error.code !== "browser_view_changed") return false;
    clearAccount();
    feedback("", "Your Atlas session changed. Refresh before continuing.", true);
    return true;
  }

  const scopeName = (scope) => {
    if (scope === "user:alex") return "Personal";
    if (scope === "business:alex") return "Business";
    if (scope.startsWith("agent:")) return "Private";
    return scope;
  };
  const spaces = scopes => scopes.map(scopeName).join(" · ") || "No readable spaces";
  function agentName(id) {
    return account.agents.find(a => a.agent_id === id)?.name ||
      (account.notebook?.agent === id ? "Notebook" : "Access unavailable");
  }
  function renderAccess() {
    const { agents, connections } = account;
    $("access-info").textContent = agents.length
      ? "Each agent can read the spaces listed under its name. You choose an agent when you connect an app."
      : "No agents are available yet. Enable a notebook to get started.";
    $("agents").replaceChildren(...agents.map(a => {
      const li = el("li");
      li.append(el("h3", a.name), el("span", spaces(a.scopes), "label"));
      return li;
    }));
    $("sign-out-note").hidden = !connections.length;
    $("no-apps").hidden = !!connections.length;
    $("total").textContent = connections.length;
    $("connections").replaceChildren(...connections.map(c => {
      const li = el("li");
      const heading = el("div", null, "row");
      heading.append(el("h3", c.client), el("span", "Read only", "label"));
      const actions = el("div", null, "actions");
      actions.append(action("Disconnect", () => showPrompt("disconnect", c)));
      li.append(heading, el("p", agentName(c.agent) + " · " + spaces(c.scopes)),
        el("p", "Connected " + when(c.created_at), "muted"),
        el("p", c.last_used_at == null ? "No requests yet" : "Last used " + when(c.last_used_at), "muted"),
        el("p", "Expires " + when(c.expires_at), "muted"), actions);
      return li;
    }));
  }
  function status(entry) {
    if (entry.status === "succeeded")
      return entry.learned ? entry.learned + (entry.learned === 1 ? " fact learned" : " facts learned")
        : "Processed · No facts learned";
    return ({
      queued: "Queued", running: "Processing", retry: "Waiting to retry",
      failed: "Processing failed", skipped: "Skipped · No facts learned"
    })[entry.status] || "Status unavailable";
  }
  function renderNotebook(older) {
    const { notebook, worker, can_share } = account;
    $("worker").hidden = worker === "ready";
    $("worker").textContent = worker === "ready" ? "" : worker === "delayed"
      ? "Processing is delayed. Check back for updates."
      : "Processing is unavailable. New messages cannot be learned right now.";
    $("personal").hidden = !can_share;
    const personal = $("personal").querySelector("input");
    personal.disabled = !can_share;
    if (!can_share) personal.checked = false;
    $("enable").hidden = !!notebook;
    $("writing").hidden = !notebook;
    $("audience").textContent = "";
    $("entries").replaceChildren();
    if (!notebook) return;
    const shared = notebook.sharing === "personal";
    $("audience").textContent = shared ? "Personal space" : "Notebook only";
    $("sharing").textContent = shared
      ? "Agents and apps with Personal access can read what Atlas learns here."
      : "Only this notebook and apps you authorize for it can read what Atlas learns here.";
    $("empty").hidden = !!notebook.entries.length;
    $("more").hidden = !notebook.next_cursor;
    $("older-info").hidden = !older;
    for (const entry of notebook.entries) {
      const li = el("li");
      const meta = el("div", null, "row");
      const edited = entry.revision > 1 ? "Edited " : "";
      meta.append(el("span", edited + when(entry.updated_at), "label"),
        el("span", status(entry), entry.status === "failed" ? "label warning" : "label"));
      const actions = el("div", null, "actions");
      if (entry.status === "failed" && !entry.expired)
        actions.append(action("Retry processing", () => write("retry", { id: entry.id, revision: entry.revision }, "Retry requested.")));
      actions.append(action(entry.expired ? "Replace" : "Correct", () => showPrompt("save", entry)),
        action("Withdraw", () => showPrompt("withdraw", entry)));
      const text = entry.expired
        ? el("p", "The original text expired after 30 days. You can replace or withdraw this entry.", "muted")
        : el("p", entry.text, "message");
      if (!entry.expired && entry.text.length > 320) {
        const details = el("details");
        details.append(el("summary", Array.from(entry.text).slice(0, 140).join("") + "…"), text);
        li.append(meta, details, actions);
      } else li.append(meta, text, actions);
      $("entries").append(li);
    }
  }

  async function readSource(signal) {
    $("citation").hidden = !target;
    $("source").replaceChildren();
    if (!target) return;
    $("source").textContent = "Checking access…";
    let source;
    try {
      source = await request(api + "/source?" + new URLSearchParams(target), signal);
    } catch (error) {
      if (signal.aborted || error.status === 401 || error.code === "browser_view_changed") throw error;
      if (!target) return;
      $("source").textContent = [403, 404].includes(error.status)
        ? "This citation is unavailable or you no longer have access to it."
        : "This citation couldn’t be loaded. Refresh to try again.";
      return;
    }
    if (signal.aborted || !target) return;
    const dl = el("dl");
    const fields = [
      ["Agent", agentName(source.agent)], ["Space", scopeName(source.scope)],
      ["Subject", source.subject], ["Relationship", source.predicate.replaceAll("_", " ")],
      ["Object", source.object], ["Valid from", when(source.valid_from)], ["Recorded", when(source.recorded_at)]
    ];
    for (const [key, value] of fields) dl.append(el("dt", key), el("dd", value));
    const list = el("ul");
    for (const item of source.sources) {
      const speaker = { user: "User", assistant: "Assistant", inter_agent: "Agent" }[item.role] || item.role;
      list.append(el("li", speaker + " · " + when(item.occurred_at)));
    }
    $("source").replaceChildren(dl, el("h3", "Source messages"), list);
    if (!source.sources.length) $("source").append(el("p", "No source details available."));
  }

  function schedule(polls) {
    const pending = account?.notebook?.entries.some(e => ["queued", "running", "retry"].includes(e.status));
    if (!pending || polls <= 0) return;
    timer = setTimeout(() => {
      if (busy || review.open || document.hidden || $("entries").contains(document.activeElement) || $("entries").querySelector("details[open]")) {
        schedule(polls - 1);
      } else {
        refresh("", polls - 1);
      }
    }, 5000);
  }
  async function refresh(notice = "", polls = maxPolls, before = null) {
    const signal = start();
    const initial = !account;
    const background = polls < maxPolls;
    if (!background) feedback(notice);
    try {
      const url = before ? api + "?" + new URLSearchParams({ before }) : api;
      const next = await request(url, signal);
      if (signal.aborted) return;
      if (!next.authenticated) {
        clearAccount();
        if (!initial) feedback("Sign in again to continue.");
        return;
      }
      if (!/^[a-f0-9]{64}$/.test(next.view_context)) throw new Error("Account view unavailable");
      const sameNotebook = account?.view_context === next.view_context && account?.notebook?.agent === next.notebook?.agent;
      if (!sameNotebook) { clearPrompt(); resetNotebook(); }
      // Keep earlier pages only for this reader and notebook. A refresh or write
      // always starts a fresh snapshot to avoid mixing corrected versions.
      const older = !!(before && sameNotebook && next.notebook);
      if (older) next.notebook.entries = [...account.notebook.entries, ...next.notebook.entries];
      account = next;
      $("workspace").textContent = account.workspace;
      $("public").hidden = true;
      $("sign-out").hidden = $("account").hidden = false;
      renderAccess();
      renderNotebook(older);
      setBusy(true);
      await readSource(signal);
      if (signal.aborted) return;
      if (!older) schedule(polls);
    } catch (error) {
      if (signal.aborted || changedSession(error)) return;
      clearAccount();
      if ([401, 403].includes(error.status)) feedback("Sign in again to check your access.");
      else feedback(notice, "Unable to load your Atlas account. Check your connection and try again.", true);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function write(operation, body, notice) {
    if (busy || !account?.view_context) return;
    const signal = start();
    feedback();
    $("review-error").textContent = "";
    message.readOnly = correction.readOnly = true;
    try {
      await request(api + "/" + operation, signal, body);
      if (signal.aborted) return;
      if (operation === "save" && body.revision === 1) {
        draftId = null;
        message.value = "";
        updateCount();
      }
      clearPrompt();
      await refresh(notice);
    } catch (error) {
      if (signal.aborted || changedSession(error)) return;
      if ([401, 403].includes(error.status)) {
        clearAccount();
        feedback("Sign in again to check your access.");
        return;
      }
      const text = error.status === 409
        ? "This item changed. Refresh your account before trying again."
        : error.status ? error.message : "Atlas couldn’t confirm the change. Refresh to check before trying again.";
      if (review.open) $("review-error").textContent = text;
      else feedback("", text);
    } finally {
      message.readOnly = correction.readOnly = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  $("enable").onsubmit = event => {
    event.preventDefault();
    const sharing = new FormData($("enable")).get("sharing");
    if (sharing === "private" || (sharing === "personal" && account.can_share))
      write("enable", { sharing }, "Your notebook is ready.");
  };
  function valid(input) {
    input.setCustomValidity(input.value.trim() ? "" : "Write a message in your own words.");
    return input.reportValidity();
  }
  message.oninput = () => { draftId = null; updateCount(); };
  correction.oninput = () => correction.setCustomValidity("");
  $("compose").onsubmit = event => {
    event.preventDefault();
    if (!valid(message)) return;
    // A lost response must not cause a second entry on the next submit.
    draftId ??= crypto.randomUUID();
    write("save", { id: draftId, text: message.value, revision: 1 }, "Message saved. Check its processing status below.");
  };

  function showPrompt(operation, item) {
    const edit = operation === "save", disconnect = operation === "disconnect";
    prompt = { operation, item };
    $("review-title").textContent = disconnect ? "Disconnect this app?" : edit ? (item.expired ? "Replace message" : "Correct message") : "Withdraw this message?";
    $("review-detail").textContent = disconnect
      ? item.client + " will lose this connection. Information already shared with the app may remain there."
      : edit ? "Atlas will process the revised message." : "Atlas will withdraw this entry and the knowledge supported only by it. This can’t be undone.";
    $("correction-label").hidden = correction.hidden = !edit;
    correction.required = edit;
    correction.value = edit ? item.text : "";
    correction.setCustomValidity("");
    $("accept").textContent = disconnect ? "Disconnect" : edit ? "Save correction" : "Withdraw message";
    review.showModal();
    if (edit) correction.focus();
  }
  $("cancel").onclick = clearPrompt;
  review.oncancel = event => {
    event.preventDefault();
    if (!busy) clearPrompt();
  };
  $("confirm").onsubmit = event => {
    event.preventDefault();
    const { operation, item } = prompt;
    if (operation === "disconnect") write(operation, { id: item.id }, "App disconnected.");
    else if (operation === "withdraw") write(operation, { id: item.id, revision: item.revision }, "Message withdrawn.");
    else if (valid(correction))
      write(operation, { id: item.id, text: correction.value, revision: item.revision + 1 }, "Correction saved.");
  };
  $("more").onclick = () => refresh("", maxPolls, account.notebook.next_cursor);
  $("refresh").onclick = $("retry").onclick = () => refresh();
  $("sign-out").onclick = async () => {
    // A retry also belongs to the session the user chose to sign out of.
    const context = account?.view_context ?? pendingSignOut;
    if (!context) return;
    clearAccount();
    pendingSignOut = context;
    target = null;
    $("citation-login").hidden = true;
    try { sessionStorage.removeItem(returnKey); } catch { /* Storage disabled. */ }
    history.replaceState(null, "", "/connect");
    const signal = start();
    feedback("Signing out…");
    try {
      const result = await request("/auth/logout", signal, {}, context);
      if (signal.aborted) return;
      pendingSignOut = null;
      feedback(result.creator_revocation === "unconfirmed"
        ? "Signed out of Atlas. Creator access revocation could not be confirmed."
        : "Signed out of Atlas.");
    } catch (error) {
      if (signal.aborted || changedSession(error)) return;
      feedback("", "Atlas couldn’t confirm sign-out. Try signing out again.");
      $("sign-out").hidden = false;
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  // A session can change while another tab is active. Revalidate on return
  // even if no entry is waiting for a worker. The server checks each write too.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && account && !busy) refresh();
  });
  window.addEventListener("pagehide", () => { clearAccount(); feedback(); });
  window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
  refresh();
})();
