#!/bin/sh
# Installed by scripts/install-client.ts. Never run code from the project.
base="${XDG_CONFIG_HOME:-$HOME/.config}/the-atlas/codex"
if [ -x "$base/bun" ] && [ -f "$PLUGIN_ROOT/hooks/bridge.js" ] && cd "$base"; then
  exec "$base/bun" --no-env-file "$PLUGIN_ROOT/hooks/bridge.js" "$base"
fi
printf '{}\n'
