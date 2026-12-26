# Changes

## Hosted connections · 2026-12-26

- Added [ChatGPT and Claude custom app setup](docs/hosted.md), a private notebook,
  processing status, correction, withdrawal and app management at `/connect`.
- Added consent-based OAuth for read-only remote MCP search, fetch and recall.
  Shared links open only with current access. Existing machine clients retain their own protocol.
- Added isolated Worker, OAuth, notebook lifecycle and mobile browser coverage.
  The advanced machine inspector is at `/inspector` and the graph remains at `/brain`.

## Companion and Connect · 2026-12-26

- Added [protected companion reads](docs/companion.md) with cited experiences, standing support requests, speaker attribution and comparisons of earlier opinions. The TypeScript and Python clients can distinguish a missing answer from a surviving source.
- Improved recall of qualified preferences and first-person actions. An excerpt can omit a participant the speaker did not name.
- Restricted automatic Hermes owner capture and placement to the paired unthreaded private chat. Machine labels on events, replies and text blocks are checked before sending speech to Atlas.
- Verified [cross-profile learning and withdrawal](docs/connector-evidence.md#private-messages-through-hermes) with live JEV and subscription Luna on disposable data. Recorded separate [source selection](docs/companion-evaluation.md#december-26-cpu-comparison) and [reply quality](docs/companion-evaluation.md#december-26-reply-comparison) measurements.

## Atlas Connect v1 · hosted service released 2026-12-14

- Added an [offline client kit](docs/client-kit.md) with five host adapters, a portable example and no server or account data.
- Added opt-in, per-host enrollment, scoped status, job receipts, a language-neutral [protocol](docs/connect-protocol.md), a portable client and offline, versioned installs. The core remains an alpha. Schema-2 additions preserve existing agents and history.
- Added the Paradev ACP extension, attended session lookup and composer adapter, a Hermes gateway plugin, Claude Code 1.1.0 and Codex hooks. [Host requirements](docs/connectors.md#choose-a-host) explain which paths need a trusted sender, a transport adapter or attended consent.
- Isolated malformed input, limited retries and protected pending edits, erasure and offline delivery. Fixed Hermes literal JSON handling and Claude transcript recovery. Old journals are never imported automatically.
- Excluded noncommunication at intake and from older supported evidence. Tightened scope and attribution checks, bounded native curation inputs and preserved source-linked time, corrections and uncertainty on recall.
- Added support for both historical key formats during diagnostics and two-party upgrades. The client checks existing identifiers against authenticated discovery.
- Added private session and project controls, source review in the brain, CLI correction and withdrawal, and scoped client diagnostics. Follow the [recovery guide](docs/connector-recovery.md) before changing an existing installation.

See [test evidence and outstanding release checks](docs/connector-evidence.md). Client activation and isolated live provider verification remain separate.
