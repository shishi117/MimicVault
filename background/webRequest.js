// background/webRequest.js — MimicVault
// webRequest リスナ（Referer 注入・ネットワーク傍受）と handleNetworkResponse

"use strict";

// ─── webRequest — Referer 注入（ステップ6） ──────────────────────────────────
/**
 * browser.downloads.download() はカスタムリクエストヘッダを指定する API を持たない。
 * そのため onBeforeSendHeaders（blocking）でリクエストを横取りし、
 * pendingReferers に登録されている URL なら Referer を書き換えて返す。
 *
 * extraInfoSpec に "blocking" と "requestHeaders" が必要。
 * これが MV2 を選んだ理由のひとつ（MV3 では blocking が使えない）。
 */
browser.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    const referer = pendingReferers.get(details.url);
    if (!referer) return {}; // 対象外のリクエストはそのまま通す

    // 注入は1回だけでよいので即削除
    pendingReferers.delete(details.url);

    const headers = details.requestHeaders ?? [];

    // 既存の Referer ヘッダがあれば上書き、なければ追加
    const idx = headers.findIndex(h => h.name.toLowerCase() === "referer");
    if (idx >= 0) {
      headers[idx].value = referer;
    } else {
      headers.push({ name: "Referer", value: referer });
    }

    return { requestHeaders: headers };
  },
  { urls: ["<all_urls>"] },
  ["blocking", "requestHeaders"]
);

// ─── webRequest — ネットワーク傍受（ステップ2 のメイン追加） ─────────────────

/**
 * onResponseStarted を使う理由:
 *   onBeforeRequest の時点では Content-Type ヘッダがまだ存在しない。
 *   ヘッダが揃ったこのタイミングで MIME + URL の両方を検査する。
 *
 * 監視するリソースタイプ:
 *   "media"          — <video src> / <audio src> 等のメディア要素
 *   "xmlhttprequest" — XHR 経由フェッチ（HLS セグメントなど）
 *   "object"         — <object> / <embed> 系
 *   "other"          — fetch() API 経由など
 */
browser.webRequest.onResponseStarted.addListener(
  handleNetworkResponse,
  {
    urls: ["<all_urls>"],
    types: ["media", "xmlhttprequest", "object", "other"],
  },
  ["responseHeaders"]
);

function handleNetworkResponse(details) {
  // tabId === -1 は拡張機能自身のバックグラウンドリクエスト（除外）
  if (details.tabId === -1) return;

  const { url, tabId, responseHeaders = [] } = details;

  // ステップ18: ドメインブラック/ホワイトリストで除外
  if (isDomainFiltered(url)) return;

  // MIME は大文字小文字が配信元でまちまち（video/MP2T, application/vnd.apple.mpegURL 等）。
  // 以降の includes() 判定がすり抜けないよう小文字にそろえる。
  const contentType   = (getHeader(responseHeaders, "content-type") ?? "").toLowerCase();
  const contentLength = Number(getHeader(responseHeaders, "content-length") ?? -1);

  // 汎用 MSE 断片(.m4s/.cmf*/init、MPEG-TS)はグループ収集に回し、個別 item にはしない
  if (isSegmentUrl(url, contentType)) {
    recordSegment(tabId, url, details.documentUrl ?? "");
    return;
  }

  // MSS(.ism/Manifest) は text/xml で来ることがあるため EXCLUDE より先に判定する
  const isMss = isMssUrl(url, contentType);

  // 除外: 明らかに非メディアな MIME（MSS は除外しない）
  if (!isMss && EXCLUDE_MIME_RE.test(contentType)) return;

  // 除外: サイズが取れていて最小値未満
  // マニフェスト（.m3u8/.mpd/MSS）はテキストで数百バイトしかないことが多く、動画の大きさとも
  // 無関係なので対象外（Master Playlist が既定の 1KB 下限で落ちていた）。
  // ステップ18: 設定の minSizeKB を優先（0 の場合は無制限 = 下限なし）
  const isManifest = isMss || isHlsOrDashUrl(url, contentType);
  const minBytes = Math.max(0, (settingsCache.minSizeKB ?? 0) * 1024);
  if (!isManifest && contentLength > 0 && minBytes > 0 && contentLength < minBytes) return;
  // 従来のハード下限は minSizeKB が 0 の場合にのみ適用（保険）
  if (!isManifest && minBytes === 0 && contentLength > 0 && contentLength < MIN_CONTENT_LENGTH) return;

  const isMimeMedia    = MEDIA_MIME_RE.test(contentType);
  const isMimeManifest = MANIFEST_MIME_RE.test(contentType);
  const isUrlMedia     = MEDIA_URL_RE.test(url);

  if (!isMimeMedia && !isMimeManifest && !isUrlMedia && !isMss) {
    // octet-stream で画像拡張子/拡張子なしの URL は、先頭バイトで中身を確認する
    if (OCTET_MIME_RE.test(contentType)) {
      const ext = urlPathExt(url);
      if (!ext || IMAGE_EXT_RE.test(ext)) sniffOctetStream(details, contentLength);
    }
    return;
  }

  // "video/mp4; codecs=avc1.64001f" → "video/mp4" に正規化
  // MSS は addToStore で DASH 形式へ正規化されるため dash+xml 扱いにしておく
  const mimeHint = isMss
    ? "application/dash+xml"
    : (isMimeMedia || isMimeManifest)
      ? contentType.split(";")[0].trim()
      : inferMimeFromUrl(url);

  addToStore(tabId, {
    url,
    source:        "network",
    tag:           resolveTag(mimeHint),
    mimeHint,
    contentLength: contentLength > 0 ? contentLength : null,  // null = 不明
    pageTitle:     "",
    pageURL:       details.documentUrl ?? "",
    detectedAt:    Date.now(),
  });
}

