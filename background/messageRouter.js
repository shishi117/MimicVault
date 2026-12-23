// background/messageRouter.js — MimicVault
// 拡張機能内メッセージルーター（runtime.onMessage）

"use strict";

// ─── メッセージルーター（v0.1.0 の2つの addListener を統合） ─────────────────

/**
 * パネルからのDL要求を実行し、結果を返す前後でDL状況（mediaStore.js の dlStatusStore）を
 * 記録する。map/key は popup 側の状態マップと同じ。item（一覧の行）が無い要求は記録しない。
 */
function respondTracked(promise, sendResponse, map, key, item) {
  if (item) startDl(map, key, item);
  promise
    .catch(err => ({ ok: false, error: err.message }))
    .then(res => {
      if (item) finishDl(map, key, res);
      sendResponse(res);
    });
  return true;
}

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {

    // パネル iframe が HLS ダウンロードの進捗をポーリングで取りに来る
    // （hlsProgressState 参照。background/constants.js のコメント参照）。
    case "GET_HLS_PROGRESS": {
      sendResponse(hlsProgressState.get(message.url) ?? null);
      return true;
    }

    // パネル iframe が直接ファイル（mp4等）の Range 分割DL進捗をポーリングで取りに来る
    // （directDownloadProgressState 参照。GET_HLS_PROGRESS と同じ理由）。
    case "GET_DIRECT_DOWNLOAD_PROGRESS": {
      sendResponse(directDownloadProgressState.get(message.url) ?? null);
      return true;
    }

    case "MEDIA_FOUND": {
      const tabId = sender.tab?.id;
      if (!tabId) break;
      for (const item of message.items) {
        // ステップ18: ドメインブラック/ホワイトリストで除外
        if (isDomainFiltered(item.url)) continue;
        addToStore(tabId, { ...item, source: "dom" });
      }
      break;
    }

    // ステップ13: fetch / XHR monkey-patch 経由で content-early.js から届く通知
    case "MEDIA_FOUND_BLOB": {
      const tabId = sender.tab?.id;
      if (!tabId) break;
      const { url, mimeHint, pageURL } = message;
      if (!url) break;
      // blob: / data: URL は background からアクセス不可なので除外
      if (url.startsWith("blob:") || url.startsWith("data:")) break;
      // ステップ18: ドメインブラック/ホワイトリストで除外
      if (isDomainFiltered(url)) break;
      // 汎用 MSE 断片はグループ収集に回す（MSE は主に fetch/XHR 経由で届く）
      if (isSegmentUrl(url, mimeHint ?? "")) { recordSegment(tabId, url, pageURL ?? ""); break; }
      addToStore(tabId, {
        url,
        source:        "blob",
        tag:           resolveTag(mimeHint ?? ""),
        mimeHint:      mimeHint ?? "",
        contentLength: null,   // fetch/XHR では Content-Length が不明な場合が多い
        pageTitle:     "",     // document_start のため title 取得不可
        pageURL:       pageURL ?? "",
        detectedAt:    Date.now(),
      });
      break;
    }

    // 全タブの一覧。パネル（iframe）の送信元タブ（sender.tab）の分を先頭にする。
    // あわせて、まだ調べていない他タブの動画を探しに行く（tabs.js の probeOtherTabs）。
    case "GET_MEDIA_LIST": {
      probeOtherTabs(sender.tab?.id);
      listAllMedia(sender.tab?.id)
        .then(items => sendResponse({ items }));
      return true;
    }

    // 全タブ共有のDL状況（dlStatusStore）。パネルが定期的に取りに来る。
    case "GET_DL_STATES": {
      // HLS の進捗は hlsProgressState にだけ書かれるので、ここで合流させる
      for (const e of dlStatusStore.values()) {
        if (e.map === "hls" && e.value.state === "fetching") Object.assign(e.value, hlsProgressState.get(e.key));
      }
      sendResponse([...dlStatusStore.values()].map(({ map, key, value }) => ({ map, key, value })));
      return true;
    }

    // ポップアップ表示用のメタ情報（方式・長さ・結合後サイズ）の先読み取得
    case "GET_MEDIA_META": {
      const { url, mimeHint, pageURL } = message;
      getMediaMeta(url, mimeHint ?? "", pageURL ?? "")
        .then(meta => sendResponse(meta))
        .catch(err => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    // ポップアップの「ダウンロード」ボタンからの要求（通常の progressive 直リンク）。
    // 単発の全量GETではなく、再生時のような Range 分割リクエストで取得する
    // （downloadDirectRanged.js。単発DLは拒否するが部分取得は許容する配信元対策）。
    case "DOWNLOAD_MEDIA": {
      const { url, mimeHint, pageURL, contentLength, tabId } = message;
      const ext = inferExt(url, mimeHint);

      return respondTracked(
        inferTitleStem(url, tabId)
          .then(stem => downloadDirectRanged(url, pageURL ?? "", applyFilenameTemplate(stem, ext), contentLength ?? null)),
        sendResponse, "download", url, message.item);
    }

    // バリアントの ↓DL ボタンからの HLS セグメントダウンロード要求
    case "DOWNLOAD_HLS_SEGMENTS": {
      const { url, pageURL, tabId } = message;
      return respondTracked(downloadHlsSegments(url, pageURL, tabId), sendResponse, "hls", url, message.item);
    }

    // .mpd アイテムをクリックしたときの DASH 情報取得リクエスト（ステップ11）
    case "FETCH_DASH_INFO": {
      const { url, pageURL } = message;
      fetchDashInfo(url, pageURL)
        .then(result => sendResponse(result))
        .catch(err   => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    // DASH トラックのセグメントダウンロード要求（ステップ12）
    case "DOWNLOAD_DASH_TRACK": {
      return respondTracked(downloadDashTrack(message), sendResponse,
        "dash", `${message.mpdUrl}::${message.rep?.id}`, message.item);
    }

    // DASH 映像+音声をまとめて DL して companion で mux する
    case "DOWNLOAD_DASH_MUX": {
      return respondTracked(downloadDashAndMux(message), sendResponse, "mux", message.mpdUrl, message.item);
    }

    // 収集ストリーム（孤立セグメントグループ）のダウンロード要求
    case "DOWNLOAD_SEGMENT_GROUP": {
      return respondTracked(downloadSegmentGroup(message), sendResponse,
        "download", "mvgroup:" + message.groupKey, message.item);
    }

    // m3u8 アイテムをクリックしたときのバリアント取得リクエスト
    case "FETCH_HLS_VARIANTS": {
      const { url, pageURL } = message;
      fetchHlsVariants(url, pageURL)
        .then(result => sendResponse(result))
        .catch(err   => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    // パネルからのサムネイル要求（生成して item にキャッシュ。thumbnail.js）
    case "CAPTURE_THUMBNAIL": {
      captureThumbnail(message.tabId, message.url)
        .then(dataURL => sendResponse(dataURL ? { ok: true, dataURL } : { ok: false }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    // 全件一括ダウンロード（コンパニオンボタン）
    case "DOWNLOAD_MEDIA_ALL": {
      const { tabId: allTabId } = message;
      const store = getStore(allTabId);
      const items = [...store.values()];

      // 分類（URL / mimeHint ベース。background/mediaTypeDetect.js に集約。popup 側と同じ判定基準）
      const hasHls = items.some(it => isHlsUrl(it.url, it.mimeHint));

      const results    = [];  // DL結果（互換のためのレスポンス形）
      const skipped    = [];  // スキップ通知用 { url, reason }
      let   converting = 0;   // companion 変換に回した件数

      for (const item of items) {
        // 方式判定 → DOWNLOADERS（background/downloaders.js）のハンドラへ委譲。
        // 既知の簡略化: 同方式が複数あると FFmpeg が同時起動する（通常1本なので許容）。
        const type = item.isSegmentGroup       ? "segment"
          : isHlsUrl(item.url, item.mimeHint)  ? "hls"
          : isDashUrl(item.url, item.mimeHint) ? "dash"
          : null;

        if (type) {
          // hls/dash は companion（FFmpeg）必須。segment は companion 有無に関わらず動作。
          if (type !== "segment" && !companionPort) {
            skipped.push({ url: item.url, reason: "companion未接続" });
            continue;
          }
          // 長時間かかるため await しない。進捗/失敗は既存の通知経路で表面化する。
          DOWNLOADERS[type](item, allTabId)
            .catch(err => console.warn(`[全DL] ${type}変換失敗:`, item.url, err.message));
          converting++;
          continue;
        }

        if (isTsUrl(item.url, item.mimeHint) && hasHls) {
          // m3u8 がある = この .ts はそのストリームのセグメント。HLS 変換でまとめて
          // 取得されるので個別DLしない（一覧でも隠している）。
          continue;
        }

        // 通常の progressive 直リンク（mp4等）: Range 分割DLは1本ずつ時間が
        // かかるため全DLには含めない。個別の「↓DL」ボタンから行う。
        skipped.push({ url: item.url, reason: "個別のDLボタンをご利用ください" });
      }

      sendResponse({ ok: true, results, skipped, converting });
      return true;
    }

    // ブックマーク一括ダウンロード（タブ検出方式）
    case "DOWNLOAD_BOOKMARKS": {
      downloadBookmarks(message.ids)
        .then(result => sendResponse(result))
        .catch(err   => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    // パネル（iframe）は browser.bookmarks に直接アクセスできないため仲介
    case "GET_BOOKMARK_FOLDERS": {
      getBookmarkFolders()
        .then(folders => sendResponse({ ok: true, folders }))
        .catch(err    => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    case "GET_BOOKMARK_CHILDREN": {
      getBookmarkChildren(message.folderId)
        .then(links => sendResponse({ ok: true, links }))
        .catch(err  => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    // パネル iframe が一括DL中の各行の進捗をポーリングで取りに来る
    // （bookmarkProgressState 参照。GET_HLS_PROGRESS と同じ理由）。
    case "GET_BOOKMARK_PROGRESS": {
      sendResponse(bookmarkProgressState.get(message.bookmarkId) ?? null);
      return true;
    }

    // ─── ステップ10: ライブ録画 ───────────────────────────────────────────

    // ポップアップの「■ 停止」ボタンからの要求
    case "STOP_LIVE_RECORDING": {
      stopLiveRecording(message.url)
        .then(result => sendResponse(result))
        .catch(err   => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    // ポップアップ再表示時に進行中セッション一覧を返す
    case "GET_LIVE_SESSIONS": {
      const sessions = [...liveRecordingSessions.values()].map(s => ({
        url:           s.url,
        state:         s.state,
        totalSegments: s.totalSegments,
        chunkIndex:    s.chunkIndex,
        stem:          s.stem,
        filename:      liveSessionFilename(s),
      }));
      sendResponse({ sessions });
      return true;
    }

    // 設定ボタン。パネル（iframe）は content script 注入の子フレームのため
    // browser.runtime.openOptionsPage() を直接呼んでも開かない
    // （GET_BOOKMARK_FOLDERS 等と同じ Firefox の制限）。background 側で呼ぶ。
    case "OPEN_OPTIONS_PAGE": {
      browser.runtime.openOptionsPage()
        .then(()  => sendResponse({ ok: true }))
        .catch(err => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    default:
      break;
  }
});

