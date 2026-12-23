#!/usr/bin/env bash
# MimicVault - policies ディレクトリに書き込めなかったときの案内表示 (macOS / Linux)
# deploy/install-policy.sh・deploy/force-uninstall-extension.sh・scripts/uninstall.sh
# で共有するヘルパー。
#
# 既知の制約（Issue #35）: macOS では Firefox.app の中
# （Contents/Resources/distribution）に policies.json を置く方式のため、
# macOS 13 以降のアプリ管理保護で拒否される・アプリのコード署名が崩れる・
# Firefox 更新で消える可能性がある。アップグレードパス: defaults コマンド /
# 構成プロファイル（plist）でポリシーを配る方式へ切り替える。
#
# Usage: policy-write-help.sh <PoliciesDir>
DIR="${1:-}"

echo "[ERROR] 「${DIR}」に書き込めませんでした。次の方法で解決してから再実行してください。"
echo ""
echo "  ■ エラーに「Permission denied」と出ている場合（書き込み権限が無い）"
echo "    次の2行でフォルダを作り、自分のユーザーに書き込み権限を渡してください（管理者パスワードを聞かれます）。"
echo "    スクリプト全体を sudo で動かすと、ビルド成果物などが root 所有になるため勧めません。"
echo "      sudo mkdir -p \"$DIR\""
echo "      sudo chown \"$USER\" \"$DIR\""
if [[ "$(uname -s)" == "Darwin" ]]; then
  echo ""
  echo "  ■ エラーに「Operation not permitted」と出ている場合（macOS 13 以降のアプリ管理保護）"
  echo "    sudo では解決しません。システム設定 → プライバシーとセキュリティ → アプリ管理 で、"
  echo "    このスクリプトを実行しているアプリ（ターミナル等）をオンにしてください。"
  echo "    オンにした後はそのアプリを一度終了して開き直してから再実行してください（開き直すまで反映されません）。"
  echo ""
  echo "  ※ Firefox の更新で policies.json が消えることがあります。更新後に MimicVault が"
  echo "    about:addons から消えた場合は、インストールをもう一度実行してください。"
fi
