// popup/js/init.js — MimicVault
// 初期化 init と起動呼び出し（最後に読み込む）

"use strict";

// ─── メイン ───────────────────────────────────────────────────────────────────
/**
 * このパネルは content script（content/sidePanel.js）がページごとに埋め込む
 * iframe の中身であり、1タブにつき1インスタンスが存在する。どのタブのパネルでも
 * 開いている全タブの動画と、そのDL状況（background の dlStatusStore）を表示する。
 */
async function init() {
  // イベント登録（一度だけでよいもの）
  filterTabs.forEach(btn => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filter;
      filterTabs.forEach(b => b.classList.toggle("active", b === btn));
      renderList();
    });
  });

  elSort.addEventListener("change", renderList);

  elRefreshBtn.addEventListener("click", loadMediaList);

  // 各タブのパネルは非表示の間に古くなる（新規検出の通知は検出元タブにしか届かない）ため、
  // タブが表に出たら取り直す。iframe も親タブの表示状態を引き継ぐ。
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadMediaList();
  });

  // 他タブのパネルで始めたDL・パネルを開き直す前から続いているDLの進捗を拾う。
  // ponytail: 表示中のパネルが1秒ごとに全件問い合わせる単純ポーリング。
  // DL件数が数百を超えて重くなるなら、進行中の有無で間隔を変える。
  setInterval(() => { if (!document.hidden) syncDlStates(); }, 1000);

  // ステップ18: 設定ボタン → options ページを開く
  // パネル（iframe）は content script 注入の子フレームのため
  // browser.runtime.openOptionsPage() を直接呼んでも開かない
  // （bookmarks 同様の Firefox の制限）。background に依頼する。
  if (elSettingsBtn) {
    elSettingsBtn.addEventListener("click", () => {
      browser.runtime.sendMessage({ type: "OPEN_OPTIONS_PAGE" }).then(res => {
        if (!res?.ok) console.error("[popup] openOptionsPage failed:", res?.error);
      }).catch(err => {
        console.error("[popup] openOptionsPage failed:", err);
      });
      // options ページを開いたらこのパネルは閉じて UX をスムーズに
      browser.runtime.sendMessage({ type: "CLOSE_PANEL" }).catch(() => {});
    });
  }

  // ページに重ねて表示する固定幅パネルを閉じる
  if (elClosePanelBtn) {
    elClosePanelBtn.addEventListener("click", () => {
      browser.runtime.sendMessage({ type: "CLOSE_PANEL" }).catch(() => {});
    });
  }

  // ブックマーク一括DLパネルの開閉
  if (elBookmarkBtn) {
    elBookmarkBtn.addEventListener("click", () => toggleBookmarkPanel());
  }
  initBookmarkPanel();

  // ステップ18: 設定を先に読み込む（HLS 画質一覧表示時に使う）
  await loadUserSettings();

  await loadMediaList();
}

/**
 * 全タブの検出済みメディア一覧（DL済み・DL中で閉じたタブの分を含む）・
 * DL状況・ライブ録画状態を読み込んで表示する。
 */
async function loadMediaList() {
  try {
    // 送信元タブ（このパネルのタブ）の分が先頭に来る（background が sender.tab で判定）
    const res = await browser.runtime.sendMessage({ type: "GET_MEDIA_LIST" });
    allItems = res?.items ?? [];
  } catch (_) {
    allItems = [];
  }
  await syncDlStates();

  // ── ステップ10: 進行中のライブセッションを復元してバナーに表示 ──────────────
  liveRecordingStates.clear();
  try {
    const liveRes = await browser.runtime.sendMessage({ type: "GET_LIVE_SESSIONS" });
    for (const s of liveRes?.sessions ?? []) {
      liveRecordingStates.set(s.url, {
        state:         s.state,
        totalSegments: s.totalSegments,
        chunkIndex:    s.chunkIndex,
        stem:          s.stem,
        filename:      s.filename,
      });
    }
  } catch (_) {}
  buildLiveRecordingBanner();

  renderList();
  requestThumbnails();
  loadMediaMeta();  // DASH/HLS の方式・長さ・結合後サイズ、mp4 の長さを先読みして再描画
}

/**
 * 検出済みアイテムのメタ情報（DASH/HLS は方式・長さ・結合後サイズ、mp4 等は長さ）を
 * background に並列で問い合わせ、mediaMetaStore に格納してリストを再描画する。
 * 長さが分かると「最小再生時間」より短いもの（プレビュー動画等）は renderList で隠れる。
 * 既知の簡略化: 全件 settle 後に一括再描画（通常ページ内のストリームは1本程度）。
 */
async function loadMediaMeta() {
  const streams = allItems.filter(it => !it.isSegmentGroup);
  if (streams.length === 0) return;

  await Promise.allSettled(streams.map(async (item) => {
    const meta = await browser.runtime.sendMessage({
      type:     "GET_MEDIA_META",
      url:      item.url,
      mimeHint: item.mimeHint ?? "",
      pageURL:  item.pageURL ?? "",
    });
    if (meta?.ok) mediaMetaStore.set(item.url, meta);
  }));

  renderList();
}

// ─── 起動 ────────────────────────────────────────────────────────────────────
init();
