import {fit} from "../companion-logistic.ts";
import {readFeatures} from "../../plugins/atlas-memory/scripts/read-features.ts";
import {unquotedSpeech} from "../../plugins/atlas-memory/scripts/visibility.ts";

const samples:[number,string][]=[];
async function data(file:string,digest:string) {
  const text=await Bun.file(import.meta.dir+"/"+file).text();
  if (Bun.SHA256.hash(text,"hex")!==digest) throw Error("Check "+file);
  return text.trimEnd().split("\n").map(row=>row.split("\t"));
}
for (const [key,text] of await data("intent.tsv","26f8bcd9cc1ed8f702236124bfdaefbbd33d6812d57f307e9b09779147cb71cb")) {
  if (!["omit","other"].includes(key)) throw Error("unexpected label");
  samples.push([+(key==="omit"),text]);
}
for (const [key,text] of await data("../companion-style-model/synthetic.tsv","0555c12a11e6c14b664fd8c40c2b5683600a63c3592fe500e28d8fa562ef10d0"))
  if (key!=="boundary") samples.push([0,text.replaceAll("\\n","\n")]);

const entries=samples.map(([label,s])=>({label,features:readFeatures(unquotedSpeech(s))}));
const freq=new Map<string,number>();
for (const row of entries) for (const w of row.features) freq.set(w,1+(freq.get(w)??0));
const keys=[...freq.keys()].filter(w=>freq.get(w)!>=2);
const index=new Map(keys.map((k,i)=>[k,i+1]));
const scale=(w:string)=>w.includes("~") ? 0.24 : w.includes(" ") ? 0.45 : w[0]==="@" ? 0.75 : 0.9;
const rows=entries.map(row=>{
  const ids=[0], values=[1];
  for(const w of row.features) {
    const k=index.get(w);
    if (k) {ids.push(k);values.push(scale(w));}
  }
  const factor=1/Math.sqrt(10+values.reduce((s,v)=>s+v*v,0));
  return {label:row.label,index:ids,values:values.map(v=>v*factor)};
});
const weights=fit(rows,{width:keys.length+1,labels:2,epochs:65,step:.9,penalty:.007,seed:421,average:8});
const contrast=(i:number)=>(weights[i*2+1]-weights[i*2])/8;
const coefficients=Object.fromEntries(keys.flatMap((w,i)=>{
  const v=Math.round(contrast(i+1)*scale(w)*1000);
  return v?[[w,v]]:[];
}));
const output="// Generated from synthetic English, see scripts/companion-read-scope.\n"+
  "export const intercept="+Math.round(contrast(0)*1000)+";\n"+
  "export const weights=new Map<string,number>(Object.entries("+JSON.stringify(coefficients)+"));\n";
if (Bun.argv[2]==="--check") {
  if (await Bun.file(import.meta.dir+"/../../plugins/atlas-memory/scripts/read-weights.ts").text()!==output) throw Error("Read model differs");
} else if (Bun.argv[2]==="--emit") process.stdout.write(output);
else throw Error("Use --check or --emit");
