#!/usr/bin/env bash
# MimicVault - 前提ツール（Node.js/npm, Bun）の導入チェック (macOS / Linux)
# scripts/prerequisite-setup.bat の macOS/Linux 版。
# Homebrew があれば使って導入し、無ければ手動導入の案内を表示して終了する
# （winget 相当の自動導入を強制はしない）。導入済みなら npm install のみ行う。
# Usage: scripts/prerequisite-setup.sh
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

echo "=== Node.js / npm の確認 ==="
if ! command -v node &>/dev/null; then
  if command -v brew &>/dev/null; then
    echo "[INFO] Node.js が見つかりません。Homebrew で導入します..."
    if ! brew install node; then
      echo "[ERROR] brew install node に失敗しました。https://nodejs.org/ から手動でインストールしてください。"
      exit 1
    fi
  else
    echo "[ERROR] Node.js が見つかりません。以下のいずれかの方法で導入してください。"
    echo "        - Homebrew: brew install node"
    echo "        - 公式サイト: https://nodejs.org/"
    exit 1
  fi
else
  echo "[OK] Node.js found: $(node --version)"
fi

echo ""
echo "=== Bun の確認 ==="
if ! command -v bun &>/dev/null; then
  if command -v brew &>/dev/null; then
    echo "[INFO] Bun が見つかりません。Homebrew で導入します..."
    if ! brew install bun; then
      echo "[ERROR] brew install bun に失敗しました。https://bun.sh/ から手動でインストールしてください。"
      exit 1
    fi
  else
    echo "[ERROR] Bun が見つかりません。以下のいずれかの方法で導入してください。"
    echo "        - Homebrew: brew install bun"
    echo "        - 公式インストールコマンド: curl -fsSL https://bun.sh/install | bash"
    exit 1
  fi
else
  echo "[OK] Bun found: $(bun --version)"
fi

echo ""
if ! npm install; then
  echo ""
  echo "[ERROR] npm install に失敗しました。上記のエラーを確認してください。"
  exit 1
fi
echo ""
echo "[OK] npm install complete."
npx web-ext --version
