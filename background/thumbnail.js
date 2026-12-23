// background/thumbnail.js — MimicVault
// サムネイル生成 captureThumbnail（パネルの CAPTURE_THUMBNAIL から呼ばれる）

"use strict";

// ページの中で動画を読み込むと、他サイトの動画は canvas が汚染されて画像化できない。
// そこで裏方（拡張機能自身のオリジン）で次の順に試す:
//  A. 動画のごく一部だけを Referer 付きで取得し、拡張機能の blob: URL を <video> で
//     読んで1コマ切り出す。同一オリジンなので canvas は汚染されない。
//       mp4 等の単体ファイル … 先頭 HEAD_BYTES バイト
//       HLS / DASH / 収集     … 最低画質の init + 最初の断片1つ
//  B. A で読めない形式（MPEG-TS、moov が末尾の mp4、未対応コーデック等）は
//     companion の FFmpeg で切り出す（companion 接続時のみ）。
//  C. それでも取れなければページの代表画像（og:image / video の poster）を縮小して使う。
// DRM（SAMPLE-AES 等）は A/B とも不可なので C になる。

const THUMB_W = 160;
const THUMB_H = 90;
const HEAD_BYTES = 2 * 1024 * 1024;   // mp4 先頭の取得量（moov が先頭なら最初の数秒分を含む）
const FRAME_TIMEOUT_MS = 8000;

/**
 * タブのメディア item のサムネイル（JPEG の dataURL）を作って item にキャッシュする。
 * 作れなければ null。
 */
async function captureThumbnail(tabId, url) {
  // getStore だと閉じたタブ（DL済みで一覧に残る行）の空ストアを作ってしまう
  const item = tabMediaStore[tabId]?.get(url);
  if (!item) return null;
  if (item.thumbnail) return item.thumbnail;

  let dataURL = null;
  if (item.tag !== "audio") {
    try {
      dataURL = await thumbFromMedia(item, tabId);
    } catch (err) {
      console.debug("[thumbnail] 動画からの切り出し失敗:", url, err.message);
    }
  }
  if (!dataURL) dataURL = await thumbFromPageImage(tabId, item.pageURL);
  if (dataURL) item.thumbnail = dataURL;
  return dataURL;
}

// ─── A / B: 動画の一部から切り出す ────────────────────────────────────────────

async function thumbFromMedia(item, tabId) {
  const src = await fetchThumbSource(item, tabId);
  if (!src) return null;

  // A: Firefox の <video> は MPEG-TS を再生できないので TS は最初から B に回す
  if (!/mp2t/.test(src.mime)) {
    const dataURL = await frameFromBytes(src.bytes, src.mime).catch(() => null);
    if (dataURL) return dataURL;
  }

  // B
  if (!companionPort) return null;
  const res = await sendToCompanion(src.url
    // 単体ファイルは URL ごと渡す（moov が末尾でも FFmpeg が Range で読みに行ける）
    ? { type: "thumbnail", inputUrl: src.url, referer: item.pageURL ?? "", userAgent: navigator.userAgent }
    : { type: "thumbnail", inputB64: bytesToBase64(src.bytes) });
  return res?.ok && res.jpegB64 ? `data:image/jpeg;base64,${res.jpegB64}` : null;
}

/**
 * 切り出し用のバイト列を取得する。
 * @returns {Promise<{ bytes: Uint8Array, mime: string, url?: string } | null>}
 *   url は単体ファイルのときだけ付く（B で FFmpeg に URL を直接渡すため）
 */
async function fetchThumbSource(item, tabId) {
  const pageURL = item.pageURL ?? "";

  // 収集ストリーム: init + 最初の断片
  if (item.isSegmentGroup) {
    const g = getSegmentGroupUrls(tabId, item.groupKey);
    if (!g?.media.length) return null;
    const seg  = await fetchBytes(g.media[0], pageURL);
    const init = g.init ? await fetchBytes(g.init, pageURL) : null;
    return { bytes: concatBytes(init, seg), mime: sniffMediaMime(seg) ?? "video/mp4" };
  }

  // DASH / MSS: 最低画質の映像トラックの init + 最初の断片
  if (isDashUrl(item.url, item.mimeHint)) {
    const info = await fetchDashInfo(item.url, pageURL);
    const rep  = info?.ok ? [...info.videoReps].reverse().find(r => r.segInfo) : null;
    if (!rep) return null;
    const { initUrl, initBytes, segUrls } =
      expandSegmentUrls(rep.segInfo, rep.id, rep.bandwidth, info.mpdDuration);
    if (!segUrls.length) return null;
    const seg  = await fetchBytes(segUrls[0], pageURL);
    const init = initBytes ? new Uint8Array(initBytes)
      : initUrl ? await fetchBytes(initUrl, pageURL) : null;
    return { bytes: concatBytes(init, seg), mime: "video/mp4" };
  }

  // HLS: 最低画質（解像度のあるもの優先。音声のみのバリアントを避ける）の最初の断片
  if (isHlsUrl(item.url, item.mimeHint)) {
    let playlistUrl = item.url;
    const r = await fetchHlsVariants(item.url, pageURL);
    if (r.ok) {
      const v = r.variants.filter(x => x.resolution).at(-1) ?? r.variants.at(-1);
      if (!v) return null;
      playlistUrl = v.url;
    }
    const parsed = parseMediaPlaylist(await fetchTextWithReferer(playlistUrl, pageURL), playlistUrl);
    if (parsed.error || !parsed.segments.length) return null;   // SAMPLE-AES(DRM) 等

    let seg = await fetchBytes(parsed.segments[0], pageURL);
    if (parsed.keyInfo?.method === "AES-128") {
      const key = await fetchAesKey(parsed.keyInfo.uri, pageURL);
      seg = new Uint8Array(await decryptSegment(
        seg.buffer, key, parsed.keyInfo.iv, parsed.mediaSequence, 0));
    }
    const init = parsed.initUri ? await fetchBytes(parsed.initUri, pageURL) : null;
    return { bytes: concatBytes(init, seg), mime: init ? "video/mp4" : (sniffMediaMime(seg) ?? "video/mp2t") };
  }

  // mp4 等の単体ファイル: 先頭だけ
  const head = await fetchBytes(item.url, pageURL, HEAD_BYTES);
  return { bytes: head, mime: sniffMediaMime(head) ?? item.mimeHint ?? "video/mp4", url: item.url };
}

