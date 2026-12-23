#!/usr/bin/env bash
# MimicVault 拡張機能 — Firefox 永続インストール（enterprise policy）: macOS / Linux
#
# 実行内容:
#   1. web-ext で XPI をビルドし、~/.mimicvault/mimicvault.xpi に配置
#   2. deploy/policies.json（__XPI_PATH__ を実パスへ置換）の内容を Firefox のポリシーとして配る
#      （force_installed で永続追加 + プライベートウィンドウ許可）
#      - macOS: ユーザー単位の plist（defaults）に書き込む（deploy/mac-policy.js。sudo 不要）。
#               Firefox.app の中には書き込まない（アプリ管理保護・署名破損のため。Issue #35）
#      - Linux: policies ディレクトリへ policies.json をコピー
#   3. 未署名 XPI を使うため xpinstall.signatures.required=false の手動設定を案内
#
# 前提: ESR / Developer Edition（Release版は未署名を拒否）。node/npm 済み。
#
# 使い方:
#   macOS: ./deploy/install-policy.sh [<Firefox.app>]          # 省略時は自動検出
#   Linux: ./deploy/install-policy.sh [FIREFOX_POLICIES_DIR]   # 省略時は /etc/firefox/policies（要 sudo）

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TEMPLATE="$SCRIPT_DIR/policies.json"

echo "=== MimicVault 拡張機能 policy インストーラ ==="

# ── XPI の配置先（安定パス）─────────────────────────────────────────────────
XPI_DIR="$HOME/.mimicvault"
XPI_PATH="$XPI_DIR/mimicvault.xpi"
mkdir -p "$XPI_DIR"

# ── ビルド ──────────────────────────────────────────────────────────────────
echo "[..] web-ext build"
( cd "$REPO_ROOT" && npm run --silent build )
ZIP="$(ls -t "$REPO_ROOT"/web-ext-artifacts/*.zip | head -1)"
if [[ -z "${ZIP:-}" || ! -f "$ZIP" ]]; then
  echo "[ERROR] ビルド成果物 (web-ext-artifacts/*.zip) が見つかりません。"
  exit 1
fi
cp -f "$ZIP" "$XPI_PATH"
echo "[OK] XPI 配置: $XPI_PATH  ($(du -h "$XPI_PATH" | cut -f1))"

OS="$(uname -s)"
if [[ "$OS" == "Darwin" ]]; then
  # ── macOS: plist（ユーザー単位の defaults）に書き込む ──────────────────────
  FIREFOX_APP="${1:-$("$SCRIPT_DIR/find-firefox.sh" || true)}"
  if [[ -z "$FIREFOX_APP" || ! -d "$FIREFOX_APP" ]]; then
    echo "[ERROR] Firefox が見つかりません。第1引数で Firefox.app のパスを指定してください。"
    exit 1
  fi
  echo "[OK] 対象の Firefox: $FIREFOX_APP"
  node "$SCRIPT_DIR/mac-policy.js" install "$FIREFOX_APP" "$XPI_PATH"
  echo ""
  echo "=== 完了 ==="
else
  # ── Linux: policies.json を配置 ───────────────────────────────────────────
  case "$OS" in
    Linux) POLICIES_DIR="${1:-/etc/firefox/policies}" ;;
    *)     POLICIES_DIR="${1:-}"
           [[ -n "$POLICIES_DIR" ]] || { echo "[ERROR] 対応していない OS: ${OS}（第1引数で policies ディレクトリを指定してください）"; exit 1; } ;;
  esac
  echo "[i] policies 配置先: ${POLICIES_DIR}（別の Firefox を使う場合は第1引数で指定）"

  DEST="$POLICIES_DIR/policies.json"
  if ! { mkdir -p "$POLICIES_DIR" && sed "s|__XPI_PATH__|$XPI_PATH|g" "$TEMPLATE" > "$DEST"; }; then
    "$SCRIPT_DIR/policy-write-help.sh" "$POLICIES_DIR"
    exit 1
  fi
  echo "[OK] policies.json 配置: $DEST"
  echo ""
  echo "=== 完了 ==="
  echo "配置内容:"
  cat "$DEST"
fi
echo ""
echo "▼ 未署名 XPI を有効にする一度きりの手動設定（ESR / Developer Edition のみ）:"
echo "   about:config → xpinstall.signatures.required を false に設定"
echo "その後 Firefox を再起動すると、about:addons に MimicVault が"
echo "「企業ポリシーにより追加」として常駐します。about:policies でも確認できます。"
