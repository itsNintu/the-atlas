import { expect, test } from "bun:test";
import { ApiError } from "../src/errors.ts";
import { parseNativeStream } from "../src/native-luna.ts";
import { NativeOpenAIWorker } from "../src/native-openai.ts";

// Parser fixtures exercise framing only. They make no requests and do
// not contribute to any live provider or extraction measurement.
const frame = (item: unknown) => "data: " + JSON.stringify(item) + "\n\n";
const delta = frame({ type: "response.output_text.delta", delta: '{"decisions":[]}' });
const completed = (usage?: unknown) => frame({
  type: "response.completed", response: { model: "fixture", status: "completed", usage },
});
const done = "data: [DONE]\n\n";

function apiCompletion(usage?: unknown) {
  const worker = new NativeOpenAIWorker({
    apiKey: "fixture",
    fetch: (async (_url: unknown, init?: RequestInit) => Response.json({
      model: JSON.parse(String(init?.body)).model, status: "completed", usage,
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: '{"decisions":[]}' }] }],
    })) as typeof fetch,
  });
  return worker.structured({}, "Check framing");
}

function rejected(stream: string) {
  try {
    parseNativeStream(stream, "fixture");
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 503, retryable: true });
    return;
  }
  throw Error("Accepted malformed subscription evidence");
}

test("only one subscription completion can terminate the stream, even when its payload is missing", () => {
  for (const response of [null, undefined, false])
    rejected(delta + frame({ type: "response.completed", response }) + completed());
});

test("a subscription completion cannot arrive after the terminal marker", () => {
  const comment = ": keepalive\n\n";
  expect(parseNativeStream(comment + delta + completed() + comment + done + comment, "fixture").value).toEqual({ decisions: [] });
  rejected(delta + done + completed());
  rejected(delta + completed() + done + done);
});

test("both transports accept omitted usage and preserve valid counts", async () => {
  for (const [usage, inputTokens, outputTokens] of [
    [undefined, 0, 0], [null, 0, 0], [{ input_tokens: 8 }, 8, 0], [{ input_tokens: 0, output_tokens: 4 }, 0, 4],
  ] as const) {
    const expected = { inputTokens, outputTokens };
    expect(parseNativeStream(delta + completed(usage), "fixture").usage).toEqual(expected);
    expect((await apiCompletion(usage)).usage).toMatchObject(expected);
  }
});

const malformedUsage: unknown[] = [[], "8", false];
for (const field of ["input_tokens", "output_tokens"])
  for (const value of [-1, 0.5, "1", null, Number.MAX_SAFE_INTEGER + 1])
    malformedUsage.push({ input_tokens: 8, output_tokens: 0, [field]: value });

test("reported subscription token counts must be nonnegative whole numbers", () => {
  for (const usage of malformedUsage) rejected(delta + completed(usage));
});

test("reported Responses API token counts must be nonnegative whole numbers", async () => {
  for (const usage of malformedUsage)
    await expect(apiCompletion(usage)).rejects.toMatchObject({ code: "native_invalid_response", retryable: true });
});
