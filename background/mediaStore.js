// background/mediaStore.js — MimicVault
// タブ別メディアストアとバッジ制御 getStore/addToStore/updateBadge

"use strict";

// ─── タブ別メディアストア ─────────────────────────────────────────────────────

const tabMediaStore = {};

function getStore(tabId) {
  if (!tabMediaStore[tabId]) tabMediaStore[tabId] = new Map();
  return tabMediaStore[tabId];
}

function isHlsOrDashItem(item) {
  return isHlsOrDashUrl(item.url, item.mimeHint);
}

/**
 * HLS/DASH ではない、通常の progressive 動画/音声ファイル（mp4直リンク等）か。
 * 単体ファイルの直接DLは downloadDirectRanged.js が再生時と同じ Range 分割
 * リクエストで取得するため、ここでは一覧表示の対象として受け入れる。
 */
function isPlainMediaItem(item) {
  const mime = item.mimeHint ?? "";
  return MEDIA_MIME_RE.test(mime) || MEDIA_URL_RE.test(item.url);
}

function addToStore(tabId, item) {
  item.mimeHint = (item.mimeHint ?? "").toLowerCase();

  // MSS(.ism/Manifest) は dash+xml として扱い、既存 DASH 経路へ吸収する。
  // 実際の DASH URL 解決は fetchDashInfo が候補を試して行う（viaMss はラベル用）。
  if (isMssUrl(item.url, item.mimeHint)) {
    item.mimeHint = "application/dash+xml";
    item.viaMss   = true;
  }

  if (!item.isSegmentGroup && !isHlsOrDashItem(item) && !isPlainMediaItem(item)) return false;

  const store = getStore(tabId);
  if (store.has(item.url)) return false;
  item.tabId = tabId;  // 全タブ統合一覧で、DL・サムネイル要求先のタブを行ごとに持つ
  store.set(item.url, item);
  updateBadge(tabId, store.size);

  // パネル（content/sidePanel.js が注入する iframe）は開いた瞬間に一覧を1回
  // 取得するだけで、その後の新規検出を自動では拾わない。バッジは addToStore の
  // たびに更新されるのに、パネルを開いた直後に検出が間に合わなかった場合や、
  // 開きっぱなしで検出が進んだ場合に「バッジは増えるのに一覧は0件のまま」に
  // なるため、検出の都度タブへ通知する（content script 経由で iframe に転送）。
  browser.tabs?.sendMessage(tabId, { type: "MEDIA_LIST_UPDATED" })?.catch(() => {});

  return true;
}

/**
 * パネル用の一覧: 開いている全タブの検出済みメディア + DL済み・DL中の動画
 * （タブを閉じた/再読み込みした後も残す）。各行にタブのタイトル（tabTitle）を付ける。
 * 同じ URL が複数タブにあれば1件にまとめ、パネルを開いているタブ（myTabId）の分を優先する。
 */
async function listAllMedia(myTabId) {
  const tabIds = Object.keys(tabMediaStore).map(Number)
    .filter(id => tabMediaStore[id].size > 0)
    .sort((a, b) => (b === myTabId) - (a === myTabId));
  const titles = await Promise.all(tabIds.map(id => getPageTitle(id)));
  const byUrl = new Map();
  tabIds.forEach((id, i) => {
    for (const item of tabMediaStore[id].values()) {
      if (!byUrl.has(item.url)) byUrl.set(item.url, { ...item, tabTitle: titles[i] ?? "" });
    }
  });
  for (const { item } of dlStatusStore.values()) {
    if (!byUrl.has(item.url)) byUrl.set(item.url, item);
  }
  return [...byUrl.values()];
}

// ─── ダウンロード状況（全タブ共有） ──────────────────────────────────────────
/**
 * パネル（iframe）はタブごと・開くたびに作り直されるため、DL状況をパネル側だけで
 * 持つとタブを切り替えた/開き直した時点で消える。ここに記録して全パネルで共有する。
 * key: `${map} ${key}`, value: { map, key, item, value }
 *   map/key/value は popup/js/state.js の状態マップと同じ形
 *   （download=downloadStates, hls=hlsDownloadStates, dash=dashDownloadStates, mux=dashMuxStates）。
 *   item は一覧の行（タブを閉じた後も行を残すためのスナップショット）。
 * タブを閉じても消さず、ブラウザ終了（background の破棄）で消える。
 * ponytail: 件数上限なし。大量にDLする使い方なら完了済みの古いものから捨てる。
 */
const dlStatusStore = new Map();

const DL_START_VALUE = {
  download: { state: "downloading", progress: 0 },
  hls:      { state: "fetching", current: 0, total: 0 },
  dash:     { state: "fetching", current: 0, total: 0 },
  mux:      { state: "fetching", phase: "video", current: 0, total: 0 },
};

function startDl(map, key, item) {
  dlStatusStore.set(`${map} ${key}`, { map, key, item, value: { ...DL_START_VALUE[map] } });
}

function finishDl(map, key, res) {
  const entry = dlStatusStore.get(`${map} ${key}`);
  if (!entry) return;
  // ライブ配信は録画セッション（liveRecordingSessions）側で管理する
  if (res?.live) { dlStatusStore.delete(`${map} ${key}`); return; }
  entry.value = res?.ok
    ? { state: "complete", muxed: res.muxed ?? false }
    : { state: "error", error: res?.error ?? "unknown" };
}

/** 進行中のDLだけ進捗を書き換える（完了後に遅れて届いた進捗で戻さない）。 */
function setDlProgress(map, key, patch) {
  const v = dlStatusStore.get(`${map} ${key}`)?.value;
  if (v && v.state !== "complete" && v.state !== "error") Object.assign(v, patch);
}

// ─── バッジ制御 ───────────────────────────────────────────────────────────────

function updateBadge(tabId, count) {
  const text = count > 0 ? String(count) : "";
  browser.browserAction.setBadgeText({ text, tabId });
  browser.browserAction.setBadgeBackgroundColor({ color: "#5f4dbc", tabId });
}

if (typeof module !== "undefined") module.exports = { getStore, addToStore, isHlsOrDashItem, listAllMedia, startDl, finishDl, setDlProgress, dlStatusStore };

