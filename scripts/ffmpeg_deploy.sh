#!/usr/bin/env bash
# MimicVault companion app - ffmpeg バイナリ取得 (macOS)
#  0) 同梱先フォルダに このMacのCPU向けの ffmpeg が既にあればスキップ
#  1) Martin Riedl 氏のビルドサーバから CPU 種別に合った静的ビルド zip をダウンロード
#     （Apple Silicon = arm64 / Intel = amd64）
#  2) unzip で展開（macOS 標準の解凍機能）
#  3) 展開フォルダ内の ffmpeg バイナリを companion/ に移動・実行権限付与
#  4) 実際に起動できるか（ffmpeg -version）確認
#  作業用フォルダ（zipと展開結果）は終了時に削除する
#
# companion は同梱 ffmpeg のみを使う（PATH 上の ffmpeg は探さない）ため、
# 取得に失敗した場合はエラー終了してインストールを止める。
#
# CPU 種別の判定は scripts/companion-build.sh と同じく uname -m を使う
# （Rosetta 上のターミナルでは両方とも Intel 版になり、揃って Rosetta で動く）。
#
# 既知のリスク: Windows版(scripts/ffmpeg_deploy.bat)が使う gyan.dev のような
# 「公式に近い安定した静的ビルド配布元」はmacOSには存在しない。以前使っていた
# evermeet.cx は Intel 版のみで Apple Silicon 向けを提供しない方針のため、
# Intel/Apple Silicon 両方を配布している ffmpeg.martin-riedl.de（ffmpeg.org の
# ダウンロードページからも案内されている個人運営のビルドサーバ）に変更した。
# 個人運営のため URL 変更・配布停止の可能性があり、"latest" 用 URL にはチェックサムが
# 公開されていないので改ざん検証もできない。アップグレードパス: 社内でビルドした
# ffmpeg 静的バイナリを別途ホストし、SHA-256 を固定して検証する。
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="$SCRIPT_DIR/../companion"
DEST="$DEST_DIR/ffmpeg"

case "$(uname -m)" in
  arm64)  CPU="arm64";  RIEDL_ARCH="arm64" ;;
  x86_64) CPU="x86_64"; RIEDL_ARCH="amd64" ;;
  *) echo "[ERROR] 未対応のアーキテクチャです: $(uname -m)"; exit 1 ;;
esac
DOWNLOAD_URL="https://ffmpeg.martin-riedl.de/redirect/latest/macos/$RIEDL_ARCH/release/ffmpeg.zip"

echo "[0/4] ffmpeg の有無を確認中..."
if [[ -f "$DEST" ]]; then
  # 旧版（evermeet.cx の Intel 版）が残っている Apple Silicon 機では取り直す
  if file -b "$DEST" | grep -q "$CPU"; then
    echo "既に「${DEST}」($CPU) が存在するため、取得をスキップします。"
    exit 0
  fi
  echo "既存の「${DEST}」は $CPU 向けではないため、取り直します。"
  rm -f "$DEST"
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/mimicvault_ffmpeg_setup.XXXXXX")"
ZIP_FILE="$WORK_DIR/ffmpeg.zip"
EXTRACT_DIR="$WORK_DIR/extracted"
trap 'rm -rf "$WORK_DIR"' EXIT
mkdir -p "$EXTRACT_DIR"

fail() {
  echo "[ERROR] $1"
  echo "        手動で $CPU 向けの ffmpeg を入手し「${DEST}」に置いてから、再度実行してください。"
  exit 1
}

echo "[1/4] ffmpeg ($RIEDL_ARCH) をダウンロード中..."
curl -fL -o "$ZIP_FILE" "$DOWNLOAD_URL" || fail "ダウンロードに失敗しました: $DOWNLOAD_URL"

echo "[2/4] zip を展開中..."
unzip -q -o "$ZIP_FILE" -d "$EXTRACT_DIR" || fail "展開に失敗しました。"

echo "[3/4] ffmpeg を検索して移動中..."
FFMPEG_PATH="$(find "$EXTRACT_DIR" -type f -name 'ffmpeg' -print -quit)"
[[ -n "$FFMPEG_PATH" ]] || fail "展開結果の中に ffmpeg が見つかりませんでした。配布元のフォルダ構成が変わった可能性があります。"
mv -f "$FFMPEG_PATH" "$DEST"
chmod +x "$DEST"
xattr -d com.apple.quarantine "$DEST" 2>/dev/null || true

echo "[4/4] 起動確認中..."
if ! "$DEST" -version >/dev/null 2>&1; then
  rm -f "$DEST"
  fail "取得した ffmpeg がこのMacで起動できませんでした。"
fi

echo ""
echo "「${DEST}」に配置しました ($CPU)。"
