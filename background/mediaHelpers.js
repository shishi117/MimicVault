// background/mediaHelpers.js — MimicVault
// MIME/ヘッダ推定ヘルパー getHeader/inferMimeFromUrl/resolveTag

"use strict";

// ─── ヘルパー ─────────────────────────────────────────────────────────────────

function getHeader(headers, name) {
  const lower = name.toLowerCase();
  return headers.find(h => h.name.toLowerCase() === lower)?.value ?? null;
}

function inferMimeFromUrl(url) {
  const ext = (url.match(/\.([a-z0-9]+)(\?|#|$)/i) ?? [])[1]?.toLowerCase();
  const table = {
    mp4: "video/mp4",   webm: "video/webm",  mkv: "video/x-matroska",
    mov: "video/quicktime", m4v: "video/mp4", ogg: "video/ogg",
    ogv: "video/ogg",   ts: "video/mp2t",    m2ts: "video/mp2t",
    m4s: "video/iso.segment", m3u8: "application/x-mpegURL",
    mpd: "application/dash+xml", mp3: "audio/mpeg",
    aac: "audio/aac",   flac: "audio/flac",  opus: "audio/opus",
    m4a: "audio/mp4",   wav: "audio/wav",
  };
  return table[ext] ?? "video/*";
}

function resolveTag(mime) {
  return /^audio\//i.test(mime) ? "audio" : "video";
}


/**
 * 先頭バイト（マジックナンバー）から動画/音声の MIME を判定する。
 * application/octet-stream で配信され、URL 拡張子からも種類が分からないファイル用。
 * ponytail: 主要形式のみ（MP4系/TS/WebM・MKV/MP3(ID3)/Ogg）。必要になれば追加する。
 * @param {Uint8Array} b - ファイル先頭（TS 判定には 189 バイト以上必要）
 * @returns {string|null} 判定できなければ null
 */
function sniffMediaMime(b) {
  const ascii = (start, len) => String.fromCharCode(...b.subarray(start, start + len));
  if (/^(ftyp|styp|moof)$/.test(ascii(4, 4))) return "video/mp4";
  if (b[0] === 0x47 && b[188] === 0x47) return "video/mp2t";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (ascii(0, 3) === "ID3") return "audio/mpeg";
  if (ascii(0, 4) === "OggS") return "video/ogg";
  return null;
}

if (typeof module !== "undefined") {
  module.exports = { inferMimeFromUrl, resolveTag, sniffMediaMime };
}
