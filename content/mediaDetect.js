// content/mediaDetect.js — MimicVault
// DOM 走査によるメディア検出 toAbsoluteURL/isMediaCandidate/collectMediaFromDOM/inferMime/sendToBackground

"use strict";

// ─── 設定 ────────────────────────────────────────────────────────────────────

/** src として認識する拡張子のパターン */
const MEDIA_EXTENSIONS = /\.(mp4|webm|mkv|mov|avi|ogg|ogv|flv|m4v|m3u8|mpd)(\?|$)/i;

/** Content-Type に相当するタグ属性 type の許可パターン */
const MEDIA_TYPES = /^video\/|^audio\//i;

// ─── URL の正規化 ─────────────────────────────────────────────────────────────

/**
 * src 属性値を絶対 URL に変換する。
 * blob: / data: は収集対象外（後のステップで対応）。
 */
function toAbsoluteURL(src) {
  if (!src) return null;
  if (src.startsWith("blob:") || src.startsWith("data:")) return null;
  try {
    return new URL(src, document.baseURI).href;
  } catch (_) {
    return null;
  }
}

// ─── メディア候補の判定 ───────────────────────────────────────────────────────

/**
 * URL または type 属性からメディアファイルかどうかを判定する。
 */
function isMediaCandidate(src, type) {
  if (type && MEDIA_TYPES.test(type)) return true;
  if (src && MEDIA_EXTENSIONS.test(src)) return true;
  return false;
}

// ─── DOM 走査 ────────────────────────────────────────────────────────────────

/**
 * ページ内の全メディア要素を走査して候補 URL を収集する。
 *
 * 収集対象:
 *   - <video src="...">
 *   - <audio src="...">
 *   - <video><source src="..."></video>  （複数ソース形式）
 *
 * 返り値: Map<url, { url, tag, type, mimeHint }>
 */
function collectMediaFromDOM() {
  const found = new Map();

  // <video> と <audio> 要素を対象にする
  const mediaElements = document.querySelectorAll("video, audio");

  for (const el of mediaElements) {
    const tag = el.tagName.toLowerCase(); // "video" or "audio"

    // (A) src 属性が直接ついているケース
    const directSrc = el.getAttribute("src");
    const directType = el.getAttribute("type") || "";
    const absoluteSrc = toAbsoluteURL(directSrc);
    if (absoluteSrc && isMediaCandidate(absoluteSrc, directType)) {
      if (!found.has(absoluteSrc)) {
        found.set(absoluteSrc, {
          url: absoluteSrc,
          tag,
          mimeHint: directType || inferMime(absoluteSrc),
          element: el,                    // DOM参照（サムネイル取得で使用予定）
        });
      }
    }

    // (B) 子の <source> 要素が複数あるケース（画質バリアント等）
    const sources = el.querySelectorAll("source");
    for (const source of sources) {
      const srcAttr = source.getAttribute("src");
      const typeAttr = source.getAttribute("type") || "";
      const absURL = toAbsoluteURL(srcAttr);
      if (absURL && isMediaCandidate(absURL, typeAttr)) {
        if (!found.has(absURL)) {
          found.set(absURL, {
            url: absURL,
            tag,
            mimeHint: typeAttr || inferMime(absURL),
            element: el,
          });
        }
      }
    }
  }

  return found;
}

// ─── MIME ヒント推測 ──────────────────────────────────────────────────────────

/** URL の拡張子から大まかな MIME タイプを推測する */
function inferMime(url) {
  const ext = (url.match(/\.([a-z0-9]+)(\?|$)/i) || [])[1]?.toLowerCase();
  const table = {
    mp4: "video/mp4",
    webm: "video/webm",
    mkv: "video/x-matroska",
    mov: "video/quicktime",
    ogg: "video/ogg",
    ogv: "video/ogg",
    m4v: "video/mp4",
    m3u8: "application/x-mpegURL",
    mpd: "application/dash+xml",
    mp3: "audio/mpeg",
    aac: "audio/aac",
    flac: "audio/flac",
  };
  return table[ext] || "video/*";
}

// ─── ページ見出しの取得（ファイル名の %title 用） ────────────────────────────

/**
 * 動画フレーム付近の「タイトルらしきもの」を推定して返す。
 * 多くの動画サイトは SEO のため動画タイトルを <h1> に入れているため、
 * これを最優先にする。見つからなければ document.title にフォールバックする。
 *
 * 既知の簡略化: <h1> が複数ある/無関係なページ見出しのみのレイアウトでは
 * 外れることがある（サイト別のセレクタ分岐は作らない方針のため汎用判定のみ）。
 */
