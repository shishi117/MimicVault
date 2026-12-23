// stories/browserMock.js — Storybook 専用の拡張機能 API（browser.*）の偽物。
// renderPage.js が iframe の <head> 先頭に埋め込み、本物の popup/options スクリプトより
// 先に実行される。応答内容は window.__MV_SCENARIO__（ストーリーの args）で決まる。

"use strict";

(() => {
  const s = window.__MV_SCENARIO__ ?? {};
  // 実機の非同期応答を再現する遅延（ローディング表示の確認用）。
  // 応答待ちの数を __MV_PENDING__ に数え、play 関数が「読み込み完了」を待てるようにする。
  window.__MV_PENDING__ = 0;
  const reply = (v) => {
    window.__MV_PENDING__++;
    return new Promise(r => setTimeout(() => { window.__MV_PENDING__--; r(structuredClone(v)); }, s.latencyMs ?? 0));
  };
  const store = { ms_settings: s.settings ?? {} };

  const handlers = {
    // tabTitle 未指定の行にはストーリー共通の pageTitle を付ける（実機は background が付与）
    GET_MEDIA_LIST:        () => ({ items: (s.items ?? []).map(it => ({ tabId: 1, tabTitle: s.pageTitle ?? "", ...it })) }),
    GET_DL_STATES:         () => s.dlStates ?? [],
    GET_LIVE_SESSIONS:     () => ({ sessions: s.liveSessions ?? [] }),
    GET_MEDIA_META:        (m) => s.mediaMeta?.[m.url] ?? { ok: false },
    GET_COMPANION_STATUS:  () => ({ status: s.companionStatus ?? "disconnected" }),
    CONNECT_COMPANION:     () => ({ status: s.companionStatus ?? "disconnected" }),
    FETCH_HLS_VARIANTS:    () => s.hlsVariants ?? { ok: false, error: "not_master" },
    FETCH_DASH_INFO:       () => s.dashInfo ?? { ok: false, error: "parse_failed" },
    GET_BOOKMARK_FOLDERS:  () => ({ ok: true, folders: s.bookmarkFolders ?? [] }),
    GET_BOOKMARK_CHILDREN: (m) => ({ ok: true, links: s.bookmarkLinks?.[m.folderId] ?? [] }),
  };

  const noopEvent = { addListener() {}, removeListener() {} };

  // downloads は実機の iframe パネルでも未定義なので用意しない
  window.browser = {
    runtime: {
      // 未定義のメッセージ（DL 開始・進捗取得など）は { ok: true } を返す
      sendMessage: (m) => reply(handlers[m?.type]?.(m) ?? { ok: true }),
      onMessage: noopEvent,
      getURL: (p) => p,
    },
    storage: {
      local: {
        get: (key) => reply(key in store ? { [key]: store[key] } : {}),
        set: (obj) => { Object.assign(store, obj); return reply(undefined); },
        remove: (key) => { delete store[key]; return reply(undefined); },
      },
      onChanged: noopEvent,
    },
  };
})();
