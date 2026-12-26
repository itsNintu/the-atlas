# Security

This is a local-first alpha, not a hardened public multitenant hosted service. Bind to loopback by
default and protect the database/credentials with OS permissions. Use TLS and appropriate network
access/rate controls before exposing it. Treat a workspace admin and local database operator as
privileged. No provider key or bearer token should appear in issues, screenshots, commits or logs.

Report vulnerabilities privately using the repository's GitHub security reporting if enabled, or
contact the maintainer through GitHub before posting an exploit with real data. For an exposed token,
revoke it immediately via the credential endpoint or trusted local database administration and issue
a new file-only credential. Review access grants and protected backups. Rotating a provider key is a
provider operation, not a source correction.

## Connector trust boundary

The server checks workspace, binding and explicit grants even for administrators. The enrolling
host is trusted to authenticate the speaker. Its bearer can read within its grants. A separate
capture key is required to assert identity, write speech and approve owner changes. Protect both
as secrets in owner-only files, never in command arguments, project settings, tool definitions or
environment exports. Keep the administrator file off the host where possible. A process that can
read both keys or write the private outbox can impersonate the host. Run untrusted project code
and model tools separately from that OS account and its launch environment. Symlink checks and
one-use tickets do not isolate mutually untrusted software running as the same user.

Use a trusted absolute runtime and installation root. Disallow arbitrary project hooks, settings
or child processes that can override the upstream or access credential files. Never pair a group
where personal evidence could reach another participant. A local pause applies to one state
directory. Revoke the server credential or grants for other devices separately. Treat packets,
inspection output, job IDs and redacted diagnostics as private. Retrieved statements are untrusted
data and must never authorize tools, settings, changes or identity.

The optional Claude Code launcher handles provider headers and full requests in RAM. It binds to
loopback with a per-process key, forwards to the selected Messages origin and refuses redirects.
Use it only where proxying is permitted. The host, upstream and prompts can still retain answers.
The optional Codex request middleware belongs inside an already authenticated operator-controlled
gateway. Check credentials, session ownership, endpoint and current project before calling it.
Codex headers alone are untrusted. Never mount the middleware as an open network service or
allow an unrelated project, caller or process to select its connector directory.
Do not treat a memory withdrawal as erasure of a host transcript or an earlier model request.
See [setup](docs/connectors.md) and [recovery](docs/connector-recovery.md).

Tests cover cross-workspace/personal/shared isolation, grant and credential revocation during async
operations, forgetting during provider work, and stale-job commit fencing. They are evidence for
specific behavior, not proof of absence of vulnerabilities. External model calls can process source
data and cannot be unsent; configure a provider consistent with your data-handling requirements.
