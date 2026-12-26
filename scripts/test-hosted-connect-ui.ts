import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { join } from "node:path";

// Browser-only contract check. Intercept every request and use synthetic data.
// No OAuth exchanges, provider calls, machine credentials or external traffic.
const origin = "https://atlas.test", api = "/auth/connections";
const entryText = "I prefer <em>jasmine</em> tea in the afternoon.";
const agent = { agent_id: "synthetic-agent", name: "Studio", scopes: ["user:alex", "business:alex", "agent:synthetic-agent"] };
const connection = { id: "synthetic-connection", client: "Synthetic chat", agent: agent.agent_id, scopes: ["user:alex"],
  created_at: Date.now(), expires_at: Date.now() + 60000, last_used_at: null };
const source = { id: "memory-synthetic", agent: agent.agent_id, subject: "A synthetic speaker", predicate: "prefers_tea",
  object: "Jasmine", scope: "user:alex", recorded_at: "2026-12-19T06:32:43Z", valid_from: "2026-12-19T05:19:01Z",
  sources: [{ role: "user", occurred_at: "2026-12-19T05:19:01Z" }] };
type Entry = {
  id: string; text: string; revision: number; status: string; learned: number;
  created_at: string; updated_at: string; expired?: boolean;
};
let signedIn = false, canShare = false, sharing = "";
let viewContext = "a".repeat(64);
let connections = [connection], entries: Entry[] = [], worker = "ready";
let denySource = false, failAccount = false, failCorrection = false, holdAccount = false, failLogout = false;
const inFlight = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
const calls: { action: string; body: Record<string, unknown> }[] = [];
const errors: string[] = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.THE_ATLAS_TEST_CHROMIUM });
try {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 940 }, permissions: ["clipboard-read", "clipboard-write"], serviceWorkers: "block"
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (url.origin !== origin || request.headers().authorization) {
      errors.push("Unexpected origin or Authorization header");
      return route.abort();
    }
    if (["/connect", "/connect.js", "/connect.css", "/brand.css", "/brand/creator-labs-white.svg",
      "/brand/SpaceGrotesk-variable.ttf", "/brand/IBMPlexMono-Regular.ttf", "/brand/IBMPlexMono-Medium.ttf"].includes(path)) {
      const file = join(import.meta.dir, "..", "ui", path === "/connect" ? "connect.html" : path.slice(1));
      return route.fulfill({ path: file, headers: { "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" } });
    }
    if (path === "/auth/login" && url.search === "?target=connect") {
      signedIn = true;
      return route.fulfill({ contentType: "text/html", body: '<a href="/connect">Return from synthetic login</a>' });
    }
    if (path === "/auth/logout" || path === api || path.startsWith(api + "/")) {
      const context = request.headers()["x-atlas-view-context"];
      if (!context && (request.method() === "POST" || path.endsWith("/source") || url.searchParams.has("before")))
        errors.push("Missing Atlas view context");
      if (context && context !== viewContext)
        return json({ error: { code: "browser_view_changed", message: "Changed" } }, 403);
    }
    if (request.method() === "GET" && path === api) {
      if (holdAccount) {
        inFlight.resolve();
        await release.promise;
        return json({ authenticated: true, view_context: viewContext, workspace: "Stale response", agents: [agent], connections: [], notebook: null, worker: "ready" });
      }
      if (failAccount) return json({ error: { code: "unauthorized", message: "Denied" } }, 401);
      if (!signedIn) return json({ authenticated: false });
      const before = url.searchParams.get("before");
      // Keep the requested page deliberately small to exercise the same cursor flow.
      const start = before ? entries.findIndex(e => e.id === before) + 1 : 0;
      const slice = entries.slice(start, start + 2);
      return json({ authenticated: true, view_context: viewContext, workspace: "Synthetic workspace", agents: [agent], connections,
        can_share: canShare, worker, notebook: sharing ? {
          agent: "notebook-synthetic", sharing, entries: slice,
          next_cursor: start + slice.length < entries.length ? slice.at(-1)?.id : null
        } : null });
    }
    if (request.method() === "GET" && path === api + "/source" && signedIn &&
        url.searchParams.get("id") === source.id && url.searchParams.get("agent") === source.agent) {
      return denySource ? json({ error: { code: "not_found", message: "Unavailable" } }, 404) : json(source);
    }
    if (request.method() === "POST" && signedIn && request.headers()["content-type"] === "application/json") {
      if (path === "/auth/logout" && failLogout) return route.abort();
      const action = path.split("/").at(-1)!, body = request.postDataJSON();
      calls.push({ action, body });
      if (path === api + "/enable") sharing = body.sharing;
      else if (path === api + "/save") {
        if (failCorrection) return json({ error: { code: "conflict", message: "Refresh required" } }, 409);
        const now = new Date().toISOString();
        entries = [{ ...body, created_at: now, updated_at: now, status: "queued", learned: 0 }, ...entries.filter(e => e.id !== body.id)];
      } else if (path === api + "/withdraw") entries = entries.filter(e => e.id !== body.id);
      else if (path === api + "/retry") entries.find(e => e.id === body.id)!.status = "queued";
      else if (path === api + "/disconnect") connections = connections.filter(c => c.id !== body.id);
      else if (path === "/auth/logout") signedIn = false;
      else { errors.push("Unexpected write"); return route.abort(); }
      return json({ ok: true });
    }
    errors.push("Unexpected request " + path);
    return route.abort();
  });
  async function layout(name: string, width = 1366) {
    await page.setViewportSize({ width, height: width > 800 ? 940 : 844 });
    await page.evaluate(() => document.fonts.ready.then(() => null));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
    if (process.env.THE_ATLAS_TEST_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.THE_ATLAS_TEST_SCREENSHOTS, "hosted-" + name + ".png"), fullPage: true });
  }
  const byId = (id: string) => page.locator("#" + id);
  const entriesUI = byId("entries");
  const action = (name: string) => entriesUI.getByRole("button", { name, exact: true });
  const open = origin + "/connect";
  await page.goto(open);
  await expect(byId("login")).toHaveAttribute("href", "/auth/login?target=connect");
  await expect(byId("chatgpt")).toBeVisible();
  await expect(byId("account")).toBeHidden();
  await byId("copy").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "https://atlas.creator.gg/mcp");
  await layout("public");
  await page.getByRole("radio", { name: "ChatGPT" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(byId("claude")).toBeVisible();
  await expect(byId("chatgpt")).toBeHidden();
  await layout("public-compact", 320);
  await page.goto(open + "?source=" + source.id + "&agent=" + agent.agent_id);
  await expect(byId("citation-login")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(source.subject);
  await byId("login").click();
  await page.getByText("Return from synthetic login").click();
  await expect(byId("source")).toContainText(source.subject);
  await expect(byId("source")).toContainText("prefers tea");
  await expect(byId("agents")).toContainText("Personal · Business · Private");
  await expect(byId("connections")).toContainText(connection.client);
  await expect(byId("sign-out-note")).toBeVisible();
  await expect(byId("notebook")).toContainText("Original message text expires after 30 days");
  await expect(byId("personal")).toBeHidden();
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  await byId("enable").getByRole("button").click();
  assert.equal(calls.length, 0);
  await layout("citation-compact", 320);
  await layout("citation");
  denySource = true;
  canShare = true;
  await byId("refresh").click();
  await expect(byId("source")).toContainText("unavailable");
  await expect(page.locator("body")).not.toContainText(source.subject);
  await byId("close-citation").click();
  await expect(byId("source")).toBeEmpty();
  await byId("personal").click();
  await byId("enable").getByRole("button").click();
  await expect(byId("audience")).toHaveText("Personal space");
  assert.deepEqual(calls.at(-1), { action: "enable", body: { sharing: "personal" } });
  await byId("compose").getByRole("button").click();
  assert.equal(calls.length, 1);
  await byId("message").fill(entryText);
  await byId("compose").getByRole("button").click();
  await expect(entriesUI).toContainText(entryText);
  await expect(entriesUI.locator("em")).toHaveCount(0);
  await expect(entriesUI).toContainText("Queued");
  const id = entries[0].id;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(calls.at(-1), { action: "save", body: { text: entryText, revision: 1, id } });
  entries[0].status = "succeeded"; entries[0].learned = 1;
  await byId("message").fill("An unsent draft");
  await expect(entriesUI).toContainText("1 fact learned", { timeout: 10000 });
  await expect(byId("message")).toHaveValue("An unsent draft");
  await layout("notebook", 1366);
  await layout("notebook-tablet", 800);
  await layout("notebook-phone", 390);
  await action("Correct").click();
  await expect(byId("correction")).toHaveValue(entryText);
  await byId("correction").fill("I prefer green tea.");
  await layout("correction", 320);
  failCorrection = true;
  await byId("accept").click();
  await expect(byId("review-error")).toContainText("changed");
  await expect(byId("correction")).toHaveValue("I prefer green tea.");
  failCorrection = false;
  await byId("accept").click();
  await expect(entriesUI).toContainText("I prefer green tea.");
  assert.deepEqual(calls.at(-1), { action: "save", body: { text: "I prefer green tea.", revision: 2, id } });
  entries[0].status = "failed";
  worker = "delayed";
  entries.push({ ...entries[0], id: "second", status: "skipped" },
    { ...entries[0], id: "last", text: "", expired: true });
  await byId("refresh").click();
  await expect(byId("worker")).toContainText("delayed");
  await byId("more").click();
  await expect(entriesUI).toContainText("expired after 30 days");
  await expect(entriesUI.locator("li")).toHaveCount(3);
  await action("Replace").click();
  await expect(byId("correction")).toHaveValue("");
  await page.keyboard.press("Escape");
  await action("Retry processing").click();
  await expect(entriesUI).toContainText("Queued");
  assert.deepEqual(calls.at(-1), { action: "retry", body: { id, revision: 2 } });
  await action("Withdraw").first().click();
  await byId("cancel").click();
  await expect(entriesUI).toContainText("I prefer green tea.");
  await action("Withdraw").first().click();
  await byId("accept").click();
  await expect(entriesUI.locator("li").first()).toContainText("Skipped");
  assert.deepEqual(calls.at(-1), { action: "withdraw", body: { id, revision: 2 } });
  await byId("connections").getByRole("button").click();
  await byId("accept").click();
  await expect(byId("no-apps")).toBeVisible();
  await expect(byId("sign-out-note")).toBeHidden();
  assert.deepEqual(calls.at(-1), { action: "disconnect", body: { id: connection.id } });
  failAccount = true;
  await byId("refresh").click();
  await expect(byId("login")).toBeVisible();
  await expect(entriesUI).toBeEmpty();
  await expect(byId("message")).toHaveValue("");
  await expect(page.locator("body")).not.toContainText("Synthetic workspace");
  failAccount = false; canShare = false; sharing = ""; worker = "unavailable";
  await page.goto(open);
  await expect(byId("worker")).toContainText("unavailable");
  await page.getByRole("radio", { name: /Notebook only/ }).check();
  await byId("enable").getByRole("button").click();
  await expect(byId("audience")).toHaveText("Notebook only");
  assert.deepEqual(calls.at(-1), { action: "enable", body: { sharing: "private" } });
  const beforeSwitch = calls.length;
  await byId("message").fill("Private draft for this session");
  viewContext = "b".repeat(64);
  await byId("compose").getByRole("button").click();
  await expect(byId("error")).toContainText("session changed");
  await expect(entriesUI).toBeEmpty();
  await expect(byId("message")).toHaveValue("");
  assert.equal(calls.length, beforeSwitch);
  await byId("retry").click();
  await expect(byId("workspace")).toHaveText("Synthetic workspace");
  await byId("message").fill("Another private draft");
  await action("Correct").first().click();
  await byId("correction").fill("Private correction");
  const tabReturn = () => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
  await tabReturn();
  await expect(byId("account")).toHaveAttribute("aria-busy", "false");
  await expect(byId("correction")).toHaveValue("Private correction");
  await expect(byId("message")).toHaveValue("Another private draft");
  viewContext = "c".repeat(64);
  await tabReturn();
  await expect(byId("error")).toContainText("session changed");
  await expect(byId("review")).toBeHidden();
  await expect(byId("correction")).toHaveValue("");
  await expect(byId("message")).toHaveValue("");
  await expect(entriesUI).toBeEmpty();
  await byId("retry").click();
  await expect(byId("workspace")).toHaveText("Synthetic workspace");
  await byId("message").fill("Draft before navigation");
  await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); });
  await expect(byId("message")).toHaveValue("");
  await expect(entriesUI).toBeEmpty();
  viewContext = "d".repeat(64);
  await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
  await expect(byId("workspace")).toHaveText("Synthetic workspace");
  await expect(byId("message")).toHaveValue("");
  assert.equal(calls.length, beforeSwitch);
  failLogout = true;
  await byId("sign-out").click();
  await expect(byId("error")).toContainText("Try signing out again");
  failLogout = false;
  viewContext = "e".repeat(64);
  await byId("sign-out").click();
  await expect(byId("error")).toContainText("session changed");
  assert.equal(calls.length, beforeSwitch);
  await byId("retry").click();
  await expect(byId("workspace")).toHaveText("Synthetic workspace");
  holdAccount = true;
  await byId("refresh").click();
  await inFlight.promise;
  try {
    await byId("sign-out").click();
    await expect(byId("notice")).toContainText("Signed out of Atlas");
  } finally { release.resolve(); }
  await page.waitForLoadState("networkidle");
  await expect(page.locator("body")).not.toContainText("Stale response");
  await expect(byId("login")).toBeVisible();
  await expect(entriesUI).toBeEmpty();
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, ""]);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, synthetic: true, chromium: browser.version(),
    checks: ["app guides and clipboard", "consent", "citation and access loss", "notebook lifecycle and retry",
      "older and expired entries", "disconnect", "session changes and restored tabs", "sign-out during refresh", "narrow, tablet and desktop layouts"] }));
} finally {
  await browser.close();
}
