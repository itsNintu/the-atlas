#!/bin/sh
# Start Bun in the trusted plugin folder. Project .env and bunfig files do
# not get to change the credential, state directory or hook code.
dir=$(CDPATH= cd -P "$(dirname "$0")" && pwd) || exit 0
cd "$dir" || exit 0
base="${XDG_CONFIG_HOME:-$HOME/.config}/the-atlas/claude-code"
for b in "$base/bun" "$HOME/.local/share/mise/installs/bun/1.4.4/bin/bun" "$(command -v bun 2>/dev/null)" "$HOME/.bun/bin/bun" /usr/local/bin/bun /opt/homebrew/bin/bun; do
  case "$b" in /*) ;; *) continue ;; esac
  if [ -x "$b" ] && [ "$("$b" --version 2>/dev/null)" = "1.4.4" ]; then
    exec "$b" --no-env-file "$dir/atlas.ts" "$@"
  fi
done
exit 0
