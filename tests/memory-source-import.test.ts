import {expect,test} from "bun:test";
import {join} from "node:path";

// Loading the service first would conceal a cycle when a tool imports
// the history reader directly. Exercise a fresh module graph each time.
test("the history reader can initialize the source and delivery checks on its own",()=>{
  const child=Bun.spawnSync([process.execPath,"--no-env-file","--no-install","-e",`
    import {availableSourceSQL} from "./src/memory-truth.ts";
    import {originColumns} from "./src/recall-hydration.ts";
    if (!originColumns.includes(availableSourceSQL("e.id"))) process.exit(1);
  `],{cwd:join(import.meta.dir,"..")});
  expect(child.exitCode,child.stderr.toString()).toBe(0);
});
