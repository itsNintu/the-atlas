// Explicit installation step only. Serving and training both stay offline.
import { lstat, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import base from "./base.json";

type Entry = typeof base.files[number];

async function* chunks(stream:ReadableStream<Uint8Array>) {
  const reader=stream.getReader();
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

async function alreadyHere(path:string, entry:Entry) {
  const info=await lstat(path).catch((err:NodeJS.ErrnoException)=>{
    if (err.code!=="ENOENT") throw err;
  });
  if (!info) return false;
  const hash=new Bun.CryptoHasher("sha256");
  if (info.isFile() && info.size===entry.bytes) {
    for await (const chunk of chunks(Bun.file(path).stream())) hash.update(chunk);
    if (hash.digest("hex")===entry.sha256) return true;
  }
  throw Error("Unexpected existing file, use a fresh base directory");
}

async function fetchFile(folder:string, entry:Entry) {
  const path=join(folder,entry.name);
  if (await alreadyHere(path,entry)) return;
  const url=["https://huggingface.co",base.repository,"resolve",base.revision,entry.name].join("/");
  const response=await fetch(url,{signal:AbortSignal.timeout(600_000)});
  if (!response.ok || !response.body) throw Error("Base download failed for "+entry.name+" (HTTP "+response.status+")");
  const file=await open(path,"wx",0o600);
  let complete=false;
  try {
    let bytes=0;
    const hash=new Bun.CryptoHasher("sha256");
    for await (const chunk of chunks(response.body)) {
      bytes+=chunk.byteLength;
      if (bytes>entry.bytes) throw Error("Unexpected base file size");
      hash.update(chunk);
      await file.writeFile(chunk);
    }
    if (bytes!==entry.bytes || hash.digest("hex")!==entry.sha256)
      throw Error("Base file did not match the pinned revision");
    complete=true;
  } finally {
    await file.close();
    if (!complete) await unlink(path);
  }
}

if (import.meta.main) {
  if (Bun.argv.length!==3) throw Error("Choose a private directory for the base model");
  const folder=Bun.argv[2];
  await mkdir(folder,{recursive:true,mode:0o700});
  const info=await lstat(folder);
  if (!info.isDirectory() || (info.mode&0o077) || info.uid!==process.getuid?.())
    throw Error("The base directory must be private and owned by this user");
  for (const entry of base.files) await fetchFile(folder,entry);
  console.log(JSON.stringify({base:base.repository,revision:base.revision,license:base.license,verified:base.files.length}));
}