// ─── octet-stream の中身判定 ─────────────────────────────────────────────────

const OCTET_MIME_RE = /^(application|binary)\/octet-stream/i;

/** 判定済み URL（同じ URL を何度も取得しない） */
// ponytail: 2000件で全クリアする単純な上限。問題になれば LRU にする。
const _octetChecked = new Set();

/**
 * application/octet-stream の応答を Range で先頭 512 バイトだけ再取得し、
 * マジックナンバー（sniffMediaMime）で動画/音声と確認できた場合のみストアに追加する。
 * （<img> の画像は監視 type 外なので、ここに来るのは XHR/fetch 等で読まれたもの）
 */
async function sniffOctetStream(details, contentLength) {
  const { url, tabId } = details;
  const pageURL = details.documentUrl ?? "";
  // HLS/DASH があるタブでは偽装 .jpg 等はそのセグメントなので個別に並べない
  if (_hasManifest(tabId) || getStore(tabId).has(url) || _octetChecked.has(url)) return;
  if (_octetChecked.size >= 2000) _octetChecked.clear();
  _octetChecked.add(url);

  let head;
  try {
    if (pageURL) pendingReferers.set(url, pageURL);
    let res;
    try {
      res = await fetch(url, { headers: { Range: "bytes=0-511" } });
    } finally {
      pendingReferers.delete(url);
    }
    if (!res.ok || !res.body) return;
    // Range 非対応で 200 全量が返っても全体を読まないよう、512 バイト集めたら打ち切る
    const reader = res.body.getReader();
    const buf = new Uint8Array(512);
    let len = 0;
    while (len < buf.length) {
      const { done, value } = await reader.read();
      if (done) break;
      const n = Math.min(value.length, buf.length - len);
      buf.set(value.subarray(0, n), len);
      len += n;
    }
    reader.cancel().catch(() => {});
    head = buf.subarray(0, len);
  } catch (_) {
    return; // 取得失敗時は検出しないだけ
  }

  const mimeHint = sniffMediaMime(head);
  if (!mimeHint) return;
  // 中身が MPEG-TS なら拡張子を偽装した HLS 断片。1件ずつ並べずグループ収集に回す
  if (isSegmentUrl(url, mimeHint)) { recordSegment(tabId, url, pageURL); return; }

  addToStore(tabId, {
    url,
    source:        "network",
    tag:           resolveTag(mimeHint),
    mimeHint,
    contentLength: contentLength > 0 ? contentLength : null,
    pageTitle:     "",
    pageURL,
    detectedAt:    Date.now(),
  });
}
