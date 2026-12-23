#!/usr/bin/env bash
# MimicVault - セットアップ一括実行 (macOS)
# scripts/install.bat の macOS 版。このフォルダの各スクリプトを順に呼ぶだけで
# （ロジックは統合しない）:
#   1. prerequisite-setup.sh   - 前提ツール（Node.js/npm, Bun）+ npm install
#   2. companion-setup.sh      - companion アプリのビルド/インストール
#   3. deploy/install-policy.sh - 拡張機能を enterprise policy で永続化
#
# Windows版と異なり、macOSでは通常 sudo/管理者権限は不要（~/Library 配下は
# ユーザー権限で書ける）。/Applications/*.app 配下の distribution フォルダに
# 書き込めない場合のみ、deploy/install-policy.sh 自身がエラーで sudo を促す。
#
# Usage: scripts/install.sh ["<Firefox.app>/Contents/Resources/distribution"]
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR_ARG="${1:-}"

echo "=== [1/3] prerequisite-setup.sh (prerequisite tools) ==="
if ! "$SCRIPT_DIR/prerequisite-setup.sh"; then
  echo "[ERROR] prerequisite-setup.sh failed. Stopping."
  exit 1
fi

echo ""
echo "=== [2/3] companion-setup.sh (companion app build/install) ==="
if ! "$SCRIPT_DIR/companion-setup.sh"; then
  echo "[ERROR] companion-setup.sh failed. Stopping."
  exit 1
fi

echo ""
echo "=== [3/3] deploy/install-policy.sh (extension persistence) ==="
if ! "$SCRIPT_DIR/../deploy/install-policy.sh" "$DIST_DIR_ARG"; then
  echo "[ERROR] deploy/install-policy.sh failed. Stopping."
  exit 1
fi

echo ""
echo "=== All steps done ==="
FIREFOX_APP="$("$SCRIPT_DIR/../deploy/find-firefox.sh" || true)"
if [[ -n "$FIREFOX_APP" ]]; then
  open "$FIREFOX_APP" --args about:config about:debugging#/runtime/this-firefox about:addons
else
  echo "[WARN] Firefox install not found automatically. Start it manually."
fi
