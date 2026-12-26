// Manual release check for the public, signed-out product. No browser profile,
// account, machine clipboard, OAuth handoff or external navigation is needed.
import { chromium, expect, type Browser, type Request } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const site = "https://atlas.creator.gg";
const allowed = new Map(Object.entries({
  "/connect": "document", "/brain": "document",
  "/auth/connections": "fetch", "/auth/session": "fetch",
  "/connect.js": "script", "/brain.js": "script",
  "/brand.css": "stylesheet", "/brain.css": "stylesheet", "/connect.css": "stylesheet",
  "/brand/creator-labs-white.svg": "image", "/brand/SpaceGrotesk-variable.ttf": "font",
  "/brand/IBMPlexMono-Regular.ttf": "font", "/brand/IBMPlexMono-Medium.ttf": "font",
}));
const issues = new Set<string>(), checked: number[] = [];
let stage = "launch", width = 0, blockedInline = 0;

// Keep Chromium offline. Relay only exact GETs, never forwarding credentials,
// response cookies or redirects. Browser headers matter for CDN transformations.
async function get(path: string, userAgent: string, request?: Request) {
  const headers = new Headers({ "user-agent": userAgent, accept: "text/html", "sec-fetch-dest": "document" });
  if (request) {
    const incoming = await request.allHeaders();
    assert(!incoming.authorization && !incoming.cookie && !incoming["proxy-authorization"]);
    for (const name of ["accept", "accept-language", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site",
      "sec-fetch-user", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform"]) {
      if (incoming[name]) headers.set(name, incoming[name]);
    }
  }
  const response = await fetch(site + path, { headers, credentials: "omit", redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert(response.status === (path === "/" ? 302 : 200));
  assert(response.headers.get("cache-control")?.includes("no-store"));
  return response;
}

async function check(browser: Browser, height: number) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 500,
    hasTouch: width < 500, offline: true, serviceWorkers: "block", acceptDownloads: false });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const sessions: string[] = [];
    const cdp = await context.newCDPSession(page);
    cdp.on("Debugger.scriptParsed", ({ url }) => {
      // Inline scripts are reported under their document URL. Playwright's
      // own evaluations have no URL and are outside the deployed bundle.
      if (url && url !== site + "/connect.js" && url !== site + "/brain.js") issues.add("unexpected script executed");
    });
    await cdp.send("Debugger.enable");
    page.on("pageerror", () => issues.add("page error"));
    page.on("worker", () => issues.add("unexpected worker"));
    context.on("requestfailed", () => issues.add("failed or blocked request"));
    context.on("page", () => issues.add("unexpected window"));
    await context.routeWebSocket("**/*", socket => { issues.add("unexpected socket"); return socket.close(); });
    await context.route("**/*", async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      const kind = allowed.get(path);
      if (request.method() !== "GET" || request.url() !== site + path || kind !== request.resourceType()) {
        issues.add(path.startsWith("/cdn-cgi/zaraz") ? "Zaraz request" : "unexpected request");
        return route.abort();
      }
      try {
        const response = await get(path, userAgent, request), headers = response.headers;
        const body = Buffer.from(await response.arrayBuffer());
        if (kind === "fetch") {
          assert.deepEqual(JSON.parse(body.toString()), { authenticated: false });
          sessions.push(path);
        }
        if (kind === "script") assert(body.equals(readFileSync(new URL("../ui" + path, import.meta.url))));
        if (kind === "document") {
          // Both the header and meta can receive a nonce on the general
          // script directive. Never accept one on script-src-elem.
          const csp = headers.get("content-security-policy")?.replace(/((?:script|style)-src 'self') 'nonce-[A-Za-z0-9+/_=-]+'/g, "$1");
          if (csp !== "default-src 'self'; script-src 'self'; script-src-elem 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
            issues.add("unexpected CSP");
          if (!headers.get("cache-control")?.includes("no-transform")) issues.add("missing no-transform");
        }
        const kept = ["content-type", "cache-control", "content-security-policy", "referrer-policy", "x-content-type-options"];
        await route.fulfill({ body, headers: Object.fromEntries(kept.filter(name => headers.has(name)).map(name => [name, headers.get(name)!])) });
      } catch {
        issues.add("public GET or asset verification failed");
        await route.abort().catch(() => {});
      }
    });
    await page.addInitScript(() => {
      let blocked = 0, other = 0, copied = "";
      document.addEventListener("securitypolicyviolation", event => {
        if (event.isTrusted && event.disposition === "enforce" && event.effectiveDirective === "script-src-elem" &&
          event.blockedURI === "inline") blocked++;
        else other++;
      });
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => { copied = text; } } });
      Object.defineProperty(window, "atlasCheck", { value: () => ({ blocked, other, copied }) });
    });

    async function screen(path: "/connect" | "/brain") {
      await expect(page).toHaveURL(site + path);
      await page.waitForLoadState("networkidle");
      assert.equal(sessions.shift(), path === "/connect" ? "/auth/connections" : "/auth/session");
      const result = await page.evaluate(async expected => {
        await document.fonts.ready;
        const { blocked, other } = window.atlasCheck();
        const scripts = Array.from(document.scripts);
        const inline = scripts.filter(script => !script.src).length;
        const meta = document.head.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy" i]');
        const valid = !!meta && /^script-src-elem 'self'; script-src 'self'(?: 'nonce-[A-Za-z0-9+/_=-]+')?$/.test(meta.content)
          && !other && !("zaraz" in window || "zarazData" in window)
          && scripts.every(script => meta.compareDocumentPosition(script) & Node.DOCUMENT_POSITION_FOLLOWING)
          && scripts.filter(script => script.src === expected).length === 1
          // The response and meta policies can each report an enforced block.
          && scripts.length === inline + 1 && blocked >= inline && blocked <= 2 * inline;
        return { valid, inline, width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth };
      }, site + path + ".js");
      if (!result.valid) issues.add("unexpected scripts or CSP violations");
      if (result.overflow || result.width !== width) issues.add("layout or viewport mismatch");
      assert(!sessions.length && !issues.size);
      blockedInline += result.inline;
    }

    async function follow(name: string, path: "/connect" | "/brain") {
      const link = page.getByRole("link", { name, exact: true });
      await expect(link).toHaveAttribute("href", path);
      await link.click();
      await screen(path);
    }

    stage = "homepage redirect";
    const home = await get("/", userAgent);
    assert(new URL(home.headers.get("location") ?? "", site).href === site + "/connect");
    stage = "public connections, CSP and layout";
    await page.goto(site + "/connect");
    await screen("/connect");
    await expect(page.locator("#public")).toBeVisible();
    await expect(page.locator("#account")).toBeHidden();
    await expect(page.locator("#login")).toBeVisible();
    await expect(page.locator("#login")).toHaveAttribute("href", "/auth/login?target=connect");
    await expect(page.locator("#endpoint")).toHaveText(site + "/mcp");
    stage = "app guides and copy";
    await expect(page.locator("#chatgpt")).toBeVisible();
    for (const app of ["claude", "chatgpt"]) {
      await page.locator('[name="app"][value="' + app + '"] + span').click();
      await expect(page.locator("#" + app)).toBeVisible();
      await expect(page.locator(app === "claude" ? "#chatgpt" : "#claude")).toBeHidden();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.locator("#copy").click();
    await expect(page.locator("#copied")).toHaveText("Server URL copied.");
    assert.equal(await page.evaluate(() => window.atlasCheck().copied), site + "/mcp");
    stage = "signed-out graph, CSP and layout";
    await follow("Knowledge graph", "/brain");
    await expect(page.locator("#creator-login")).toBeVisible();
    await expect(page.locator("#creator-login")).toHaveAttribute("href", "/auth/login");
    await expect(page.locator("#workspace")).toBeHidden();
    stage = "return to connections";
    await follow("Connect apps", "/connect");
    await expect(page.locator("#public")).toBeVisible();
    await expect(page.locator("#account")).toBeHidden();
    assert(!(await context.cookies()).length);
  } finally {
    await context.close();
  }
}

declare global {
  interface Window { atlasCheck(): { blocked: number; other: number; copied: string } }
}

try {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.THE_ATLAS_TEST_CHROMIUM });
  try {
    for (const [w, h] of [[1440, 1024], [390, 844], [320, 650]]) {
      width = w;
      await check(browser, h);
      assert(!issues.size);
      checked.push(w);
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify({ ok: true, signed_in: false, widths: checked, blockedInline }));
} catch {
  // Never echo Playwright errors, URLs, browser logs, headers or response content.
  console.error(JSON.stringify({ ok: false, stage, width, issues: [...issues] }));
  process.exitCode = 1;
}
