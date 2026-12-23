# macOS 実機確認手順（feature/mac-installer）

`feature/mac-installer` の macOS 対応を、Apple Silicon（M1 以降）の Mac 実機で確認するための手順です。
クラウド環境（Linux）では Firefox と macOS 固有の動作を確認できないため、この手順で確認します。
各ステップの「期待する結果」と違う動きをした場合は、末尾の「結果記録」に書き残してください。

所要時間の目安: 30〜45 分

---

## 0. 事前準備

| 項目 | 内容 |
|---|---|
| Firefox | **Firefox Developer Edition** を `/Applications` にインストール済み（通常版は未署名の拡張機能を拒否するため不可） |
| Homebrew（Mac 用のツール管理アプリ） | 入っていれば Node.js / Bun を自動で導入する。無い場合は手動導入の案内が出て止まる |
| ネットワーク | `ffmpeg.martin-riedl.de`（ffmpeg の配布元）にアクセスできること |

```bash
git clone https://github.com/shishi117/MimicVault.git
```

```bash
cd MimicVault && git checkout feature/mac-installer
```

Firefox Developer Edition を一度起動し、`about:config` で `xpinstall.signatures.required` を `false` に
してから終了しておきます（未署名の拡張機能を許可する設定）。

---

## 1. インストール

```bash
./scripts/install.sh
```

**期待する結果**
- `[1/3]`〜`[3/3]` が順に進み、最後に `=== All steps done ===` が表示される
- 途中で `[ERROR]` が出た場合はそこで止まる（先に進まないことも確認ポイント）
- 最後に Firefox が `about:config` / `about:debugging` / `about:addons` を開いた状態で起動する

### 1-1. ffmpeg と companion が Apple Silicon 向けか

```bash
file companion/ffmpeg companion/mimic-vault-bin
```

```bash
./companion/ffmpeg -version | head -1
```

**期待する結果**
- 2つとも `Mach-O 64-bit executable arm64` と表示される（`x86_64` なら Intel 向けで NG）
- `ffmpeg version ...` が表示される

### 1-2. companion の登録

```bash
cat ~/Library/Application\ Support/Mozilla/NativeMessagingHosts/mimic_vault.json
```

**期待する結果**
- `"path"` が `.../MimicVault/companion/mimic-vault-bin` を指している

### 1-3. ポリシーの書き込み（plist 方式・Issue #35）

インストール時の `[3/3]` の出力を確認します。Firefox.app の中には書き込まないため、
アプリ管理の許可や `sudo` を求められないことも確認ポイントです。

**期待する結果**
- `[OK] ポリシーを書き込みました: ~/Library/Preferences/org.mozilla.firefoxdeveloperedition.plist` が表示される

書き込まれた内容を確認します。

```bash
defaults read org.mozilla.firefoxdeveloperedition
```

**期待する結果**: 出力の中に次の3つが含まれる
- `EnterprisePoliciesEnabled = 1;`
- `ExtensionSettings` の中に `"mimicvault@local"`（`installation_mode = "force_installed";`）
- `Preferences` の中に `"extensions.allowPrivateBrowsingByDefault"`

---

## 2. 拡張機能と companion の動作確認

> **重要: Firefox は必ず Dock か Finder から起動してください。**
> ターミナルから起動すると PATH（コマンドを探しに行くフォルダの一覧）がターミナルのものを
> 引き継いでしまい、今回対応した「Firefox から起動されたときの PATH が最小限になる問題」を確認できません。

Firefox Developer Edition を一度終了し、Dock から起動し直します。

| # | 確認内容 | 期待する結果 |
|---|---|---|
| 2-1 | `about:policies` を開く | 「有効」なポリシーに `ExtensionSettings`（`mimicvault@local`）と `Preferences` が表示される（**plist 方式が Firefox に読まれているかの確認。ここが空なら Issue #35 に結果を記録**） |
| 2-2 | `about:addons` を開く | MimicVault が「企業ポリシーにより追加」として表示される |
| 2-3 | 拡張機能のポップアップを開く | 右上の ⚡ が緑（companion 接続済み） |
| 2-4 | HLS テスト URL（下記）を開いて再生し、ポップアップからダウンロード | 変換が進み、`~/Downloads` に `.mp4` が保存される。QuickTime で再生できる |
| 2-5 | DASH テスト URL（下記）で同様にダウンロード | 映像と音声が結合（mux）された `.mp4` が `~/Downloads` に保存され、音も出る |
| 2-6 | プライベートウィンドウで 2-4 を行う | 同様に検出・ダウンロードできる |

テスト URL（`docs/その他.md` より）
- HLS: `https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8`
- DASH: `https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd`

---

## 3. スクリプトモード（node で動かす版）の確認

