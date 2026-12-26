// Reconstruct the fixed reply-style model from the bundled synthetic examples.
// Only pinned synthetic files can be embedded. Training never changes a source file.
import {fit as logisticFit} from "../companion-logistic.ts";
import assert from "node:assert/strict";
import { styleEncoder, styleFeatures, styleLabels, styleWords, styleDictionary,
  wordColumns, encoderColumns, type Columns } from "../../src/companion-semantic.ts";

type Label = typeof styleLabels[number];
type Example = { label: Label; query: string };
const inputs = {
  "synthetic.tsv": "0555c12a11e6c14b664fd8c40c2b5683600a63c3592fe500e28d8fa562ef10d0",
  "register.tsv": "beb03059aa548e7e2e750adc47848e180ca1236d4f7d9adb36e3d2058de46202",
  "scenes.tsv": "cb816a9e78e4211cc435b881b1d03a0dfd8365da1a716667833e4dd2b434d023",
  "notes.tsv": "ac8635da559aefc8dc28664798f2e5916c0b156f87b4ac94d745ac0e8c1dfbab",
  "hospitality.tsv": "63346f29aa8b84c33b396501fc2b85b3fd0c22a2614bbbaa7473b5a1eab45a2d",
  "bolster.tsv": "e8d691277ec9bb6a54cb17d7d6f1765c8795480f085e46c00e69d808d8eddfbc",
  "horizon.tsv": "dcecd6cd8877fc47ed390a9382914a075e8b44d86a2473d98d2fe65d0c08477e",
  "shifts.tsv": "a9517e037df70c97ba533749c1fa746b0c8fba47078df615016775e3fa367723",
  "passing.tsv": "cd7c1beb1059a9583f0232d7e52a738d2391eae3ee1287aff6d1c57f41bb7bff",
  "quiet-controls.tsv": "f5168205db84a96d393316249d63bcee7ac28dbab208b0887464937fa8fd9f5d",
};

function digest(text: string) {
  return new Bun.CryptoHasher("sha256").update(text).digest("hex");
}

export async function examples(name: keyof typeof inputs) {
  assert(Object.hasOwn(inputs, name), "Expected a bundled synthetic input");
  const text = (await Bun.file(import.meta.dir + "/" + name).text()).replaceAll("\r\n", "\n");
  assert.equal(digest(text), inputs[name], "Bundled synthetic input changed");
  return text.trimEnd().split("\n").map((line, i): Example => {
    const [key, raw, extra] = line.split("\t");
    const label = styleLabels.find(value => value === key);
    assert(label && raw && extra === undefined, "Invalid example on line " + (i + 1));
    return { label, query: raw.replaceAll("\\n", "\n") };
  });
}

const protocol = "atlas-inference-v1";
const dimensions = 384;

function unitVector(row: unknown): row is number[] {
  return Array.isArray(row) && row.length === dimensions && row.every(Number.isFinite) &&
    Math.abs(row.reduce((sum, value) => sum + value * value, 0) - 1) <= 0.001;
}

