# macOS インストーラ対応 引き継ぎメモ

## 1. 概要

これまでインストール／アンインストールは `scripts/*.bat` と `deploy/*.ps1` で一括実行しており、
Windows でしか使えなかった（UAC 昇格・レジストリ・`%APPDATA%`・`winget`・`C:\Program Files\...` 固定パス等に依存）。
これを Windows と macOS の両方でインストールできるようにする対応。

- ブランチ: `feature/mac-installer`（push 済み）
- 実装コミット: `18ce7df`（feat: macOS install/uninstall対応のスクリプト一式を追加）
- PR: **未作成**（Gitルール上、PR は依頼があった場合のみ作成）

Windows 側の `.bat` / `.ps1` には手を入れていない（既存動作はそのまま）。

---

## 2. 完了した作業

### 2.1 採用した方針（ユーザー確認済み）

| 論点 | 決定 |
|---|---|
| macOS の companion 配布形態 | Windows と同じ**ゼロ依存バイナリ**（Bun でコンパイル＋ffmpeg 同梱） |
| macOS のアンインストール | Windows と同等。headless Firefox による**拡張機能の強制削除**まで行う |
| 前提ツール（Node.js / Bun）導入 | **Homebrew があれば使う**、無ければ手動導入を案内して終了 |

あわせて以下を原則とした。
- Windows の構成（オーケストレータが各ステップのスクリプトを順に呼ぶ）に揃える
- JSON 操作は `jq` 等を新規導入せず、必須ツールの **node** を使う
- Firefox 検出ロジックは共通ヘルパー1箇所にまとめる

### 2.2 新規ファイル（すべて実行権限 755 でコミット済み）

| ファイル | 役割 | 対応する Windows 側 |
|---|---|---|
| `scripts/install.sh` | 一括セットアップ（下3つを順に呼び、最後に Firefox を起動） | `scripts/install.bat` |
| `scripts/uninstall.sh` | 一括アンインストール（マニフェスト削除 → 強制削除 → policies.json 削除 → `~/.mimicvault` 削除） | `scripts/uninstall.bat` |
| `scripts/prerequisite-setup.sh` | Node.js / Bun の確認・導入（brew）→ `npm install` | `scripts/prerequisite-setup.bat` |
| `scripts/companion-setup.sh` | Firefox 終了 → ffmpeg 取得 → ビルド → インストール | `scripts/companion-setup.bat` |
| `scripts/companion-build.sh` | `bun build --compile --target=bun-darwin-arm64/x64` で `companion/mimic-vault-bin` を生成 | `scripts/companion-build.bat` |
| `scripts/ffmpeg_deploy.sh` | ffmpeg.martin-riedl.de から CPU 種別（arm64/amd64）に合った静的 ffmpeg を取得し `companion/ffmpeg` に配置・起動確認 | `scripts/ffmpeg_deploy.bat` |
| `scripts/companion-install.sh` | Native Messaging マニフェストを `~/Library/Application Support/Mozilla/NativeMessagingHosts/mimic_vault.json` に配置。`mimic-vault-bin` 優先、無ければ既存の `companion/mimic-vault`（node 実行スクリプト）にフォールバック | `scripts/companion-install.bat` |
| `deploy/find-firefox.sh` | `/Applications`・`~/Applications` から Firefox.app を検出する共通ヘルパー | `deploy/find-firefox.ps1` |
| `deploy/force-uninstall-extension.sh` | policies.json に一時的に `Extensions.Uninstall` を追加 → headless Firefox 起動 → 元に戻す | `deploy/force-uninstall-extension.ps1` |

`scripts/firefox-policy-install.bat` 相当の `.sh` は**作っていない**。Windows が `.bat` と `.ps1` を分けているのは
cmd.exe の文字化け回避のためで bash には不要なため、`scripts/install.sh` から既存の `deploy/install-policy.sh` を直接呼んでいる。

### 2.3 既存ファイルの修正

| ファイル | 内容 |
|---|---|
| `deploy/install-policy.sh` | macOS の policies 配置先決定を `deploy/find-firefox.sh` 経由に変更（検出失敗時は従来の Developer Edition 既定パス） |
| `README.md` | macOS の一括インストール（`scripts/install.sh`）とアンインストール（`scripts/uninstall.sh`）を追記 |
| `docs/初期設定手順.md` | 「対象は Windows のみ」を削除し、全章で macOS 手順を Windows と並記 |
| `docs/コンパニオンアプリ.md` | 配布形態を「exe版のみ」→「コンパイル済みバイナリ（Win: `mimic-vault.exe` / Mac: `mimic-vault-bin`）」に更新。macOS のアンインストール手順を更新 |
| `companion/install.sh`, `companion/mimic-vault` | 実行権限を付与（中身は変更なし） |

### 2.4 実施済みの検証（Linux のクラウド環境で可能な範囲）

- 新規・修正した全 `.sh` に対して `bash -n` で構文チェック → すべて OK
- `force-uninstall-extension.sh` の policies.json 書き換えロジックを単体で実行し、
  `mimicvault@local` だけが `ExtensionSettings` から除かれ、他のポリシーが保持され、
  `Extensions.Uninstall` に ID が追加されることを確認

**macOS 実機での動作確認は未実施**（次章参照）。

---

## 3. 既知のリスク・制約

スクリプト内にもコメント（「既知の簡略化」「既知のリスク」）として記載済み。

