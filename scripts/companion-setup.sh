#!/usr/bin/env bash
# MimicVault companion app - 再ビルド + 再インストール (macOS)
# Firefox を終了し、../companion/app.js から mimic-vault-bin を再ビルドして
# Firefox に再登録する（../companion/ を対象）。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPANION_DIR="$SCRIPT_DIR/../companion"

# 対象の Firefox だけを終了させる（通常版など別エディションは巻き込まない）
FIREFOX_APP="$("$SCRIPT_DIR/../deploy/find-firefox.sh" || true)"
if [[ -n "$FIREFOX_APP" ]]; then
  pkill -f "$FIREFOX_APP/Contents/MacOS/firefox" >/dev/null 2>&1 || true
fi

rm -f "$COMPANION_DIR/mimic-vault-bin"

"$SCRIPT_DIR/ffmpeg_deploy.sh"
"$SCRIPT_DIR/companion-build.sh"
"$SCRIPT_DIR/companion-install.sh" "$COMPANION_DIR"
