# Atlas Connect client kit

This archive contains five host adapters, the shared command-line client and an example
for a new harness. It runs against an existing Atlas service. It contains no account,
credentials, history, server or bundled runtime. The five adapters use only Bun's built-in
modules and the interfaces supplied by their hosts.

## Start offline

On Linux, verify the archive's SHA-256 against the value received through a trusted channel.
Unpack it in a new private directory. Use Bun **1.4.4**. No package installation is needed.
In the extracted `atlas-connect-v1` directory, run these commands.

```sh
test "$(bun --version)" = "$(cat .bun-version)"
bun run connect help
bun run install:client stage portable
bun run install:client status portable
```

The portable client is staged in the current user's configuration directory. Staging does
not link an observer or send a message. Use a disposable home if you only want to test.
Keep the extracted directory on a trusted path away from project scripts and environment files.

## Pair one host

Start at [enrollment](docs/connectors.md#enroll-a-real-adapter-only-after-approval), then
follow the instructions for [your host](docs/connectors.md#choose-a-host). The local server
tutorial, source links to server tests and CI checks in the engineering guides refer to
the full Atlas repository. This kit uses the same commands for installation, enrollment,
diagnostics and controls.

| Host | What you need |
| --- | --- |
| Hermes | A stopped profile, the native plugin and explicit sender and chat pairing. Review existing journals separately. |
| Paradev | The bundled ACP agent with a trusted composer adapter or approval per turn. The marketplace skill alone provides guidance. |
| Claude Code | A separately enrolled hook installation. Transient placement uses the optional Messages launcher. |
| Codex | Reviewed local hooks for capture and an authenticated Responses gateway for placement. |
| Other hosts | Use the [portable example](examples/portable.ts) or [stdio protocol](docs/connect-protocol.md). The host authenticates each human turn. |

Use one credential and state directory per host. Keep the administrator credential on the
provisioning machine. Existing devices should follow [recovery and upgrade](docs/connector-recovery.md).
Read the [security guidance](SECURITY.md) before handling real conversations. An integration
is ready only after a fresh authorized turn, relevant cross-host answer, unrelated question
and withdrawal have been checked on the intended host.
