#!/usr/bin/env bash
# MimicVault - アンインストーラ (macOS)
# scripts/install.sh（companion-setup.sh + deploy/install-policy.sh）が
# セットアップした内容を元に戻す。このリポジトリ内には触れない
# （companion/mimic-vault-bin 等）。外部に置かれたファイルのみ削除する:
#   1. companion アプリの Native Messaging ホストマニフェスト
#      (~/Library/Application Support/Mozilla/NativeMessagingHosts/mimic_vault.json)
#   2. Firefox の enterprise policy（ユーザー単位の plist にある MimicVault の項目）+ XPI (~/.mimicvault)
# 拡張機能自体も、policy のロック解除だけでなく
# deploy/force-uninstall-extension.sh で実際にプロファイルから強制削除する。
#
# Usage: scripts/uninstall.sh [<Firefox.app>]   # 省略時は自動検出
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$SCRIPT_DIR/../deploy"

FIREFOX_APP="${1:-$("$DEPLOY_DIR/find-firefox.sh" || true)}"
NM_MANIFEST="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts/mimic_vault.json"
XPI_DIR="$HOME/.mimicvault"

echo "=== MimicVault uninstaller (macOS) ==="

echo ""
echo "=== [1/2] Companion app Native Messaging host ==="
if [[ -f "$NM_MANIFEST" ]]; then
  rm -f "$NM_MANIFEST"
  echo "[OK] Manifest removed: $NM_MANIFEST"
else
  echo "[INFO] Manifest not found: $NM_MANIFEST"
fi

echo ""
echo "=== [2/2] Firefox extension policy ==="
# 旧方式（Firefox.app の中の policies.json）が残っていると、強制削除中も
# force_installed で入れ直されてしまうため、先に消す
LEGACY_DIR="$FIREFOX_APP/Contents/Resources/distribution"
LEGACY_POLICY="$LEGACY_DIR/policies.json"
if [[ -n "$FIREFOX_APP" && -f "$LEGACY_POLICY" ]] && grep -q 'mimicvault@local' "$LEGACY_POLICY"; then
  if rm -f "$LEGACY_POLICY"; then
    echo "[OK] Legacy policy removed: $LEGACY_POLICY"
  else
    "$DEPLOY_DIR/policy-write-help.sh" "$LEGACY_DIR"
  fi
fi
"$DEPLOY_DIR/force-uninstall-extension.sh" "$FIREFOX_APP"

if [[ -d "$XPI_DIR" ]]; then
  rm -rf "$XPI_DIR"
  echo "[OK] XPI folder removed: $XPI_DIR"
else
  echo "[INFO] XPI folder not found: $XPI_DIR"
fi

echo ""
echo "=== Done ==="
echo "MimicVault should already be gone from about:addons (step 2 above force-"
echo "removed it via a temporary Firefox headless run)."
echo ""
echo "If it still appears after restarting Firefox, the headless removal step"
echo "likely did not finish in time, or Firefox was not where this script"
echo "expected. In that case Firefox is no longer enforcing the"
echo "policy install, but it can leave the extension sitting in your profile"
echo "as a normal, removable add-on."
echo "Remove it by hand: open about:addons, find MimicVault, click its menu"
echo "button, and choose Remove."
