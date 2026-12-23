// background/mediaMeta.js — MimicVault
// ポップアップ表示用のメタ情報取得 getMediaMeta（方式・長さ・結合後サイズ）

"use strict";

// ─── メディアメタ情報（v0.19.0: ポップアップUI改善） ──────────────────────────

/**
 * DASH / HLS のマニフェストを取得・解析し、ポップアップ表示用のメタ情報を返す。
 *
 * 返り値（成功）: { ok:true, method, durationSec:number|null, sizeBytes:number|null, estimated:true }
 *   method     — "DASH/mux" | "DASH" | "HLS"（mp4 等の単体ファイルは "mp4分割" で durationSec のみ）
 *   durationSec— 結合後（マニフェスト全体）の総再生時間（秒）。不明なら null
 *   sizeBytes  — 結合後サイズの推定値。不明なら null
 * 失敗: { ok:false, error }
 *
 * 既知の簡略化: sizeBytes は bandwidth × durationSec / 8 の推定値。実測は各セグメントの
 * Content-Length を合算する必要があり、そこまではしない（推定には "~" を付けて表示）。
 *
 * @param {string} url       - .mpd / .m3u8 の URL
 * @param {string} mimeHint  - MIME ヒント（判定補助）
 * @param {string} pageURL   - Referer 用の元ページ URL
 */
