import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const repository = "Xenova/all-MiniLM-L6-v2";
export const model = repository + "-q8";
export const modelRoot = join(import.meta.dir, ".private", "models");
const destination = join(modelRoot, repository);
const revision = "751bff37182d3f1213fa05d7196b954e230abad9";
const files = [
  ["config.json", 650, "7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7"],
  ["special_tokens_map.json", 125, "b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3"],
  ["tokenizer.json", 711661, "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"],
  ["tokenizer_config.json", 366, "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3"],
  ["vocab.txt", 231508, "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3"],
  ["onnx/model_quantized.onnx", 22972370, "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"],
] as const;

function verify(bytes: Uint8Array, size: number, digest: string) {
  if (bytes.byteLength !== size || new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== digest)
    throw Error("Model integrity check failed");
}

// Verify all six pins on every start, even when the model is already installed.
export async function verifyModel(directory = destination) {
  for (const [file, size, digest] of files) {
    const path = join(directory, file);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size !== size) throw Error("Invalid model file");
    verify(await Bun.file(path).bytes(), size, digest);
  }
}

export async function readPinned(response: Response, size: number, digest: string) {
  if (!response.ok || !response.body) throw Error("Model download failed");
  const bytes = new Uint8Array(size);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > size) {
        await reader.cancel();
        throw Error("Model download too large");
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  verify(bytes.subarray(0, offset), size, digest);
  return bytes;
}

// A failed setup must leave neither a partial model nor a replacement for
// an existing installation. Download only on the explicit setup command.
async function prepare() {
  if (existsSync(destination)) return verifyModel();
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(join(parent, ".download-"));
  try {
    await mkdir(join(staging, "onnx"), { mode: 0o700 });
    for (const [file, size, digest] of files) {
      const url = `https://huggingface.co/${repository}/resolve/${revision}/${file}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      const bytes = await readPinned(response, size, digest);
      await writeFile(join(staging, file), bytes, { flag: "wx", mode: 0o600 });
    }
    await verifyModel(staging);
    await rename(staging, destination);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await prepare();
    console.log(`Verified ${model} at ${revision}`);
  } catch {
    console.error("Cannot install or verify MiniLM. Check network, disk space and the existing .private/models directory.");
    process.exitCode = 1;
  }
}
