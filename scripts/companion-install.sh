#!/usr/bin/env bash
# MimicVault companion app - インストーラ (macOS)
# scripts/companion-install.bat の macOS 版。
# companion/mimic-vault-bin（コンパイル済みゼロ依存バイナリ）があればそれを、
# 無ければ companion/mimic-vault（既存の node 実行スクリプト）にフォールバック
# する（Windows版の mimic-vault.exe → mimic-vault.bat の優先順と同じ構造）。
# Native Messaging マニフェストの配置先はレジストリ不要で companion/install.sh
# と同じ（Firefox がマニフェストファイルを直接読むため）。
#
# Usage: scripts/companion-install.sh [<mimic-vault-bin/mimic-vault + native-manifest.json を含むフォルダ>]
#   引数省略時は companion/ を対象にする。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${1:-$SCRIPT_DIR/../companion}"
TARGET_DIR="$(cd "$TARGET_DIR" && pwd)"

BIN_PATH="$TARGET_DIR/mimic-vault-bin"
SCRIPT_WRAPPER="$TARGET_DIR/mimic-vault"
MANIFEST_TEMPLATE="$TARGET_DIR/native-manifest.json"

echo "=== MimicVault companion app installer (macOS) ==="
echo "companion dir: $TARGET_DIR"

if [[ -f "$BIN_PATH" ]]; then
  WRAPPER="$BIN_PATH"
  chmod +x "$WRAPPER"
elif [[ -f "$SCRIPT_WRAPPER" ]]; then
  WRAPPER="$SCRIPT_WRAPPER"
  chmod +x "$WRAPPER"
else
  echo "[ERROR] mimic-vault-bin も mimic-vault も見つかりません。"
  exit 1
fi
echo "host: $WRAPPER"

if [[ -x "$TARGET_DIR/ffmpeg" ]]; then
  echo "[OK] ffmpeg: bundled"
elif command -v ffmpeg &>/dev/null; then
  echo "[OK] ffmpeg: found on PATH"
else
  echo "[WARN] ffmpeg not found (neither bundled nor on PATH). HLS->MP4 conversion will fail."
fi

NM_HOSTS_DIR="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts"
mkdir -p "$NM_HOSTS_DIR"
MANIFEST_DEST="$NM_HOSTS_DIR/mimic_vault.json"

sed "s|__COMPANION_PATH__|$WRAPPER|g" "$MANIFEST_TEMPLATE" > "$MANIFEST_DEST"
echo "[OK] Manifest placed: $MANIFEST_DEST"

echo ""
echo "=== Installation complete ==="
echo "Manifest: $MANIFEST_DEST"
echo ""
echo "Restart Firefox to enable the companion indicator in the extension popup."
