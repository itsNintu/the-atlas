import {test,expect} from "bun:test";
import {getEncoding} from "js-tiktoken";
import {get_encoding} from "tiktoken";
import {makeTokenCounter} from "../src/memory-tokenizer.ts";

for(const encoding of ["o200k_base","cl100k_base"] as const){
  test(encoding+" long pieces match the pinned JS tables and independent BPE implementation",()=>{
    const js=getEncoding(encoding),reference=get_encoding(encoding),count=makeTokenCounter(encoding);
    const long=["🧊".repeat(2000),"x".repeat(5999)," ".repeat(10000),"0-1.".repeat(900),
      "😀😂🙃🧑‍💻/".repeat(100),"ก".repeat(2000),"数".repeat(1000)];
    let seed=883;
    const alphabet=Array.from("aBACx_1-4 .:🚏🛩กง♪♣中🍓😀▿🔥คДжÆ♻️🙃üaß‹");
    const random=()=>alphabet[(seed=Math.imul(1664525,seed)+1013904223>>>0)%alphabet.length];
    const repeated=["🧊","紫","a"," ",".\n","A_","LAN","😀","\t","'","qX"];
    try{
      for(const piece of long)expect(count(piece)).toBe(reference.encode(piece,[],[]).length);
      for(let i=0;i<96;i++){
        const prefix=Array.from({length:40},random).join("");
        const text=prefix+repeated[i%repeated.length].repeat(130+i)+"<|endoftext|>\n"+prefix;
        expect(count(text)).toBe(js.encode(text,[],[]).length);
      }
      expect(count("💧".repeat(600))).toBe(reference.encode("💧".repeat(600),[],[]).length);
    }finally{reference.free()}
  },20000);
}
