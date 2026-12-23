#!/usr/bin/env bash
# MimicVault - 拡張機能の強制アンインストール (macOS)
# deploy/force-uninstall-extension.ps1 の macOS 版。処理の考え方は同じ:
# ポリシーに一時的に Extensions.Uninstall を追加し、Firefox を -headless で一度
# 起動して処理させることで、enterprise policy（force_installed）で入った拡張機能を
# 実際にプロファイルから削除させる（uninstall.sh から呼ばれる）。
# force_installed はポリシーが有効な間ロックし続けるだけで、ポリシーを消しても
# 既にインストール済みの拡張機能を遡って削除してはくれないため。
#
# macOS ではポリシーをユーザー単位の plist に置く（deploy/mac-policy.js。Issue #35）。
# 処理後は MimicVault が加えた項目だけを外し、他のポリシーは残す。
#
# 既知の簡略化: headless 起動後、固定で待ってから終了させる。Firefox が
# ポリシーを処理し終えるタイミングを確実に検知する手段がないための妥協
# （上限値: 12秒 + 正常終了への切り替え猶予2秒）。重い/遅い環境では間に合わず
# 失敗する可能性があり、その場合は about:addons からの手動削除に自然に
# フォールバックする（エラーにはならない）。アップグレードパス: 起動した
# Firefox プロセスを定期的に監視し、extensions.json から該当IDが消えたことを
# 検知してから終了させる方式に変更。
#
# Usage: force-uninstall-extension.sh [<Firefox.app>]   # 省略時は自動検出
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FIREFOX_APP="${1:-$("$SCRIPT_DIR/find-firefox.sh" || true)}"

if [[ -z "$FIREFOX_APP" || ! -d "$FIREFOX_APP" ]]; then
  echo "[WARN] Firefox が見つからないため拡張機能の強制削除をスキップします。"
  echo "       about:addons から手動で削除してください。"
  exit 0
fi
FIREFOX_BIN="$FIREFOX_APP/Contents/MacOS/firefox"

if ! node "$SCRIPT_DIR/mac-policy.js" uninstall-begin "$FIREFOX_APP"; then
  echo "[WARN] 一時ポリシーを書き込めませんでした。拡張機能の強制削除をスキップします。"
  exit 0
fi

echo "[INFO] 拡張機能を削除するため Firefox を一時的に終了します..."
# 対象の Firefox（実行ファイルのフルパス）だけを終了させ、通常版など別エディションは巻き込まない
pkill -f "$FIREFOX_BIN" >/dev/null 2>&1 || true
sleep 1

echo "[INFO] Firefox をヘッドレスで起動し、ポリシーを適用させています..."
"$FIREFOX_BIN" -headless -no-remote >/dev/null 2>&1 &
FIREFOX_PID=$!
sleep 12
if kill -0 "$FIREFOX_PID" 2>/dev/null; then
  kill "$FIREFOX_PID" 2>/dev/null || true
  sleep 2
fi
if kill -0 "$FIREFOX_PID" 2>/dev/null; then
  kill -9 "$FIREFOX_PID" 2>/dev/null || true
fi

node "$SCRIPT_DIR/mac-policy.js" uninstall-end "$FIREFOX_APP"
