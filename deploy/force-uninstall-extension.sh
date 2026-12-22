#!/usr/bin/env bash
# MimicVault - 拡張機能の強制アンインストール (macOS / Linux)
# deploy/force-uninstall-extension.ps1 の macOS/Linux 版。処理内容は同じ:
# policies.json に一時的に Extensions.Uninstall を追加し、Firefox を -headless
# で一度起動して処理させることで、enterprise policy（force_installed）で入った
# 拡張機能を実際にプロファイルから削除させる（uninstall.sh から呼ばれる）。
# force_installed はポリシーが有効な間ロックし続けるだけで、policies.json を
# 消しても既にインストール済みの拡張機能を遡って削除してはくれないため。
#
# 処理後は policies.json を元の内容に戻す（他の企業ポリシーが同ファイルに
# 混在していても壊さないようにするため）。uninstall.sh 側の既存処理
# （policies.json 自体の削除判定）はこのスクリプトの後に続けて行われる。
#
# JSON の読み書きは jq 等を新規導入せず、必須ツールとして既にある node を使う。
#
# 既知の簡略化: headless 起動後、固定で待ってから終了させる。Firefox が
# ポリシーを処理し終えるタイミングを確実に検知する手段がないための妥協
# （上限値: 12秒 + 正常終了への切り替え猶予2秒）。重い/遅い環境では間に合わず
# 失敗する可能性があり、その場合は about:addons からの手動削除に自然に
# フォールバックする（エラーにはならない）。アップグレードパス: 起動した
# Firefox プロセスを定期的に監視し、extensions.json から該当IDが消えたことを
# 検知してから終了させる方式に変更。
#
# Usage: force-uninstall-extension.sh <DistDir>
set -uo pipefail

EXT_ID='mimicvault@local'
DIST_DIR="${1:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -z "$DIST_DIR" ]]; then
  echo "[WARN] DistDir が指定されていません。拡張機能の強制削除をスキップします。"
  exit 0
fi

OS="$(uname -s)"
if [[ "$OS" == "Darwin" ]]; then
  FIREFOX_APP="$("$SCRIPT_DIR/find-firefox.sh" || true)"
  if [[ -z "$FIREFOX_APP" ]]; then
    echo "[WARN] Firefox が見つからないため拡張機能の強制削除をスキップします。"
    echo "       about:addons から手動で削除してください。"
    exit 0
  fi
  FIREFOX_BIN="$FIREFOX_APP/Contents/MacOS/firefox"
else
  FIREFOX_BIN="$(command -v firefox || true)"
  if [[ -z "$FIREFOX_BIN" ]]; then
    echo "[WARN] Firefox が見つからないため拡張機能の強制削除をスキップします。"
    echo "       about:addons から手動で削除してください。"
    exit 0
  fi
fi

POLICY_FILE="$DIST_DIR/policies.json"
ORIGINAL_EXISTED=0
ORIGINAL_CONTENT=""
if [[ -f "$POLICY_FILE" ]]; then
  ORIGINAL_EXISTED=1
  ORIGINAL_CONTENT="$(cat "$POLICY_FILE")"
fi

# 書き込めるか先に確かめる（-w ではアプリ管理保護による拒否を検知できないため実際に touch する）
if ! { mkdir -p "$DIST_DIR" && touch "$POLICY_FILE"; }; then
  "$SCRIPT_DIR/policy-write-help.sh" "$DIST_DIR"
  echo "       拡張機能の強制削除をスキップします。"
  exit 0
fi
# 確認用に作った空ファイルは消す（元から無かった場合のみ）
[[ "$ORIGINAL_EXISTED" == "1" ]] || rm -f "$POLICY_FILE"

# 既存内容（他の企業ポリシーを含む可能性がある）を保持したまま
# Extensions.Uninstall だけ追加する。force_installed指定が残っていると
# Uninstallアクションと相殺されるため、ExtensionSettings側の対象IDだけを
# 一時的に取り除く（他のIDの設定は保持）。
if ! ORIGINAL_CONTENT="$ORIGINAL_CONTENT" EXT_ID="$EXT_ID" POLICY_FILE="$POLICY_FILE" node -e '
  const fs = require("fs");
  const extId = process.env.EXT_ID;
  const raw = process.env.ORIGINAL_CONTENT;
  let json = {};
  if (raw) {
    try { json = JSON.parse(raw); } catch (e) {
      console.error("[WARN] 既存の policies.json を解析できませんでした。拡張機能の強制削除をスキップします。");
      process.exit(1);
    }
  }
  json.policies = json.policies || {};
  if (json.policies.ExtensionSettings) {
    delete json.policies.ExtensionSettings[extId];
  }
  json.policies.Extensions = json.policies.Extensions || {};
  const uninstall = new Set(json.policies.Extensions.Uninstall || []);
  uninstall.add(extId);
  json.policies.Extensions.Uninstall = Array.from(uninstall);
  fs.writeFileSync(process.env.POLICY_FILE, JSON.stringify(json, null, 2));
'; then
  exit 0
fi

# 書き込んだ一時ポリシーが実際に対象IDを含むことを確認してからFirefoxを起動する
# （壊れたJSONでheadless Firefoxを起動してしまう事故を防ぐ）。
if ! EXT_ID="$EXT_ID" POLICY_FILE="$POLICY_FILE" node -e '
  const fs = require("fs");
  const json = JSON.parse(fs.readFileSync(process.env.POLICY_FILE, "utf8"));
  const list = (json.policies && json.policies.Extensions && json.policies.Extensions.Uninstall) || [];
  process.exit(list.includes(process.env.EXT_ID) ? 0 : 1);
'; then
  echo "[WARN] 一時ポリシーの書き込み確認に失敗しました。拡張機能の強制削除をスキップします。"
  exit 0
fi
echo "[OK] 一時ポリシーを配置: $POLICY_FILE"

echo "[INFO] 拡張機能を削除するため Firefox を一時的に終了します..."
# macOS は対象の Firefox（実行ファイルのフルパス）だけを終了させ、別エディションの
# Firefox（通常版など）は巻き込まない。Linux は /usr/bin/firefox がラッパーで
# 実プロセスのパスと一致しないことが多いため、従来どおりプロセス名で終了させる。
if [[ "$OS" == "Darwin" ]]; then
  pkill -f "$FIREFOX_BIN" >/dev/null 2>&1 || true
else
  pkill -x firefox >/dev/null 2>&1 || true
fi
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

# 元の内容に戻す（他のポリシー設定を保持 / 元々無かったファイルなら削除）
if [[ "$ORIGINAL_EXISTED" == "1" ]]; then
  printf '%s' "$ORIGINAL_CONTENT" > "$POLICY_FILE"
  echo "[OK] policies.json を元の内容に復元しました: $POLICY_FILE"
else
  rm -f "$POLICY_FILE"
  echo "[OK] 一時ポリシーを削除しました: $POLICY_FILE"
fi
