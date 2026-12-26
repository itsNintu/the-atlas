import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test.skipIf(process.platform === "win32")("the cloud trial ignores ambient providers, proxies, credentials and existing storage", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cloud trial "));
  const existing = join(dir, "existing.sqlite");
  const marker = crypto.randomUUID();
  let requests = 0;
  const listener = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() {
    requests++;
    return new Response(null, { status: 403 });
  } });
  try {
    writeFileSync(existing, marker);
    const origin = listener.url.origin;
    const script = join(import.meta.dir, "../scripts/test-companion-cloud.ts");
    const proc = Bun.spawn([process.execPath, "--no-env-file", script], {
      cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 35_000,
      env: {
        // Some CI jobs keep disposable state relative to the checkout.
        HOME: dir, TMPDIR: ".", PATH: process.env.PATH, THE_ATLAS_DB: existing, THE_ATLAS_CREDENTIAL_FILE: existing,
        THE_ATLAS_URL: origin, THE_ATLAS_OPENAI_ROUTE: marker, THE_ATLAS_PROVIDER_API_KEY: marker, THE_ATLAS_CODEX_HOME: dir,
        THE_ATLAS_JEV_API_KEY: marker, THE_ATLAS_JEV_URL: origin, THE_ATLAS_EMBED_URL: origin,
        HTTP_PROXY: origin, HTTPS_PROXY: origin, NO_PROXY: "", BUN_CONFIG_VERBOSE_FETCH: "curl",
      },
    });
    const [code, out, err] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    expect(requests).toBe(0);
    expect(code).toBe(0);
    expect(err.length).toBe(0);
    expect([marker, dir, "lantern", "enamel", "five-minute", "getting started", "homework", "assignments", "heron", "workshops", "concerts",
      "amber", "indigo", "clock", "fountain", "music society", "sense of urgency",
      "nobody even said thanks", "practical tip", "Three consecutive numbers", "moving day",
      "phoned", "phone first", "Ada", "Bea", "Mira", "Fin", "concert", "interview",
      "Translate the next sentence", "The next line is a quote", "nesting birds", "loose stone", "mcp:", "Authorization", "ta_"]
      .some(value => out.includes(value))).toBe(false);
    const report = JSON.parse(out);
    expect(report.scope).toContain("authored decisions, no providers or model extraction");
    expect(report.checks).toHaveLength(56);
    expect(new Set(report.checks).size).toBe(56);
    expect(report).toMatchObject({ ok: true, checks: expect.arrayContaining([
      "typescript", "python", "typescript_loop", "python_loop", "owner_stdio", "shared_stdio",
      "restart", "guest_isolation", "worker_without_credentials", "forget", "authored_assertion", "withdrawn_assertion",
      "typescript_support", "python_support", "support_override", "typescript_task", "python_task", "task_capture",
      "review_controls", "quoted_pitch", "unavailable_sketch",
      "venting", "advice_now", "practical_tip", "exercise_solution", "moving_plan",
      "support_isolation", "speaker_change",
      "assigned_lines", "scripted_request", "scripted_withdrawal", "scripted_request_edit", "scripted_withdrawal_edit",
      "support_reprocess", "withdrawn_support", "removed_support",
      "typescript_incident", "python_incident", "typescript_reasons", "python_reasons", "paired_edits", "paired_deletions",
      "typescript_participants", "python_participants", "episode_approval", "participant_direction", "participant_setting",
      "participant_isolation", "episode_correction", "participant_deletions",
    ]) });
    expect(readFileSync(existing, "utf8")).toBe(marker);
    expect(readdirSync(dir).filter(file => file.startsWith("atlas-companion-"))).toEqual([]);
  } finally {
    await listener.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
}, 45_000);

test.skipIf(process.platform === "win32")("the cloud trial checks the host's selected Python before creating a workspace", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas python "));
  try {
    const script = join(import.meta.dir, "../scripts/test-companion-cloud.ts");
    for (const installed of [false, true]) {
      // An unavailable or incompatible interpreter must not silently fall back to /usr/bin/python3.
      if (installed) symlinkSync("/bin/false", join(dir, "python3"));
      const proc = Bun.spawnSync([process.execPath, "--no-env-file", "--no-install", script], {
        cwd: dir, env: { HOME: dir, TMPDIR: dir, PATH: dir }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
        timeout: 10_000,
      });
      expect(proc.exitCode).toBe(1);
      expect(proc.stdout.length).toBe(0);
      expect(JSON.parse(proc.stderr.toString())).toEqual({ ok: false, stage: "python_runtime" });
      expect(readdirSync(dir).filter(file => file.startsWith("atlas-companion-"))).toEqual([]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 25_000);
