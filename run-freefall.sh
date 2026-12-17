#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$ROOT/windows-app"

cd "$APP_DIR"
if [ ! -d dist ]; then
  npm run build
fi

exec ./node_modules/.bin/electron --no-sandbox "$APP_DIR/electron/main.cjs" "$@"
