#!/usr/bin/env bash
# MimicVault companion app - ffmpeg バイナリ取得 (macOS)
#  0) 同梱先フォルダに既に ffmpeg があればスキップ
#  1) evermeet.cx の静的ビルド zip を作業用フォルダへダウンロード
#  2) unzip で展開（macOS 標準の解凍機能）
#  3) 展開フォルダ内の ffmpeg バイナリを companion/ に移動・実行権限付与
#  4) 作業用フォルダ（zipと展開結果）を削除
#
# 既知のリスク（コメントで明記）: Windows版(scripts/ffmpeg_deploy.bat)が使う
# gyan.dev のような「公式に近い安定した静的ビルド配布元」はmacOSには存在しない。
# evermeet.cx はコミュニティ運営の第三者サイトで、将来URLが変わる/配布が止まる
# 可能性がある。ダウンロードに失敗しても致命的エラーにはせず、警告のみで
# 正常終了する（companion/lib/ffmpeg.js は同梱 ffmpeg が無ければ PATH 上の
# ffmpeg にフォールバックする実装になっているため、同梱が無くても動作はする）。
# アップグレードパス: 社内でビルドしたffmpeg静的バイナリを別途ホストするか、
# Homebrew版（動的リンク）を同梱したい場合は依存ライブラリも一緒に配布する
# 対応が必要。
set -uo pipefail

DOWNLOAD_URL="https://evermeet.cx/ffmpeg/getrelease/ffmpeg/zip"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="$SCRIPT_DIR/../companion"
WORK_DIR="$(mktemp -d /tmp/mimicvault_ffmpeg_setup.XXXXXX)"
ZIP_FILE="$WORK_DIR/ffmpeg.zip"
EXTRACT_DIR="$WORK_DIR/extracted"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

echo "[0/4] ffmpeg の有無を確認中..."
if [[ -f "$DEST_DIR/ffmpeg" ]]; then
  echo "既に「$DEST_DIR/ffmpeg」が存在するため、取得をスキップします。"
  exit 0
fi

mkdir -p "$EXTRACT_DIR"

echo "[1/4] ffmpeg をダウンロード中..."
if ! curl -L -o "$ZIP_FILE" "$DOWNLOAD_URL"; then
  echo "[WARN] ダウンロードに失敗しました。ffmpeg の同梱をスキップします（PATH上のffmpegにフォールバックします）。"
  exit 0
fi

echo "[2/4] zip を展開中..."
if ! unzip -q -o "$ZIP_FILE" -d "$EXTRACT_DIR"; then
  echo "[WARN] 展開に失敗しました。ffmpeg の同梱をスキップします（PATH上のffmpegにフォールバックします）。"
  exit 0
fi

echo "[3/4] ffmpeg を検索して移動中..."
FFMPEG_PATH="$(find "$EXTRACT_DIR" -type f -name 'ffmpeg' -print -quit)"
if [[ -z "$FFMPEG_PATH" ]]; then
  echo "[WARN] 展開結果の中に ffmpeg が見つかりませんでした。配布元のフォルダ構成が変わった可能性があります。"
  echo "       ffmpeg の同梱をスキップします（PATH上のffmpegにフォールバックします）。"
  exit 0
fi

mv -f "$FFMPEG_PATH" "$DEST_DIR/ffmpeg"
chmod +x "$DEST_DIR/ffmpeg"
xattr -d com.apple.quarantine "$DEST_DIR/ffmpeg" 2>/dev/null || true

echo "[4/4] 完了"
echo ""
echo "「$DEST_DIR/ffmpeg」に配置しました。"