| 対象 | 内容 | 回避策・アップグレードパス |
|---|---|---|
| `scripts/companion-build.sh` | ビルドしたマシンと同じ CPU アーキ（Apple Silicon / Intel）でしか動かないバイナリになる | 両アーキでビルドし `lipo -create` で universal バイナリ化 |
| `scripts/ffmpeg_deploy.sh` | macOS には gyan.dev のような安定した静的 ffmpeg 配布元が無く、個人運営の ffmpeg.martin-riedl.de（`/redirect/latest/macos/{arm64,amd64}/release/ffmpeg.zip`）に依存。URL 変更・配布停止の可能性あり、latest 用のチェックサムも非公開（以前の evermeet.cx は Intel 版のみのため変更） | 失敗時はエラー終了（companion は同梱 ffmpeg しか使わないため）。手動で `companion/ffmpeg` に置けば再実行で通る。将来は社内ホスト + SHA-256 固定 |
| ffmpeg 同梱の効き方 | 同梱 ffmpeg はコンパイル済みバイナリの横（`process.execPath` 基準）か、script-mode では `app.js` の横を探す。PATH 上の ffmpeg は探さない（Firefox から起動されると PATH が最小限で当てにならないため） | 仕様どおり |
| 配布時の Gatekeeper | 署名・公証なし。quarantine 属性の解除（`xattr -d com.apple.quarantine`）は案内のみ（`ffmpeg_deploy.sh` は取得した ffmpeg に対して自動実行） | 広く配布する場合は Apple Developer ID での署名・公証 |
| `deploy/force-uninstall-extension.sh` | headless Firefox は固定 12 秒待って終了（Windows 版と同じ簡略化）。遅い環境では削除が間に合わない | 間に合わなければ about:addons から手動削除にフォールバック |
| `.app` 内への policies.json 配置 | Windows のような自動昇格は行わない。`/Applications/*.app/Contents/Resources/distribution` に書けない場合（権限不足 / macOS 13 以降のアプリ管理保護）はエラーで止まり、`deploy/policy-write-help.sh` が原因ごとの解決手順（`sudo chown` / アプリ管理の許可）を表示する。コード署名が崩れる・Firefox 更新で消える可能性も残る | 恒久対応は plist 方式への切り替え（Issue #35） |
| script-mode の node | `companion/mimic-vault` は Firefox が渡す最小 PATH を Homebrew の既定場所（`/opt/homebrew/bin`, `/usr/local/bin`）で補う。nvm 等の node は見つからない | インストール時に node の絶対パスを埋め込む |

---

## 4. 今後の開発ステップ

### 4.1 最優先: macOS 実機での動作確認

クラウド環境は Linux のため Firefox を使った確認ができていない。Mac 実機で以下を確認する。

1. 準備: `git checkout feature/mac-installer`、念のため `chmod +x scripts/*.sh deploy/*.sh`
2. **インストール**: Node.js / Bun が未導入の Mac で `./scripts/install.sh` を実行
   - Homebrew あり／なしそれぞれで、前提ツール導入の挙動が想定どおりか
   - `companion/mimic-vault-bin` と `companion/ffmpeg` が生成されるか（ffmpeg.martin-riedl.de の取得が成功し、Apple Silicon では arm64 版になっているか: `file companion/ffmpeg`）
   - policies.json の書き込みで `sudo` が必要になるか。必要な場合の案内がわかりやすいか
3. **動作確認**: Firefox 再起動後
   - `about:addons` に MimicVault が「企業ポリシーにより追加」として表示されるか（事前に `xpinstall.signatures.required=false`）
   - 拡張ポップアップの companion インジケータ（⚡）が緑になるか
   - HLS → MP4 変換が成功するか（テスト URL は `docs/その他.md`）
   - `mimic-vault-bin` を消して `./scripts/companion-install.sh` を再実行し、script-mode フォールバックでも接続できるか
4. **アンインストール**: `./scripts/uninstall.sh` を実行
   - about:addons から MimicVault が消えるか（headless 強制削除が 12 秒で間に合うか）
   - `~/Library/Application Support/Mozilla/NativeMessagingHosts/mimic_vault.json`・policies.json・`~/.mimicvault` が消えるか

問題が出た場合の主な切り分け先:
- Firefox が見つからない → `deploy/find-firefox.sh`（アプリ名の候補: `Firefox Developer Edition.app` / `Firefox.app` / `Firefox ESR.app`）
- ffmpeg が取れない → `scripts/ffmpeg_deploy.sh` の `DOWNLOAD_URL`・展開後のファイル構成
- ビルド失敗・起動しない → `scripts/companion-build.sh` のアーキ判定（`uname -m`）、Gatekeeper による実行ブロック

### 4.2 その後

- 実機確認で見つかった不具合の修正（修正は `feature/mac-installer` 上で継続）
- 必要に応じて `companion/install.sh` の `grep -oP` 問題の修正、または旧スクリプトの扱い整理
- 動作確認が済んだら、依頼に応じて `main` への PR を作成
- 必要になった場合のみ: universal バイナリ化、コード署名・公証、ffmpeg 配布元の見直し

---

## 5. 参考: 作業ルール

- `.claude/rules/` の `Gitルール.md`（コミット・push は自動で可、PR は依頼時のみ）、`コーディング規約.md`（YAGNI・最小差分・既存再利用・簡略化はコメントで上限とアップグレードパスを明記）に従うこと
