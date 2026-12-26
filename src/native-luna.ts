import { nativeFrame, nativeOutput, nativeUsage } from "./native-framing.ts";
import { headerToken, nativeRequestSettings, oauthMode, setting, sleep } from './config.ts';
import { ApiError, fail } from './errors.ts';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import { constants } from "node:fs";
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { discardProviderBody, upstreamDetails } from './provider-availability.ts';

export const ATLAS_OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const ATLAS_RESPONSES_URL = 'https://chatgpt.com/backend-api/codex/responses';
const OAUTH_TOKEN_URL = 'https://auth.openai.com/oauth/token';
const MAX_SIGN_IN_BYTES = 65_536;
const MAX_LOCK_BYTES = 1_024;
const accessId = (access:string)=>createHash("sha256").update(access).digest("hex");

type Auth = { access: string; refresh: string; accountId: string; expiresAt: number; raw: any };
// Local sign-in problems can disappear after a same-account renewal.
// Keep them distinct from a rejected or uncertain upstream refresh.
class LocalSignInError extends ApiError {}
async function privateFile(path: string, limit: number, writable = true) {
  // Validate the descriptor, including during replacement and stale-lock recovery.
  const file = await open(path,constants.O_RDONLY | (constants.O_NOFOLLOW??0) | (constants.O_NONBLOCK??0));
  try {
    const stat = await file.stat();
    const mode = stat.mode & 0o777;
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit || process.platform !== 'win32' &&
        (stat.uid !== process.getuid!() || (writable ? mode !== 0o600 : (mode & 0o077) !== 0)))
      throw Error('unsafe_oauth_file');
    const buffer = Buffer.alloc(limit + 1);
    const {bytesRead} = await file.read(buffer,0,buffer.length,0);
    if (bytesRead < stat.size || bytesRead > limit) throw Error('oauth_file_changed');
    return {text:buffer.toString('utf8',0,bytesRead),mtime:stat.mtimeMs};
  } finally { await file.close(); }
}
export async function bounded(response: Response, max: number) {
  const reader = response.body?.getReader();
  if (!reader) fail(503, 'native_invalid_response', 'Native response body is empty', true);
  const decoder = new TextDecoder("utf-8",{fatal:true}), chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > max) { discardProviderBody(reader); fail(503, 'native_response_limit', 'Native response exceeded its bound', true); }
      chunks.push(part.value);
    }
    return decoder.decode(Buffer.concat(chunks));
  } catch(error) {
    if(error instanceof ApiError)throw error;
    fail(503,"native_invalid_response","Native response was unreadable",true);
  } finally { reader.releaseLock(); }
}
export function nativeTokenIdentity(access: string) {
  try {
    if (!headerToken(access)) throw Error();
    const payload = JSON.parse(Buffer.from(access.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'), 'base64url').toString('utf8'));
    const accountId = payload['https://api.openai.com/auth']?.chatgpt_account_id;
    if (typeof accountId !== 'string' || !headerToken(accountId) || !Number.isFinite(payload.exp) || !Number.isFinite(payload.exp*1000)) throw Error();
    return { accountId, expiresAt: payload.exp * 1000 };
  } catch { fail(503, 'native_identity_invalid', 'Atlas OAuth token identity is invalid', false); }
}
function validateAuth(raw: any): Auth {
  const tokens = raw?.tokens ?? raw ?? {};
  const access = tokens.access_token, refresh = tokens.refresh_token;
  if (typeof access !== 'string' || typeof refresh !== 'string' || !refresh.trim()) fail(503, 'native_oauth_required', 'Atlas OAuth requires reconnection', false);
  const identity = nativeTokenIdentity(access);
  if (tokens.account_id && tokens.account_id !== identity.accountId) fail(503, 'native_identity_mismatch', 'Atlas OAuth account identity changed', false);
  return { access, refresh, ...identity, raw };
}
async function readAuth(path: string, writable: boolean) {
  return validateAuth(JSON.parse((await privateFile(path, MAX_SIGN_IN_BYTES, writable)).text));
}
function containsCredential({raw}: Auth, key?: string) {
  return !!key && [raw,raw.tokens].some(tokens => tokens && [
    tokens.access_token,tokens.refresh_token,tokens.id_token,tokens.OPENAI_API_KEY,
  ].includes(key));
}
// The isolated trial checks only its named files. Keep credentials inside
// the same bounded reader as the worker, including on read-only sign-ins.
export async function inspectReadOnlySignIn(home: string, key?: string) {
  const auth = await readAuth(join(home, 'auth.json'), false);
  return { accountId:auth.accountId, expiresAt:auth.expiresAt, jevConflict:containsCredential(auth,key) };
}
export type SignInStatus = { ready: boolean; jevConflict: boolean };
function sameAccount(before: Auth, after: Auth) {
  if (before.accountId !== after.accountId)
    fail(503, 'native_identity_mismatch', 'Atlas OAuth account changed during a request', false);
}
function requireKnownRefresh(auth: Auth) {
  if (auth.raw.atlas_refresh_ambiguous_at)
    throw new LocalSignInError(503, 'native_oauth_required', 'Atlas OAuth refresh is ambiguous and requires reconnection');
}
export function parseNativeStream(stream: string, requestedModel: string) {
  // Track the frame itself. Even an absent response cannot be replaced by
  // a later completion. Comments are allowed after the optional terminator.
  let completion: any, output = '', ended = false;
  for (const block of stream.replaceAll('\r\n', '\n').split('\n\n')) {
    const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!data) continue;
    if (ended) fail(503, 'native_invalid_stream', 'Unexpected data after the native stream ended', true);
    if (data === '[DONE]') { ended = true; continue; }
    let event: any; try { event = JSON.parse(data); } catch { fail(503, 'native_invalid_stream', 'Native model stream is invalid', true); }
    if (typeof event?.type!=="string" || completion ||
        (event.type==="response.output_text.delta" && typeof event.delta!=="string"))
      fail(503,"native_invalid_stream","Native stream event is invalid",true);
    if (event.type === 'response.output_text.delta') output += event.delta;
    if (event.type === 'response.completed') completion = event;
    if (['error', 'response.failed', 'response.incomplete'].includes(event.type)) fail(503, 'native_incomplete', 'Native model response was incomplete', true);
  }
  const completed = completion?.response;
  if (!completed || completed.status !== 'completed' || completed.model !== requestedModel) fail(503, 'native_incomplete', 'Native model did not complete on the requested model', true);
  const value=nativeOutput(completed.output,output);
  return { value, usage: nativeUsage(completed.usage) };
}

// Direct OAuth-backed Responses inference, adapted from Creators' lightweight
// growth-model transport. No Codex CLI, app-server, agent runtime or Hermes call.
export class NativeLunaWorker {
  private refreshPromise?: Promise<Auth>;
  private readonly mode: ReturnType<typeof oauthMode>;
  private account?:string;
  // Responses to several in-flight requests can arrive out of order.
  // Keep only short-lived fingerprints, never the rejected credentials.
  private readonly rejected=new Map<string,number>();
  constructor(private options: {
    fetch?: typeof fetch; now?: () => number; home?: string; readOnly?: boolean; jevKey?: () => string | undefined;
  } = {}) {
    this.mode = oauthMode(options.readOnly);
  }
  private requireSeparateCredentials(auth: Auth) {
    if (containsCredential(auth,this.options.jevKey?.()))
      fail(503,"memory_configuration_changed","The subscription and JEV require separate credentials");
  }
  private get readOnly() { return this.mode === "read_only"; }
  modeMatches() { return this.mode !== "invalid" && this.mode === oauthMode(this.options.readOnly); }
  private now() { return (this.options.now ?? Date.now)(); }
  private fetcher() { return this.options.fetch ?? fetch; }
  private home() {
    const home = this.options.home ?? setting('CODEX_HOME');
    if (!home) fail(503, 'native_oauth_required', 'Atlas OAuth home is not configured', false);
    return home;
  }
  private path() { return join(this.home(), 'auth.json'); }
  // Check the file before JEV sees anything, without refreshing, locking
  // or writing. Only a writable worker can renew an expired sign-in.
  // Dispatch reopens the file, including after a long admission.
  async inspect(jevKey = this.options.jevKey): Promise<SignInStatus> {
    try {
      const auth=await this.read();
      return {
        ready:auth.expiresAt > this.now()+60_000 || (!this.readOnly && !auth.raw.atlas_refresh_ambiguous_at),
        jevConflict:containsCredential(auth,jevKey?.()),
      };
    } catch (error) {
      if (this.signInError(error)) return {ready:false,jevConflict:false};
      throw error;
    }
  }
  async ready() {
    const status=await this.inspect();
    return status.ready && !status.jevConflict;
  }
  private signInError(error:unknown) {
    return error instanceof ApiError &&
      ["native_oauth_required","native_identity_mismatch","native_identity_invalid","native_configuration"].includes(error.code);
  }
  signInBlocked(error:unknown) {
    return error instanceof LocalSignInError || (this.readOnly && this.signInError(error)) ||
      error instanceof ApiError && error.code==="native_configuration";
  }
  private async read(expected?: Auth): Promise<Auth> {
    if (!this.modeMatches())
      fail(503,'native_configuration','Check THE_ATLAS_OAUTH_READ_ONLY and restart Atlas',false);
    let current:Auth;
    try {
      if (!this.readOnly && process.platform !== 'win32') {
        const home = await lstat(dirname(this.path()));
        if (!home.isDirectory() || home.uid !== process.getuid!() || (home.mode & 0o777) !== 0o700)
          throw Error('unsafe_oauth_home');
      }
      current=await readAuth(this.path(), !this.readOnly);
    } catch (error) {
      if (error instanceof ApiError && this.signInError(error))
        throw new LocalSignInError(error.status,error.code,error.message);
      throw new LocalSignInError(503, 'native_oauth_required', 'Atlas OAuth requires a supported sign-in');
    }
    // Admission may have taken long enough for the file to change.
    // A writable worker also has to check this before taking a refresh lock.
    this.account??=current.accountId;
    if (this.account!==current.accountId)
      throw new LocalSignInError(503,"native_identity_mismatch","Atlas OAuth account changed");
    if (expected) sameAccount(expected,current);
    if (this.readOnly) {
      if (current.expiresAt <= this.now() + 60_000) requireKnownRefresh(current);
      if (this.rejected.has(accessId(current.access)))
        fail(503,"native_oauth_required","Read-only Atlas OAuth requires a renewed sign-in",false);
    }
    return current;
  }
  private async unchanged(previous: Auth, claim: string) {
    const current = await this.read(previous);
    if (JSON.stringify(current.raw) !== JSON.stringify(previous.raw) ||
        (await privateFile(this.path() + '.refresh.lock',MAX_LOCK_BYTES)).text !== claim)
      fail(503, 'native_oauth_required', 'Atlas OAuth credential changed during refresh', false);
  }
  private async persist(previous: Auth, raw: Auth['raw'], claim: string) {
    const text = JSON.stringify(raw);
    if (Buffer.byteLength(text) > MAX_SIGN_IN_BYTES)
      fail(503, 'native_oauth_required', 'Atlas OAuth sign-in exceeds its size limit', false);
    const temporary = this.path() + `.atlas-${process.pid}-${randomUUID()}.tmp`;
    const file = await open(temporary, 'wx', 0o600);
    try {
      try {
        await file.chmod(0o600);
        await file.writeFile(text);
        await file.sync();
      } finally { await file.close(); }
      await this.unchanged(previous,claim);
      await rename(temporary, this.path());
      // On POSIX, syncing the file alone does not persist the rename.
      if (process.platform !== 'win32') {
        const directory = await open(dirname(this.path()), constants.O_RDONLY | constants.O_DIRECTORY);
        try { await directory.sync(); } finally { await directory.close(); }
      }
    } finally { await unlink(temporary).catch(()=>{}); }
  }
  private async reclaimRefreshLock(lockPath: string) {
    try {
      const {text,mtime} = await privateFile(lockPath,MAX_LOCK_BYTES);
      let owner: {pid?:number} | undefined;
      try { owner = JSON.parse(text); } catch {}
      // A process can disappear between exclusive creation and writing
      // its claim. Never steal that short-lived empty file from a live writer.
      // A live process can be suspended longer than a request deadline.
      // Wall clock changes alone never transfer ownership.
      const pid = owner?.pid;
      if (typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 && pid <= 0x7fffffff) {
        try { process.kill(pid, 0); return false; }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return false; }
      } else if (Date.now() - mtime < 120_000) return false;
      const check = await privateFile(lockPath,MAX_LOCK_BYTES);
      if (check.text === text && check.mtime === mtime) {
        await unlink(lockPath); return true;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return false;
  }
  private async refresh(old: Auth): Promise<Auth> {
    const lockPath = this.path() + '.refresh.lock', deadline = performance.now() + 20_000;
    let lock: Awaited<ReturnType<typeof open>> | undefined;
    let waited = false;
    while (!lock) {
      try { lock = await open(lockPath, 'wx', 0o600); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (performance.now() >= deadline) fail(503, 'native_refresh_busy', 'Atlas OAuth refresh is busy', true);
        if (await this.reclaimRefreshLock(lockPath)) continue;
        // Wait for a live writer to settle its marker before deciding
        // whether the cached token is safe to reuse.
        waited = true;
        await sleep(100);
        const latest = await this.read(old);
        if (latest.access !== old.access && latest.expiresAt > this.now() + 60_000) return latest;
      }
    }
    const claim = JSON.stringify({ owner: randomUUID(), pid: process.pid, created_at: new Date(this.now()).toISOString() });
    try {
      await lock.writeFile(claim);
      const current = await this.read(old);
      if (current.access !== old.access && current.expiresAt > this.now() + 60_000) return current;
      this.requireSeparateCredentials(current);
      requireKnownRefresh(current);
      if (waited) fail(503, 'native_refresh_busy', 'Atlas OAuth refresh did not provide a new token', true);
      // Persist the existing ambiguity marker before the first byte can
      // leave Atlas. A crash or an unusable success leaves the marker intact.
      // A completed rotation or explicit HTTP rejection replaces it.
      const pending = {...current,raw:{...current.raw,atlas_refresh_ambiguous_at:new Date(this.now()).toISOString()}};
      await this.persist(current,pending.raw,claim);
      await this.unchanged(pending,claim);
      try { this.requireSeparateCredentials(pending); }
      catch (error) {
        // The JEV key may have changed during the write. No refresh was
        // attempted, so restore the prior state under the same claim.
        await this.persist(pending,current.raw,claim);
        throw error;
      }
      let response: Response;
      try {
        response = await this.fetcher()(OAUTH_TOKEN_URL, {
          verbose: false,
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grant_type: 'refresh_token', client_id: ATLAS_OAUTH_CLIENT_ID, refresh_token: current.refresh }),
          redirect: 'manual', signal: AbortSignal.timeout(20_000),
        });
      } catch {
        await this.unchanged(pending,claim);
        fail(503, 'native_oauth_required', 'Atlas OAuth refresh outcome is ambiguous; reconnect required', false);
      }
      if (!response.ok) {
        discardProviderBody(response.body);
        // A timeout or a gateway failure can follow a successful upstream
        // rotation. Only a definitive rejection permits reusing the cache.
        if (![400,401,403,429].includes(response.status)) {
          await this.unchanged(pending,claim);
          fail(503, 'native_oauth_required', 'Atlas OAuth refresh outcome is ambiguous', false);
        }
        await this.persist(pending,current.raw,claim);
        if ([400,401,403].includes(response.status)) fail(503, 'native_oauth_required', 'Atlas OAuth requires reconnection', false);
        fail(503, 'native_refresh_unavailable', 'Atlas OAuth refresh is temporarily unavailable', true);
      }
      let next: Auth;
      try {
        const body = JSON.parse(await bounded(response, 100_000));
        if (typeof body?.access_token !== 'string' || !body.access_token)
          fail(503, 'native_identity_invalid', 'Atlas OAuth refresh identity is invalid', false);
        const identity = nativeTokenIdentity(body.access_token);
        if (identity.expiresAt <= this.now() + 60_000)
          fail(503, 'native_oauth_required', 'Atlas OAuth refresh requires reconnection', false);
        if ('refresh_token' in body && (typeof body.refresh_token !== 'string' || !body.refresh_token.trim()))
          fail(503, 'native_oauth_required', 'Atlas OAuth refresh response was ambiguous', false);
        const refresh = body.refresh_token ?? current.refresh;
        const tokens = {access_token:body.access_token,refresh_token:refresh,account_id:identity.accountId};
        const raw = { ...current.raw, last_refresh: new Date(this.now()).toISOString() };
        if (raw.tokens) raw.tokens = {...raw.tokens,...tokens};
        else Object.assign(raw,tokens);
        next = { access: body.access_token, refresh, ...identity, raw };
        sameAccount(current,next);
      } catch (error) {
        // A successful HTTP response can have rotated the refresh token
        // even when the payload cannot be safely used.
        await this.unchanged(pending,claim);
        if (error instanceof ApiError && !error.retryable) throw error;
        fail(503, 'native_oauth_required', 'Atlas OAuth refresh response was ambiguous', false);
      }
      await this.persist(pending,next.raw,claim);
      return next;
    } finally {
      try {
        if ((await privateFile(lockPath,MAX_LOCK_BYTES)).text === claim) await unlink(lockPath);
      } catch {}
      await lock.close();
    }
  }
  private async credentials(rejected?: Auth) {
    const current = await this.read(rejected);
    const fresh = current.expiresAt > this.now() + 60_000;
    if (!rejected && fresh) return {auth:current,refreshed:false};
    // A sign-in managed by another program must never be rotated here,
    // including when the provider rejects an otherwise current token.
    if (this.readOnly)
      fail(503, "native_oauth_required", "Read-only Atlas OAuth requires a current sign-in", false);
    // A late 401 for an old token must not rotate its replacement.
    if (rejected && current.access !== rejected.access && fresh) return {auth:current,refreshed:false};
    if (!this.refreshPromise) this.refreshPromise = this.refresh(current).catch(error=>{
      if (error instanceof ApiError) throw error;
      fail(503, 'native_oauth_required', 'Atlas OAuth could not safely update its sign-in', false);
    }).finally(() => { this.refreshPromise = undefined; });
    const auth = await this.refreshPromise;
    sameAccount(current,auth);
    return {auth,refreshed:true};
  }
  async structured(input: any, prompt: string, beforeDispatch?: () => void) {
    const { model, effort, timeout, invalid } = nativeRequestSettings(false), started = this.now();
    if (invalid) fail(503, "native_configuration", "Check " + invalid, false);
    const initial = await this.credentials();
    let auth = initial.auth;
    const body = JSON.stringify({
      model, store: false, stream: true, tools: [], reasoning: { effort },
      ...nativeFrame(input,prompt),
    });
    if (body.length > 180_000) fail(503, 'native_input_limit', 'Native model input exceeded its bound', false);
    let response: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      // Reading or renewing the sign-in can yield to an edit, withdrawal
      // or change of grants. Recheck on every send, including a 401 retry.
      // Keep the caller's cancellation distinct from a network error.
      beforeDispatch?.();
      this.requireSeparateCredentials(auth);
      try {
        response = await this.fetcher()(ATLAS_RESPONSES_URL, {
          verbose: false,
          method: 'POST', headers: { Authorization: `Bearer ${auth.access}`, 'ChatGPT-Account-ID': auth.accountId, 'Content-Type': 'application/json', Accept: 'text/event-stream', 'User-Agent': 'The-Atlas/0.1' },
          body, redirect: 'manual', signal: AbortSignal.timeout(timeout),
        });
      } catch { throw new ApiError(503, 'native_unavailable', 'Atlas-native Luna request failed or timed out', true); }
      if (this.readOnly && (response.status===401 || response.status===403)) {
        const cutoff=this.now()+60_000;
        for (const [id,end] of this.rejected) if (end<=cutoff) this.rejected.delete(id);
        if (auth.expiresAt>cutoff) this.rejected.set(accessId(auth.access),auth.expiresAt);
        if (this.rejected.size>64) this.rejected.delete(this.rejected.keys().next().value!);
      }
      if (response.status !== 401 || attempt === 1 || initial.refreshed) break;
      discardProviderBody(response.body); auth = (await this.credentials(auth)).auth;
    }
    if (!response) fail(503, 'native_unavailable', 'Atlas-native Luna returned no response', true);
    if (response.status === 402 || response.status === 429) {
      const details = upstreamDetails(response.headers, response.status, this.now());
      discardProviderBody(response.body);
      throw new ApiError(503, 'native_quota', `Atlas-native Luna HTTP ${response.status}`, true, details);
    }
    if (response.status === 401 || response.status === 403) { discardProviderBody(response.body); fail(503, 'native_oauth_required', 'Atlas OAuth requires reconnection', false); }
    if (!response.ok) {
      const details = upstreamDetails(response.headers, response.status, this.now());
      discardProviderBody(response.body);
      throw new ApiError(503, 'native_unavailable', `Atlas-native Luna HTTP ${response.status}`, response.status >= 500, details);
    }
    const parsed = parseNativeStream(await bounded(response, 1_000_000), model);
    return { output: parsed.value, usage: { provider: 'atlas_native_oauth_http_sse', model, ...parsed.usage, elapsed_ms: this.now() - started } };
  }
  async close() { /* Direct HTTP has no agent process to drain. */ }
}