/**
 * バイト列を拡張機能の blob: URL にして <video> で読み、1コマを JPEG にする。
 * 取得範囲の途中（最大1秒）までシークして冒頭の黒画面を避ける。
 */
function frameFromBytes(bytes, mime) {
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const video = document.createElement("video");
  video.muted   = true;
  video.preload = "auto";

  return new Promise((resolve, reject) => {
    const finish = (err, value) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(blobUrl);
      err ? reject(err) : resolve(value);
    };
    const timer = setTimeout(() => finish(new Error("timeout")), FRAME_TIMEOUT_MS);
    const draw = () => {
      try { finish(null, toThumbDataURL(video, video.videoWidth, video.videoHeight)); }
      catch (err) { finish(err); }
    };

    video.addEventListener("error", () => finish(new Error("decode")), { once: true });
    video.addEventListener("loadeddata", () => {
      if (!video.videoWidth) return finish(new Error("no_video"));
      const b = video.buffered;
      if (!b.length) return draw();
      const target = b.start(0) + Math.min(1, (b.end(0) - b.start(0)) / 2);
      if (Math.abs(target - video.currentTime) < 0.01) return draw();
      video.addEventListener("seeked", draw, { once: true });
      video.currentTime = target;
    }, { once: true });

    video.src = blobUrl;
  });
}

// ─── C: ページの代表画像 ──────────────────────────────────────────────────────

/** content script からページの代表画像 URL を受け取り、縮小した dataURL にする。 */
async function thumbFromPageImage(tabId, pageURL) {
  try {
    const imgUrl = await browser.tabs.sendMessage(tabId, { type: "GET_PAGE_IMAGE" });
    if (!imgUrl) return null;
    // ponytail: 同じページの item ごとに同じ画像を取り直す（同時2件・小さい画像なので許容）。
    // 件数が多いページで問題になればタブ単位でキャッシュする。
    const bmp = await createImageBitmap(new Blob([await fetchBytes(imgUrl, pageURL)]));
    return toThumbDataURL(bmp, bmp.width, bmp.height);
  } catch (_) {
    return null;   // content script 未注入・画像なし・取得失敗はいずれもプレースホルダーのまま
  }
}

// ─── ヘルパー ─────────────────────────────────────────────────────────────────

/** 画像/動画フレームを THUMB_W × THUMB_H に収めて（余白は黒）JPEG の dataURL にする */
function toThumbDataURL(source, sw, sh) {
  const canvas = document.createElement("canvas");
  canvas.width  = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  const scale = Math.min(THUMB_W / (sw || THUMB_W), THUMB_H / (sh || THUMB_H));
  const dw = Math.round((sw || THUMB_W) * scale);
  const dh = Math.round((sh || THUMB_H) * scale);
  ctx.drawImage(source, (THUMB_W - dw) / 2, (THUMB_H - dh) / 2, dw, dh);
  return canvas.toDataURL("image/jpeg", 0.7);
}

/**
 * URL を Referer 付きで取得してバイト列を返す。maxBytes 指定時は Range で offset から
 * maxBytes だけを要求し、配信元が Range 非対応で全量を返しても maxBytes で読むのをやめる。
 * offset > 0 で Range 非対応（200）の場合は、別の位置のバイト列になるので例外にする。
 */
async function fetchBytes(url, pageURL, maxBytes, offset = 0) {
  if (pageURL) pendingReferers.set(url, pageURL);
  try {
    const res = await fetch(url, maxBytes
      ? { headers: { Range: `bytes=${offset}-${offset + maxBytes - 1}` } } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (offset > 0 && res.status !== 206) throw new Error("range_not_supported");
    if (!maxBytes || !res.body) return new Uint8Array(await res.arrayBuffer());

    const reader = res.body.getReader();
    const chunks = [];
    let len = 0;
    while (len < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      len += value.length;
    }
    reader.cancel().catch(() => {});
    return concatBytes(...chunks).subarray(0, maxBytes);
  } finally {
    pendingReferers.delete(url);
  }
}

/** Uint8Array を連結する（null は読み飛ばす） */
function concatBytes(...parts) {
  const list = parts.filter(Boolean);
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of list) { out.set(p, off); off += p.length; }
  return out;
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}
