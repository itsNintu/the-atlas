#!/usr/bin/env bun
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { lab, first, second, at, script } from "../tests/connect-lab.ts";

const f=await lab();
const browser=await chromium.launch({headless:true,executablePath:process.env.THE_ATLAS_TEST_CHROMIUM});
const checks:string[]=[];
try{
  const a=await f.bind("hermes"), b=await f.bind("paradev"), c=await f.bind("claude-code");
  const input={session:"profile",source:"tea",producer:"owner_input" as const,visibility:"shared" as const,text:first,occurred_at:at};
  a.client.capture(input);await a.client.box.flush();await f.drain();
  b.client.capture({...input,text:second,source:"brand"});await b.client.box.flush();
  async function op(cmd:string,args:string[],stdin?:any){
    const r=await b.run([process.execPath,join(script,"connect.ts"),cmd,b.file,b.state,...args],stdin??"");
    assert.equal(r.code,0);
    return JSON.parse(r.out);
  }
  const preview=(id:string)=>op("why",[id]);
  const args=(p:any)=>[p.memory_id,p.scope,p.proof_sha256];
  const auth=(actions:string[])=>f.call("POST","/v1/memory/grants",{principal_id:b.binding.principal_id,scope:"user:alex",actions});
  const ctx=await browser.newContext({viewport:{width:1380,height:940},permissions:["clipboard-write","clipboard-read"]});
  const page=await ctx.newPage(),errors:string[]=[],routes:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await ctx.route("**/*",r=>{
    const u=new URL(r.request().url());
    if(u.origin!==f.url)return r.abort();
    if(u.pathname.startsWith("/v1/"))routes.push(u.pathname);
    return r.continue();
  });
  const navigate=async()=>{
    await page.goto(f.url+"/brain");
    await page.locator("#machine-connection summary").click();
    await expect(page.locator("#machine-connection a")).toHaveAttribute("href","/inspector");
    await page.locator("#agent").fill(b.c.agent_id);
    await page.locator("#token").fill(b.c.token);
    await page.locator("#login button").click();
    await expect(page.locator("#workspace")).toBeVisible();
    await expect(page.locator("#token")).toHaveValue("");
  };
  const refresh=async()=>{
    await Promise.all([page.waitForResponse(r=>r.url()===f.url+"/v1/memory/graph"),page.locator("#refresh").click()]);
  };
  const shot=async(name:string)=>{
    const file=process.env.THE_ATLAS_TEST_SCREENSHOTS;
    if(file)await page.screenshot({path:join(file,"connector-"+name+".png")});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  await navigate();
  await page.locator(".snapshot-info > summary").click();
  await expect(page.locator("#connector-state")).toContainText("paradev");
  await expect(page.locator("#processing")).toContainText("1 awaiting / processing");
  await expect(page.locator("#connection-guide a")).toHaveAttribute("href","/connect");
  await expect(page.locator("#machine-guide")).toContainText("doctor");
  await page.locator("#relations .relation").filter({hasText:"bergamot"}).click();
  const detail=page.locator("#detail"),review=detail.locator(".review");
  await expect(detail).toContainText("hermes");
  await expect(detail).toContainText("Revision 1");
  await expect(detail).toContainText("alex");
  const mid=f.store.one("SELECT id FROM memories").id;
  await review.locator("summary").click();
  await expect(review.locator("code")).toContainText(mid);
  await review.getByRole("button",{name:"Copy review command"}).click();
  const command=await page.evaluate(()=>navigator.clipboard.readText());
  assert.equal(command,'bun run connect why "$ATLAS_FILE" "$ATLAS_STATE" '+mid);
  await page.locator("#explorer").scrollIntoViewIfNeeded();
  await shot("desktop");
  await page.locator(".snapshot-info").scrollIntoViewIfNeeded();
  await shot("processing");
  await page.setViewportSize({width:390,height:844});
  await detail.locator(".review").scrollIntoViewIfNeeded();
  await shot("mobile");
  await page.locator("#close-detail").click();
  await page.setViewportSize({width:1380,height:940});
  checks.push("attributed review command","scoped queue","desktop and mobile");
  const before=await preview(mid);
  const changed=await op("correct",args(before),{change:"correction",statement:"I prefer lavender tea for breakfast.",object:"lavender tea"});
  await f.drain();f.restart();
  await refresh();
  await expect(page.locator("#relations")).toContainText("lavender");
  await expect(detail).not.toContainText("bergamot");
  await page.locator("#relations .relation").filter({hasText:"lavender"}).click();
  await expect(detail).toContainText("Owner correction");
  await expect(page.locator("#connector-state")).toContainText("2 completed");
  const next=await preview(changed.memory_id);
  await op("forget",args(next));await refresh();
  await expect(page.locator("#relations")).not.toContainText("lavender");
  await expect(detail).not.toContainText("lavender");
  checks.push("CLI correction across restart","withdrawal in browser");
  await page.locator("#relations .relation").filter({hasText:"juniper"}).click();
  await expect(detail).toContainText("juniper");
  assert.equal((await auth([])).status,200);await refresh();
  await expect(page.locator("#error")).toContainText("memory_grant_required");
  await expect(detail).not.toContainText("juniper");
  await expect(page.locator("#connector-state")).toBeEmpty();
  assert(!(await page.locator("#workspace").textContent())?.includes("juniper"));
  await navigate();
  await expect(page.locator("#relations .relation")).toHaveCount(0);
  await expect(page.locator("#processing")).toContainText("0 awaiting / processing");
  assert.equal((await c.client.recall({session:"check",turn:"1",query:"Which tea for breakfast?"})).count,0);
  await page.locator("#disconnect").click();
  assert(!(await page.content()).includes(b.c.token));
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,""]);
  assert.deepEqual([...new Set(routes)],["/v1/memory/graph"]);
  assert.deepEqual(errors,[]);
  checks.push("revocation clears detail and counts","no browser writes or token persistence");
  console.log(JSON.stringify({ok:true,chromium:browser.version(),checks,synthetic:true,requests:routes.length}));
}finally{await browser.close();f.close()}
