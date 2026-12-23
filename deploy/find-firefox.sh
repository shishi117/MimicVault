#!/usr/bin/env bash
# MimicVault - Firefox インストール先自動検出 (macOS)
# deploy/install-policy.sh（policies 配置先）と deploy/force-uninstall-extension.sh
# （headless 起動用バイナリ）で共有するヘルパー。
# 見つかった Firefox.app のパスを標準出力に1行で返す。
# 見つからない場合は何も出力せず終了コード1で終わる。
# Linux は deploy/install-policy.sh が /etc/firefox/policies に固定配置する既存の
# 挙動のままで検出不要なため、ここでは macOS のみを対象にする。
set -uo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  exit 1
fi

for dir in "/Applications" "$HOME/Applications"; do
  for name in "Firefox Developer Edition.app" "Firefox.app" "Firefox ESR.app"; do
    candidate="$dir/$name"
    if [[ -x "$candidate/Contents/MacOS/firefox" ]]; then
      echo "$candidate"
      exit 0
    fi
  done
done

exit 1
