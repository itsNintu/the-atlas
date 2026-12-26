# Changes

## Atlas Connect v1 · hosted service released 2026-12-14

- Added an [offline client kit](docs/client-kit.md) with five host adapters, a portable example and no server or account data.
- Added opt-in, per-host enrollment, scoped status, job receipts, a language-neutral [protocol](docs/connect-protocol.md), a portable client and offline, versioned installs. The core remains an alpha. Schema-2 additions preserve existing agents and history.
- Added the Paradev ACP extension, attended session lookup and composer adapter, a Hermes gateway plugin, Claude Code 1.1.0 and Codex hooks. [Host requirements](docs/connectors.md#choose-a-host) explain which paths need a trusted sender, a transport adapter or attended consent.
- Isolated malformed input, limited retries and protected pending edits, erasure and offline delivery. Fixed Hermes literal JSON handling and Claude transcript recovery. Old journals are never imported automatically.
- Excluded noncommunication at intake and from older supported evidence. Tightened scope and attribution checks, bounded native curation inputs and preserved source-linked time, corrections and uncertainty on recall.
- Added support for both historical key formats during diagnostics and two-party upgrades. The client checks existing identifiers against authenticated discovery.
- Added private session and project controls, source review in the brain, CLI correction and withdrawal, and scoped client diagnostics. Follow the [recovery guide](docs/connector-recovery.md) before changing an existing installation.

See [test evidence and outstanding release checks](docs/connector-evidence.md). Client activation and isolated live provider verification remain separate.