async function encodeBatch(texts: string[], offset: number): Promise<number[][]> {
  const request_id = "style-" + offset;
  const body = JSON.stringify({ protocol, operation: "embed", request_id, input: { model: styleEncoder, texts } });
  const response = await fetch("http://127.0.0.1:8789/embed", {
    method: "POST", redirect: "error", credentials: "omit", verbose: false,
    headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error("Local embedding service returned HTTP " + response.status);
  }
  const data: any = await response.json().catch(() => null);
  const rows = data?.output?.vectors;
  if (data?.protocol !== protocol || data.request_id !== request_id || data.output?.model !== styleEncoder ||
      !Array.isArray(rows) || rows.length !== texts.length || !rows.every(unitVector))
    throw Error("Invalid local embedding response");
  return rows;
}

// Use batches of 12 in stable order when fitting. Control probes mirror
// one request at a time. Neither path accepts caller-supplied utterances.
export async function encodedExamples(name: keyof typeof inputs, stride = 1) {
  const rows = (await examples(name)).filter((_, i) => i % stride === 0);
  const batch = name === "quiet-controls.tsv" ? 1 : 12;
  const vectors: number[][] = [];
  for (let i = 0; i < rows.length; i += batch) {
    const input = rows.slice(i, i + batch).map(row => row.query);
    vectors.push(...await encodeBatch(input, i));
  }
  return { rows, vectors };
}


// Fit two small multinomial logistic models. The first reads only sparse
// public vocabulary features. The second adds an optional MiniLM signal.
// A seeded Fisher-Yates order and fixed decay schedule make the exact
// parameters testable. A training example never comes from user storage.
type Datum = Columns & { label:number };
function fit(rows:Datum[], width:number, epochs:number, step:number, penalty:number, average=1) {
  const labels=styleLabels.length;
  const weights=logisticFit(rows,{width,labels,epochs,step,penalty,seed:227,average});
  return styleLabels.map((_,k)=>{
    const line=Array.from({length:width},(_,i)=>weights[i*labels+k]/average);
    const scale=Math.max(...line.map(Math.abs))/127;
    assert(scale>0 && Number.isFinite(scale));
    const bytes=Int8Array.from(line,x=>Math.round(x/scale));
    return [Math.round(scale*1e9)/1e9,Buffer.from(bytes.buffer).toString("base64")] as const;
  });
}

export function train(rows:Example[], vectors:number[][]) {
  assert.equal(rows.length,vectors.length);
  assert.equal(new Set(rows.map(r=>r.query)).size,rows.length);
  assert(styleLabels.every(label=>rows.some(r=>r.label===label)));
  const counts=new Map<string,number>();
  for (const {query} of rows) for (const word of styleWords(query))
    counts.set(word,(counts.get(word)??0)+1);
  const vocabulary=[...counts.keys()].filter(w=>counts.get(w)!>=(w.includes("_")?3:2));
  const frequency=vocabulary.map(w=>counts.get(w)!);
  const dictionary=styleDictionary(vocabulary,frequency,rows.length);
  const width=styleFeatures("",[]).length+1;
  const data=rows.map(({label,query})=>({label:styleLabels.indexOf(label),query}));
  const lexical=data.map(({label,query})=>({label,...wordColumns(query,dictionary)}));
  const semantic=data.map(({label,query},i)=>({label,...encoderColumns(query,vectors[i])}));
  const wordModel=fit(lexical,width+vocabulary.length,48,0.65,0.007,12);
  const vectorModel=fit(semantic,width+384,18,0.45,0.15);
  const print=(model:typeof wordModel)=>"[number,string][] = [\n"+
    model.map(row=>"  "+JSON.stringify(row)+",").join("\n")+"\n];";
  return [
    "// Fixed synthetic weights. Rebuild with bun scripts/companion-style-model/train.ts --emit.",
    "// See scripts/companion-style-model/README.md for inputs, score thresholds and limitations.",
    "export const examples="+rows.length+";",
    "export const vocabulary="+JSON.stringify(vocabulary.join(" "))+".split(\" \");",
    "export const frequency="+JSON.stringify(frequency)+";",
    "export const wordModel: "+print(wordModel),
    "export const vectorModel: "+print(vectorModel),
    "",
  ].join("\n");
}

export const corpora=["synthetic.tsv","register.tsv","scenes.tsv","notes.tsv","hospitality.tsv","bolster.tsv","horizon.tsv","shifts.tsv","passing.tsv"] as const;
async function check(emit:boolean) {
  const rows:Example[]=[], vectors:number[][]=[];
  for (const file of corpora) {
    const data=await encodedExamples(file);
    rows.push(...data.rows);
    vectors.push(...data.vectors);
  }
  const result=train(rows,vectors);
  if (emit) { await Bun.write(Bun.stdout,result); return; }
  const source=(await Bun.file(import.meta.dir+"/../../src/companion-style-weights.ts").text()).replaceAll("\r\n","\n");
  console.log(JSON.stringify({rows:rows.length, labels:styleLabels.length,
    inputs:corpora.map(name=>[name,inputs[name]]), weights_sha256:digest(result), identical:source===result},null,2));
  assert.equal(source===result,true,"Local coefficients differ from the bundled values");
}
if (import.meta.main) {
  const flags=Bun.argv.slice(2);
  assert(flags.length===0 || flags.length===1 && ["--check","--emit"].includes(flags[0]),
    "Usage: bun train.ts [--check|--emit]");
  await check(flags[0]==="--emit");
}
