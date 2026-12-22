// popup/js/messages.js — MimicVault
// background からの進捗/状態メッセージ受信（downloads.onChanged / runtime.onMessage）

"use strict";

// content script が注入するこのパネル（popup.html を読み込む iframe）では
// browser.downloads が未定義になる（Firefox の制約。ページに重ねた iframe には
// 一部の特権APIが渡らない）。ガード無しで呼ぶと例外で以降の行（下の
// runtime.onMessage.addListener も含む）が一切実行されず、HLS/DASH/収集
// ストリーム/ライブ録画/分割DL の進捗通知が軒並み届かなくなる。
// content/sidePanel.js が MEDIA_LIST_UPDATED（新規アイテム検出通知）を
// postMessage で中継してくる。パネルは開いた瞬間に一覧を1回取得するだけで
// その後の検出を自動では拾わないため、通知のたびに取り直す。
window.addEventListener("message", (event) => {
  // postMessage の event.origin は「送信元ウィンドウのオリジン」。content script は
  // ページの window 上で動くため、ここでは拡張機能のオリジンではなく埋め込み先の
  // サイト（例: https://example.com）になる。期待していた location.origin との
  // 一致チェックは常に失敗し通知が握りつぶされていたため、代わりに送信元が
  // 親フレーム（このパネルを埋め込んだページ）かどうかで検証する。
  if (event.source !== window.parent) return;
  if (event.data?.type === "MEDIA_LIST_UPDATED") loadMediaList();
});

/** background の DL状況（dlStatusStore）の map 名 → このパネルの状態マップ */
const DL_STATE_MAPS = {
  download: [downloadStates,     (key) => updateDownloadButton(key)],
  hls:      [hlsDownloadStates,  (key) => updateHlsDownloadButton(key)],
  dash:     [dashDownloadStates, (key) => updateDashDownloadButton(key)],
  mux:      [dashMuxStates,      (key) => updateDashMuxButton(key)],
};

/**
 * 全タブ共有のDL状況を background から取り、このパネルの状態マップとボタンに反映する。
 * 他タブのパネルで始めたDLや、パネルを開き直す前から続いているDLもここで表示される。
 * 既存の状態オブジェクトは置き換えずに上書きする（進行中の start* 関数が同じ
 * オブジェクトを参照し続けるため）。
 */
async function syncDlStates() {
  let entries;
  try {
    entries = await browser.runtime.sendMessage({ type: "GET_DL_STATES" });
  } catch (_) { return; }
  for (const { map, key, value } of entries ?? []) {
    const [states, update] = DL_STATE_MAPS[map] ?? [];
    if (!states) continue;
    const cur = states.get(key);
    if (cur) Object.assign(cur, value); else states.set(key, value);
    update(key);
  }
}

if (browser.downloads?.onChanged) {
  browser.downloads.onChanged.addListener((delta) => {
    const url = downloadIdToUrl.get(delta.id);
    if (!url) return;

    const ds = downloadStates.get(url);
    if (!ds) return;

    // 進捗更新
    if (delta.bytesReceived && delta.totalBytes) {
      const received = delta.bytesReceived.current ?? 0;
      const total    = delta.totalBytes.current ?? 0;
      if (total > 0) ds.progress = Math.round((received / total) * 100);
    }

    // 状態遷移
    if (delta.state) {
      const next = delta.state.current;
      if (next === "complete")     ds.state = "complete";
      if (next === "interrupted")  ds.state = "interrupted";
    }
    if (delta.error) {
      ds.state = "error";
    }

    // ボタン UI を更新する
    updateDownloadButton(url);
  });
}

/**
 * background から届く HLS セグメント取得の進捗を受け取り、
 * バリアント DL ボタンの表示を更新する。
 */
browser.runtime.onMessage.addListener((message) => {
  // ── ステップ12: DASH セグメント取得の進捗 ────────────────────────────────
  if (message.type === "DASH_DOWNLOAD_PROGRESS") {
    const { mpdUrl, repId, current, total } = message;
    const key = `${mpdUrl}::${repId}`;
    const dds = dashDownloadStates.get(key);
    if (dds) {
      dds.current = current;
      dds.total   = total;
      updateDashDownloadButton(key);
    }
    return;
  }

  if (message.type === "HLS_DOWNLOAD_PROGRESS") {
    const { url, current, total, converting } = message;
    const hds = hlsDownloadStates.get(url);
    if (!hds) return;
    hds.current    = current;
    hds.total      = total;
    hds.converting = converting ?? false; // true = FFmpeg 変換フェーズ（ステップ16）
    updateHlsDownloadButton(url);
    return;
  }

  // ── v0.18.0: DASH mux 進捗 ────────────────────────────────────────────────
  if (message.type === "DASH_MUX_PROGRESS") {
    const { mpdUrl, phase, current, total } = message;
    const muxKey = `${mpdUrl}::mux`;
    let mds = dashMuxStates.get(mpdUrl);
    if (mds) {
      mds.phase   = phase;
      mds.current = current;
      mds.total   = total;
      updateDashMuxButton(mpdUrl);
    }
    return;
  }

  // ── v0.19.0: 収集ストリーム（孤立セグメント）取得の進捗 ───────────────────
  if (message.type === "SEGMENT_GROUP_PROGRESS") {
    const ds = downloadStates.get(message.url);
    if (ds && message.total > 0) {
      ds.progress = Math.round((message.current / message.total) * 100);
      updateDownloadButton(message.url);
    }
    return;
  }

  // 直接ファイル（mp4等）の Range 分割DL取得の進捗（downloadDirectRanged.js）
  if (message.type === "DIRECT_DOWNLOAD_PROGRESS") {
    const ds = downloadStates.get(message.url);
    if (ds && message.total > 0) {
      ds.progress = Math.round((message.current / message.total) * 100);
      updateDownloadButton(message.url);
    }
    return;
  }

  // ── v0.18.0: DASH mux フォールバック通知 ─────────────────────────────────
  if (message.type === "DASH_MUX_FALLBACK") {
    showToast("companion 未接続のため映像・音声を別ファイルで保存します");
    return;
  }

  // ── ステップ15: companion 接続状態変化の通知 ───────────────────────────────
  if (message.type === "COMPANION_STATUS") {
    updateCompanionIndicator(message.status ?? "disconnected");
    return;
  }

  // ── ステップ10: ライブ録画進捗 ────────────────────────────────────────────
  if (message.type === "LIVE_RECORDING_PROGRESS") {
    const { url, state, totalSegments, chunkIndex, stem, filename } = message;

    let lrs = liveRecordingStates.get(url);
    if (!lrs) {
      lrs = { state: "recording", totalSegments: 0, chunkIndex: 0, stem: stem ?? "" };
      liveRecordingStates.set(url, lrs);
    }
    lrs.state         = state;
    lrs.totalSegments = totalSegments;
    lrs.chunkIndex    = chunkIndex;
    if (stem) lrs.stem = stem;
    if (filename) lrs.filename = filename;

    // バナーを更新（状態変化時は全体再構築、統計更新のみなら軽量パス）
    if (state === "recording" && liveRecordingStates.has(url)) {
      updateLiveBannerStats(url);  // 数値だけ書き換え（軽量）
    } else {
      buildLiveRecordingBanner();  // 開始・終了・停止時は再構築
    }

    // バリアントボタンがあれば更新
    updateLiveRecordingButton(url);
  }
});

