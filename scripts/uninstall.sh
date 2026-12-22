#!/usr/bin/env bash
# MimicVault - アンインストーラ (macOS)
# scripts/install.sh（companion-setup.sh + deploy/install-policy.sh）が
# セットアップした内容を元に戻す。このリポジトリ内には触れない
# （companion/mimic-vault-bin 等）。外部に置かれたファイルのみ削除する:
#   1. companion アプリの Native Messaging ホストマニフェスト
#      (~/Library/Application Support/Mozilla/NativeMessagingHosts/mimic_vault.json)
#   2. Firefox の enterprise policy (policies.json) + XPI (~/.mimicvault)
# 拡張機能自体も、policy のロック解除だけでなく
# deploy/force-uninstall-extension.sh で実際にプロファイルから強制削除する。
#
# Usage: scripts/uninstall.sh ["<Firefox.app>/Contents/Resources/distribution"]
#   省略時は自動検出（失敗時は Firefox Developer Edition の既定パスにフォールバック）。
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$SCRIPT_DIR/../deploy"

DIST_DIR="${1:-}"
if [[ -z "$DIST_DIR" ]]; then
  FIREFOX_APP="$("$DEPLOY_DIR/find-firefox.sh" || true)"
  if [[ -n "$FIREFOX_APP" ]]; then
    DIST_DIR="$FIREFOX_APP/Contents/Resources/distribution"
  else
    DIST_DIR="/Applications/Firefox Developer Edition.app/Contents/Resources/distribution"
  fi
fi
POLICY_FILE="$DIST_DIR/policies.json"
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
"$DEPLOY_DIR/force-uninstall-extension.sh" "$DIST_DIR"
if [[ ! -f "$POLICY_FILE" ]]; then
  echo "[INFO] Policy file not found: $POLICY_FILE"
elif grep -q 'mimicvault@local' "$POLICY_FILE"; then
  if rm -f "$POLICY_FILE"; then
    echo "[OK] Policy removed: $POLICY_FILE"
  else
    "$DEPLOY_DIR/policy-write-help.sh" "$DIST_DIR"
  fi
else
  echo "[INFO] Policy file exists but does not reference MimicVault, leaving it as is."
fi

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
echo "likely did not finish in time, or Firefox/policies.json was not where"
echo "this script expected. In that case Firefox is no longer enforcing the"
echo "policy install, but it can leave the extension sitting in your profile"
echo "as a normal, removable add-on."
echo "Remove it by hand: open about:addons, find MimicVault, click its menu"
echo "button, and choose Remove."
