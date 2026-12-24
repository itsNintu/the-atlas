import {test,expect} from 'bun:test';
import {join} from 'node:path';
const cwd=join(import.meta.dir,'..');
async function run(code:string,encoding='o200k_base'){
 const p=Bun.spawn([process.execPath,'-e',code],{cwd,env:{...process.env,THE_ATLAS_TOKEN_ENCODING:encoding},stdout:'pipe',stderr:'pipe'});
 const [out,err,exit]=await Promise.all([new Response(p.stdout).text(),new Response(p.stderr).text(),p.exited]);
 expect({exit,err}).toEqual({exit:0,err:''});return JSON.parse(out);
}
test('Worker import defers BPE construction; first token count constructs only once',async()=>{
 const result=await run(`import {mock} from 'bun:test';let calls=0;mock.module('./src/memory-tokenizer.ts',()=>({makeTokenCounter:()=>{calls++;return s=>Array.from(s).length}}));const {memoryTokens}=await import('./src/memory.ts');const atImport=calls;const first=memoryTokens('abc'),second=memoryTokens('xy');console.log(JSON.stringify({atImport,calls,first,second}));`);
 expect(result).toEqual({atImport:0,calls:1,first:3,second:2});
});
test('Lazy tokenizer preserves exact configured BPE counts including Unicode and special-looking text',async()=>{
 for(const encoding of ['o200k_base','cl100k_base']){
  const result=await run(`import {getEncoding} from 'js-tiktoken';const {memoryTokens}=await import('./src/memory.ts');const e=getEncoding('${encoding}');const samples=['','Durable knowledge, source-linked.','Alex → knows → Nona','Tiếng Việt 日本語 🧪','<|endoftext|>','<|fim_prefix|> <|endofprompt|>','aaa'.repeat(25),'tôi'.repeat(12),'abcabcabaabc','𝕩🧑‍🚀é','A'+String.fromCharCode(0xd800,0,0xdc00)+'B'];console.log(JSON.stringify(samples.map(s=>({actual:memoryTokens(s),expected:e.encode(s,[],[]).length}))));`,encoding);
  for(const pair of result)expect(pair.actual).toBe(pair.expected);
 }
});

test("count-only BPE matches the package under byte boundaries, repeated merges and malformed input",async()=>{
  const {makeTokenCounter}=await import("../src/memory-tokenizer.ts");
  const {getEncoding}=await import("js-tiktoken");
  const fragments=[" ", "a", "b", "å", "\u0301", "'", "Ġ", "\x00", "\n", "\r\n", "\ud800", "\udfff", "🪴", "ร", "汉", "👩‍⚕️", "<|endoftext|>"];
  let state=0x71dc;
  const draw=(n:number)=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  for(const encoding of ["cl100k_base","o200k_base"] as const) {
    const count=makeTokenCounter(encoding);
    const reference=getEncoding(encoding);
    for(let i=0;i<640;i++) {
      const sample=Array.from({length:1+draw(30)},()=>
        i%3===0 ? String.fromCharCode(draw(65536)) : fragments[draw(i%3===1 ? 3 : fragments.length)]).join("");
      expect(count(sample),encoding+" "+JSON.stringify(sample)).toBe(reference.encode(sample,[],[]).length);
    }
  }
});