コンパイル済みバイナリが無いときの予備の動かし方でも、Dock から起動した Firefox から接続できるか確認します。
（`companion/mimic-vault` が Homebrew の node を見つけられるかの確認）

```bash
mv companion/mimic-vault-bin companion/mimic-vault-bin.bak && ./scripts/companion-install.sh
```

Firefox を終了し、**Dock から**起動し直して、2-3（⚡ が緑）と 2-4（HLS → MP4 変換）を確認します。

確認が終わったら元に戻します。

```bash
mv companion/mimic-vault-bin.bak companion/mimic-vault-bin && ./scripts/companion-install.sh
```

**期待する結果**
- スクリプトモードでも ⚡ が緑になり、MP4 変換が成功する
- 元に戻した後、`mimic_vault.json` の `"path"` が `mimic-vault-bin` に戻っている

---

## 4. ffmpeg 取得処理の確認

### 4-1. 既にある場合はスキップされる

```bash
./scripts/ffmpeg_deploy.sh
```

**期待する結果**: `既に「…/companion/ffmpeg」(arm64) が存在するため、取得をスキップします。`

### 4-2. 取り直しができる

```bash
rm companion/ffmpeg && ./scripts/ffmpeg_deploy.sh
```

**期待する結果**: `[1/4]`〜`[4/4]` が進み、`「…/companion/ffmpeg」に配置しました (arm64)。` と表示される

---

## 5. 別の Firefox を巻き込まないことの確認（通常版 Firefox がある場合のみ）

通常版 Firefox（`/Applications/Firefox.app`）もインストールしている場合に確認します。

1. 通常版 Firefox と Developer Edition の両方を起動しておく
2. 次を実行する

```bash
./scripts/companion-setup.sh
```

**期待する結果**: Developer Edition だけが終了し、通常版 Firefox は起動したまま

---

## 6. アンインストール

Developer Edition を起動した状態で実行します。

```bash
./scripts/uninstall.sh
```

**期待する結果**
- `[OK] 強制削除用の一時ポリシーを書き込みました` の後に Firefox Developer Edition が終了し、
  約 12 秒後に `[OK] MimicVault のポリシーを外しました` が表示される
- 最後に `=== Done ===` が表示される

続けて、ファイルが消えたことを確認します。

```bash
ls ~/Library/Application\ Support/Mozilla/NativeMessagingHosts/mimic_vault.json ~/.mimicvault
```

**期待する結果**: 2つとも `No such file or directory`

```bash
defaults read org.mozilla.firefoxdeveloperedition
```

**期待する結果**: `EnterprisePoliciesEnabled`・`ExtensionSettings`・`Extensions`・`Preferences` が出力に含まれない
（インストール前から自分で設定していたものは残ります）

Developer Edition を Dock から起動し、`about:addons` から MimicVault が消えていることを確認します
（消えていない場合は、12 秒の待ち時間で削除が間に合わなかった可能性があります。結果記録に書いてください）。

---

## 7. 結果記録

確認が終わったら、この表を埋めて共有してください（NG の場合はエラーメッセージも貼り付ける）。

| # | 項目 | 結果（OK / NG / 未実施） | メモ |
|---|---|---|---|
| 1 | インストール完了 | | |
| 1-1 | ffmpeg / companion が arm64 | | |
| 1-2 | companion の登録 | | |
| 1-3 | ポリシーの書き込み（plist） | | |
| 2-1〜2-2 | ポリシー・拡張機能の表示 | | |
| 2-3 | ⚡ 緑（Dock から起動） | | |
| 2-4 | HLS → MP4 | | |
| 2-5 | DASH mux | | |
| 2-6 | プライベートウィンドウ | | |
| 3 | スクリプトモード | | |
| 4 | ffmpeg 取得（スキップ / 取り直し） | | |
| 5 | 別の Firefox を巻き込まない | | |
| 6 | アンインストール | | |

### NG だった場合の主な確認先

| 症状 | 確認先 |
|---|---|
| Firefox が見つからない | `deploy/find-firefox.sh`（探しているアプリ名: `Firefox Developer Edition.app` / `Firefox.app` / `Firefox ESR.app`） |
| ffmpeg の取得に失敗する | `scripts/ffmpeg_deploy.sh` の `DOWNLOAD_URL`。ブラウザで同じ URL を開いて zip が落ちてくるか |
| ⚡ がグレーのまま | ターミナルで `./companion/mimic-vault-bin` を直接実行して即終了しないか。`mimic_vault.json` の `"path"` |
| MP4 変換だけ失敗する | 拡張機能のコンソール（`about:debugging` → MimicVault →「調査」）のエラー。`docs/HLS変換トラブルシューティング.md` |
| ポリシーが効かない（about:policies が空） | `defaults read org.mozilla.firefoxdeveloperedition` の内容と、Firefox のバージョンを Issue #35 に記録 |