async function getMediaMeta(url, mimeHint, pageURL) {
  const isHls  = isHlsUrl(url, mimeHint);
  const isDash = isDashUrl(url, mimeHint);

  const estSize = (bw, dur) => (bw > 0 && dur > 0 ? Math.round(bw * dur / 8) : null);

  // ── DASH ──────────────────────────────────────────────────────────────────
  if (isDash) {
    const info = await fetchDashInfo(url, pageURL);       // { ok, videoReps, audioReps, mpdDuration }
    if (!info?.ok) return { ok: false, error: info?.error ?? "dash_failed" };

    const v = info.videoReps?.[0];
    const a = info.audioReps?.[0];
    const durationSec = info.mpdDuration || null;
    const bw = (v?.bandwidth || 0) + (a?.bandwidth || 0);
    const method = (v && a) ? "DASH/mux" : "DASH";
    return { ok: true, method, durationSec, sizeBytes: estSize(bw, durationSec), estimated: true };
  }

  // ── HLS ───────────────────────────────────────────────────────────────────
  if (isHls) {
    const r = await fetchHlsVariants(url, pageURL);       // master: { ok, variants } / media: { ok:false, error:"not_master" }

    let playlistUrl = url;   // 解析対象の Media Playlist URL
    let bw = 0;
    if (r?.ok) {
      const variant = r.variants?.[0];                    // 帯域最大（fetchHlsVariants が降順ソート済み）
      if (!variant) return { ok: false, error: "no_variants" };
      playlistUrl = variant.url;
      bw = variant.bandwidth || 0;
    } else if (r?.error !== "not_master") {
      return { ok: false, error: r?.error ?? "hls_failed" };
    }
    // r.error === "not_master" のときは url 自体が Media Playlist。bw 不明のまま続行。

    // Media Playlist を取得して EXTINF 合計を得る
    if (pageURL) pendingReferers.set(playlistUrl, pageURL);
    let text;
    try {
      const res = await fetch(playlistUrl);
      pendingReferers.delete(playlistUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = await res.text();
    } catch (err) {
      pendingReferers.delete(playlistUrl);
      return { ok: false, error: err.message };
    }

    const parsed = parseMediaPlaylist(text, playlistUrl);
    const durationSec = parsed?.totalDuration || null;
    return { ok: true, method: "HLS", durationSec, sizeBytes: estSize(bw, durationSec), estimated: true };
  }

  // ── mp4 等の単体ファイル: 再生時間だけ（短いプレビュー動画を一覧から隠すのに使う） ──
  // サイズはパネル側が Content-Length をそのまま使うので返さない。
  if (MP4_FAMILY_RE.test(mimeHint) || MP4_FAMILY_RE.test(url)) {
    const durationSec = await fetchMp4DurationSec(url, pageURL).catch(() => null);
    return durationSec
      ? { ok: true, method: "mp4分割", durationSec, sizeBytes: null }
      : { ok: false, error: "no_duration" };
  }

  return { ok: false, error: "not_stream" };
}

// ─── 単体 mp4 の再生時間 ─────────────────────────────────────────────────────

/** moov/mvhd を持つ形式（mp4 / m4v / m4a / mov） */
const MP4_FAMILY_RE = /video\/mp4|audio\/mp4|quicktime|\.(mp4|m4v|m4a|mov)(\?|#|$)/i;

/**
 * mp4 のトップレベルの box をたどり、moov 内の mvhd から再生時間（秒）を読む。
 * 必要な部分だけ Range で取る: 先頭 64KB（moov が先頭ならこれで足りる）、
 * moov が末尾なら mdat を読み飛ばした位置の数 KB。読めなければ null。
 * ponytail: たどる box は16個まで（通常は ftyp/free/mdat/moov の数個）。
 */
async function fetchMp4DurationSec(url, pageURL) {
  let buf = await fetchBytes(url, pageURL, 64 * 1024);
  let bufStart = 0;   // buf の先頭がファイル内のどの位置か
  let pos = 0;        // 今見ている box のファイル内位置

  for (let i = 0; i < 16; i++) {
    // box の頭（size/type）が手元に無ければ、その位置から取り直す
    if (pos + 16 > bufStart + buf.length) {
      buf = await fetchBytes(url, pageURL, 4096, pos);
      bufStart = pos;
    }
    const box = readMp4Box(buf, pos - bufStart);
    if (!box) return null;
    if (box.type === "moov") {
      if (pos + 512 > bufStart + buf.length) {
        buf = await fetchBytes(url, pageURL, 4096, pos);
        bufStart = pos;
      }
      return mvhdDurationInMoov(buf, pos - bufStart);
    }
    if (!box.size) return null;   // size 0 = ファイル末尾まで続く box（この後に moov は無い）
    pos += box.size;
  }
  return null;
}

/**
 * bytes[at] から始まる box の { size, type, header } を返す。読めない・box でなければ null。
 * size が 1 のときは 64bit の largesize（mdat が 4GB 超など）。
 */
function readMp4Box(bytes, at) {
  if (at < 0 || at + 8 > bytes.length) return null;
  const dv   = new DataView(bytes.buffer, bytes.byteOffset);
  const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
  if (!/^[a-zA-Z0-9 ]{4}$/.test(type)) return null;   // mp4 ではない（WebM 等）
  let size = dv.getUint32(at);
  let header = 8;
  if (size === 1) {
    if (at + 16 > bytes.length) return null;
    size = Number(dv.getBigUint64(at + 8));
    header = 16;
  } else if (size !== 0 && size < 8) {
    return null;
  }
  return { size, type, header };
}

/** moov box（bytes[at] から）の子をたどり、mvhd の duration / timescale を秒で返す */
function mvhdDurationInMoov(bytes, at) {
  const moov = readMp4Box(bytes, at);
  if (!moov || moov.type !== "moov") return null;
  const dv  = new DataView(bytes.buffer, bytes.byteOffset);
  const end = moov.size ? Math.min(at + moov.size, bytes.length) : bytes.length;
  for (let p = at + moov.header; p + 8 <= end;) {
    const box = readMp4Box(bytes, p);
    if (!box || !box.size) return null;
    if (box.type === "mvhd") {
      const v1 = bytes[p + box.header] === 1;   // version 1 は時刻・長さが 64bit
      const tsAt = p + box.header + (v1 ? 20 : 12);
      if (tsAt + (v1 ? 12 : 8) > bytes.length) return null;
      const timescale = dv.getUint32(tsAt);
      const duration  = v1 ? Number(dv.getBigUint64(tsAt + 4)) : dv.getUint32(tsAt + 4);
      // 0xFFFFFFFF(…) は「長さ不明」
      if (!timescale || !duration || duration === 0xffffffff) return null;
      return duration / timescale;
    }
    p += box.size;
  }
  return null;
}

if (typeof module !== "undefined") module.exports = { readMp4Box, mvhdDurationInMoov };
