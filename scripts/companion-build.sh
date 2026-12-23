#!/usr/bin/env bash
# MimicVault companion app - ビルドスクリプト (macOS)
# ../companion/app.js を単一バイナリ ../companion/mimic-vault-bin にコンパイルする
# （Node.js 不要で実行できる。Windows版の mimic-vault.exe に相当）。
#
# 前提: Bun 導入済み（ビルドするマシンのみ。配布先には不要）。
#
# 既知の簡略化: ビルドを実行したマシンのアーキテクチャ（Apple Silicon なら
# bun-darwin-arm64、Intel なら bun-darwin-x64）向けの単一バイナリのみを作る。
# 上限値: 異なるアーキのMacで配布する場合は動作しない。アップグレードパス:
# 両アーキで本スクリプトを実行し、`lipo -create` で universal バイナリに
# 結合する。
#
# Run: scripts/companion-build.sh
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPANION_DIR="$SCRIPT_DIR/../companion"

if ! command -v bun &>/dev/null; then
  echo "[ERROR] bun not found. Install it from https://bun.sh/"
  exit 1
fi

case "$(uname -m)" in
  arm64)  BUN_TARGET="bun-darwin-arm64" ;;
  x86_64) BUN_TARGET="bun-darwin-x64" ;;
  *) echo "[ERROR] 未対応のアーキテクチャです: $(uname -m)"; exit 1 ;;
esac

echo "=== Building mimic-vault-bin (target: $BUN_TARGET) ==="
if ! bun build "$COMPANION_DIR/app.js" --compile --target="$BUN_TARGET" --outfile "$COMPANION_DIR/mimic-vault-bin"; then
  echo "[ERROR] Build failed."
  exit 1
fi

echo ""
echo "[OK] mimic-vault-bin created in companion/."
echo ""
echo "Next steps:"
echo "  1. Put ffmpeg in companion/ (for a zero-dependency build; see scripts/ffmpeg_deploy.sh)"
echo "  2. Run scripts/companion-install.sh to register with Firefox"
echo ""
