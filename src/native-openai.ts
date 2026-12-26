import { nativeFrame, nativeOutput, nativeUsage } from "./native-framing.ts";
import { compatibleAPIKey, nativeBaseURL, nativeConfiguration, nativeRequestSettings, providerURL } from './config.ts';
import { ApiError, fail } from './errors.ts';
import { discardProviderBody, upstreamDetails } from './provider-availability.ts';
import { bounded } from './native-luna.ts';

export { ATLAS_OPENAI_RESPONSES_URL } from './config.ts';
export function nativeOpenAIConfigured() {
  const selected = nativeConfiguration();
  return selected.api && selected.configured;
}

/** Atlas-native direct OpenAI Responses transport; no OAuth/Codex/Hermes bridge or fallback. */
export class NativeOpenAIWorker {
  constructor(private options: { fetch?: typeof fetch; now?: () => number; apiKey?: string; projectId?: string; baseUrl?: string } = {}) {}
  private now() { return (this.options.now ?? Date.now)(); }
  private fetcher() { return this.options.fetch ?? fetch; }
  private key() {
    const key = compatibleAPIKey(this.options.apiKey);
    if (!key) fail(503, 'native_auth_required', 'Atlas OpenAI API credential is not configured', false);
    return key;
  }
  private baseUrl() {
    const url = providerURL(this.options.baseUrl ?? nativeBaseURL(), true);
    if (!url)
      fail(503, 'native_configuration', 'Atlas OpenAI Responses requires HTTPS or loopback', false);
    return url.href.replace(/\/$/, '');
  }
  async structured(input: any, prompt: string, beforeDispatch?: () => void) {
    const { model, effort, timeout, project, invalid } = nativeRequestSettings(true, this.options.projectId);
    if (invalid) fail(503, "native_configuration", "Check " + invalid, false);
    const started = this.now();
    const body = JSON.stringify({
      model, store: false, stream: false, tools: [], reasoning: { effort },
      ...nativeFrame(input,prompt),
    });
    if (body.length > 180_000) fail(503, 'native_input_limit', 'Native model input exceeded its bound', false);
    const key = this.key();
    let response: Response;
    beforeDispatch?.();
    try {
      response = await this.fetcher()(`${this.baseUrl()}/responses`, {
        verbose: false,
        method: 'POST', redirect: 'manual',
        headers: {
          Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json',
          ...(project ? { 'OpenAI-Project': project } : {}), 'User-Agent': 'The-Atlas/0.1',
        },
        body, signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(503, 'native_unavailable', 'Atlas OpenAI Responses request failed or timed out', true);
    }
    if ([402, 429].includes(response.status)) {
      const details = upstreamDetails(response.headers, response.status, this.now());
      discardProviderBody(response.body);
      throw new ApiError(503, 'native_quota', `Atlas OpenAI Responses HTTP ${response.status}`, true, details);
    }
    if ([401, 403].includes(response.status)) {
      discardProviderBody(response.body);
      fail(503, 'native_auth_required', 'Atlas OpenAI API credential is invalid or lacks project access', false);
    }
    if (!response.ok) {
      const details = upstreamDetails(response.headers, response.status, this.now());
      discardProviderBody(response.body);
      throw new ApiError(503, 'native_unavailable', `Atlas OpenAI Responses HTTP ${response.status}`, response.status >= 500, details);
    }
    let completed: any;
    try { completed = JSON.parse(await bounded(response, 1_000_000)); }
    catch (error) {
      if (error instanceof ApiError) throw error;
      fail(503, 'native_invalid_response', 'Atlas OpenAI Responses returned invalid JSON', true);
    }
    if (!completed || completed.status !== 'completed' || completed.model !== model)
      fail(503, 'native_incomplete', 'Atlas OpenAI Responses did not complete on the requested model', true);
    const value = nativeOutput(completed.output);
    return {
      output: value,
      usage: {
        provider: 'atlas_native_openai_responses', model,
        ...nativeUsage(completed.usage),
        elapsed_ms: this.now() - started,
      },
    };
  }
  async close() { /* Direct HTTP has no agent process to drain. */ }
}
