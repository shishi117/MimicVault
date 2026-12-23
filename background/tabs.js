// background/tabs.js — MimicVault
// タブイベント（onRemoved/onUpdated）でのストア掃除・ツールバーアイコン動作

"use strict";

// ─── ツールバーアイコン: 固定幅パネルの開閉 ──────────────────────────────────
// Firefox 標準のサイドバーはユーザがドラッグで幅を変えられ、狭めると
// popup 用に作った固定幅前提のレイアウトが崩れてしまう。そのため
// 「content/sidePanel.js がページ上に重ねて描画する固定幅パネル」方式にし、
// 開閉状態は storage.local に保存してどのタブでも同じ開閉状態を保つ。

/** 開閉状態を保存し、全タブの content script に通知する。 */
async function setPanelOpen(open) {
  await browser.storage.local.set({ panelOpen: open });
  const tabs = await browser.tabs.query({});
  for (const tab of tabs) {
    browser.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL", open }).catch(() => {
      // content script 未注入のタブ（about: ページ等）は無視
    });
  }
}

// default_popup を外しているため、アイコンクリックで onClicked が発火する。
browser.browserAction.onClicked.addListener(async () => {
  const { panelOpen = false } = await browser.storage.local.get("panelOpen");
  setPanelOpen(!panelOpen);
});

// パネル内の「✕ 閉じる」ボタンから送られる
browser.runtime.onMessage.addListener((message) => {
  if (message.type === "CLOSE_PANEL") setPanelOpen(false);
});

// ─── 他タブの動画の自動検出 ───────────────────────────────────────────────────
// 検出は通信の監視が中心のため、ブラウザ再起動で復元されたまま未読み込みのタブや、
// 再生するまで動画を取りに行かないページは、そのタブを開いて再生しないと一覧に出ない。
// パネルが一覧を取りに来たとき（GET_MEDIA_LIST）に、まだ調べていない他タブを
// 1つずつ読み込み（未読み込みなら）、content script に消音再生等で探させる
// （content/mediaDetect.js の probeMedia）。1タブずつなので一斉に読み込まない。

/** 調べ済みタブ。ページを読み込み直したら（onUpdated: loading）再び対象にする。 */
const probedTabs = new Set();
let probing = false;

/** 未読み込み（discarded）のタブを読み込ませ、読み込み完了まで待つ。 */
function loadDiscardedTab(tabId) {
  return new Promise((resolve) => {
    const done = () => {
      browser.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === "complete") done();
    };
    const timer = setTimeout(done, 20000);  // 読み込みが終わらないページで止まらないように
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.reload(tabId).catch(done);
  });
}

/**
 * パネルを開いているタブ（panelTabId）以外の未調査タブを順に調べる。
 * 調べ終えるたびにパネルへ一覧の取り直しを促す。
 */
async function probeOtherTabs(panelTabId) {
  if (probing) return;
  probing = true;
  try {
    for (const tab of await browser.tabs.query({})) {
      if (tab.id === panelTabId || probedTabs.has(tab.id) || !/^https?:/.test(tab.url ?? "")) continue;
      if (tab.discarded) await loadDiscardedTab(tab.id);
      probedTabs.add(tab.id);  // 読み込み（loading）で消されるので読み込み後に入れる
      await browser.tabs.sendMessage(tab.id, { type: "PROBE_MEDIA" }).catch(() => {});
      if (panelTabId != null) {
        browser.tabs.sendMessage(panelTabId, { type: "MEDIA_LIST_UPDATED" }).catch(() => {});
      }
    }
  } finally {
    probing = false;
  }
}

// ─── タブイベント ─────────────────────────────────────────────────────────────

browser.tabs.onRemoved.addListener((tabId) => {
  delete tabMediaStore[tabId];
  probedTabs.delete(tabId);
  clearSegmentGroups(tabId);
  // このタブに紐づくライブ録画セッションを停止（放置するとポーリングとDLが継続する）。
  // stopLiveRecording が残バッファを最終チャンクとしてフラッシュするのでデータは失われない。
  const urls = [...liveRecordingSessions.values()]
    .filter(s => s.tabId === tabId)
    .map(s => s.url);
  for (const url of urls) stopLiveRecording(url).catch(() => {});
});

browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    delete tabMediaStore[tabId];
    probedTabs.delete(tabId);
    clearSegmentGroups(tabId);
    updateBadge(tabId, 0);
  }
});