function getPageHeading() {
  const h1 = document.querySelector("h1");
  const text = h1?.textContent?.trim();
  return text || document.title || "";
}

/**
 * ページの代表画像の絶対 URL を返す（サムネイルを動画から作れなかったときの代わり。
 * background/thumbnail.js）。og:image / twitter:image → video の poster の順。無ければ "".
 */
function getPageImage() {
  const meta = document.querySelector(
    'meta[property="og:image"], meta[name="og:image"], meta[name="twitter:image"], meta[property="twitter:image"]'
  )?.content;
  const poster = [...document.querySelectorAll("video[poster]")].map(v => v.poster).find(Boolean);
  try {
    const url = new URL(meta || poster || "", document.baseURI).href;
    return /^(https?|data):/.test(url) && (meta || poster) ? url : "";
  } catch (_) {
    return "";
  }
}

// ─── 他タブの動画を自動で見つける（background/tabs.js の probeOtherTabs から） ─────

/**
 * ページ本文（HTML・インラインスクリプト）に書かれた HLS/DASH マニフェストの URL を拾う。
 * 再生ボタンを押すまでマニフェストを取りに行かないプレイヤーでも、設定 JSON 等に
 * URL が直書きされていれば再生せずに見つかる。JSON の "\/" エスケープと
 * HTML の "&amp;"・JSON の "\u0026" を戻す。
 * ponytail: 正規表現による素朴な抽出。URL を JS で組み立てるサイトでは見つからない
 * （そちらは下の消音再生で拾う）。
 */
const PAGE_MANIFEST_RE = /https?:(?:\\?\/){2}[^\s"'<>]+?\.(?:m3u8|mpd)\b(?:\?[^\s"'<>]*)?/gi;

function findManifestUrls(text) {
  const urls = new Set();
  for (const [m] of text.matchAll(PAGE_MANIFEST_RE)) {
    urls.add(m.replace(/\\\//g, "/").replace(/\\u0026|&amp;/gi, "&"));
  }
  return [...urls];
}

/** 消音再生でプレイヤーに動画を取りに行かせる時間（その間の通信を webRequest が拾う） */
const PROBE_PLAY_MS = 4000;

/**
 * このタブの動画を、ユーザがタブを開いて再生しなくても見つかるようにする。
 * 1. DOM とページ本文から URL を探す
 * 2. まだ一度も再生されていない <video> を消音で数秒だけ再生し、元の状態に戻す
 *    （再生済みの動画は既に通信が起きて検出済みのため触らない）
 * 既知の制限: content script はトップフレームのみなので、iframe 埋め込みの
 * プレイヤーは再生できない。ブラウザの自動再生設定が「音声と動画をブロック」だと再生されない。
 */
async function probeMedia() {
  sendToBackground(collectMediaFromDOM());
  const pageUrls = findManifestUrls(document.documentElement.innerHTML)
    .map(url => [url, { url, tag: "video", mimeHint: inferMime(url) }]);
  sendToBackground(new Map(pageUrls));

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const videos = [...document.querySelectorAll("video")].filter(v => v.paused && v.played.length === 0);
  await Promise.all(videos.map(async (v) => {
    const { muted } = v;
    v.muted = true;
    // src の無い <video> では play() が解決しないことがあるので待ち時間で打ち切る
    await Promise.race([v.play().catch(() => {}), sleep(PROBE_PLAY_MS)]);
    await sleep(PROBE_PLAY_MS);
    v.pause();
    if (v.currentTime > 0) v.currentTime = 0;
    v.muted = muted;
  }));
}

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "PROBE_MEDIA") {
    probeMedia().finally(() => sendResponse(true));
    return true;
  }
  if (message.type === "GET_PAGE_HEADING") {
    sendResponse(getPageHeading());
    return true;
  }
  if (message.type === "GET_PAGE_IMAGE") {
    sendResponse(getPageImage());
    return true;
  }
});

// ─── Background への送信 ──────────────────────────────────────────────────────

/**
 * 収集した候補リストを background script に送信する。
 * element（DOM参照）はシリアライズできないので除外する。
 */
function sendToBackground(mediaMap) {
  if (mediaMap.size === 0) return;

  const items = [...mediaMap.values()].map(({ url, tag, mimeHint }) => ({
    url,
    tag,
    mimeHint,
    pageTitle: document.title,
    pageURL: location.href,
    detectedAt: Date.now(),
  }));

  browser.runtime.sendMessage({
    type: "MEDIA_FOUND",
    items,
  }).catch(() => {
    // ページ遷移直後などで background が応答しない場合は無視
  });
}

if (typeof module !== "undefined") module.exports = { findManifestUrls };

