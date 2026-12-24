import {expect,test} from "bun:test";
import {join} from "node:path";

for (const directory of ["companion-read-scope","companion-time-model"]) {
  test("published "+directory+" coefficients reproduce from the synthetic examples", async () => {
    const check=Bun.spawn([process.execPath, "--no-env-file",
      join(import.meta.dir,"../scripts",directory,"train.ts"), "--check"],
      {stderr:"pipe",stdout:"ignore"});
    const message=await new Response(check.stderr).text();
    expect(await check.exited,message).toBe(0);
  },15_000);
}
