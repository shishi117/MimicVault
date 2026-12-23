// companion/lib/handleThumbnail.js — MimicVault
// 動画から1コマを切り出して JPEG で返す handleThumbnail
"use strict";

const { spawn } = require("child_process");
const fs   = require("fs");
const path = require("path");
const os   = require("os");
const { sendMessage } = require("./io");
const { FFMPEG } = require("./ffmpeg");
const { buildFfmpegHeaders } = require("./handleConvert");

const THUMB_W = 160;
const THUMB_H = 90;
const TIMEOUT_MS = 20_000;

// ─── サムネイル切り出し ───────────────────────────────────────────────────────
/**
 * 拡張機能（background/thumbnail.js）が <video> で読めなかった動画
 * （MPEG-TS の断片、moov が末尾の mp4 等）から、FFmpeg で1コマを切り出す。
 * 入力は次のどちらか:
 *   - inputB64: 断片1つ分などの小さいバイト列（一時ファイルに書き出して読む）
 *   - inputUrl: 単体ファイルの URL（FFmpeg が Range で必要な部分だけ読む）
 *
 * メッセージ形式:
 *   { type: "thumbnail", requestId, inputB64? , inputUrl?, referer?, userAgent? }
 * 応答: { requestId, ok: true, jpegB64 } / { requestId, ok: false, error }
 */
async function handleThumbnail({ requestId, inputB64, inputUrl, referer, userAgent }) {
  if (inputUrl && !/^https?:\/\//i.test(inputUrl)) {
    sendMessage({ requestId, ok: false, error: "inputUrl must be http(s)" });
    return;
  }
  if (!inputB64 && !inputUrl) {
    sendMessage({ requestId, ok: false, error: "inputB64 or inputUrl is required" });
    return;
  }

  let tmp = null;
  let inputArgs;
  if (inputUrl) {
    inputArgs = [
      ...(userAgent ? ["-user_agent", userAgent] : []),
      "-headers", buildFfmpegHeaders(referer),
      // file を許可しない（handleConvert と同じ LFI 対策）
      "-protocol_whitelist", "http,https,tcp,tls",
      "-i", inputUrl,
    ];
  } else {
    tmp = path.join(os.tmpdir(), `ms_thumb_${process.pid}_${requestId}`);
    try {
      fs.writeFileSync(tmp, Buffer.from(inputB64, "base64"));
    } catch (err) {
      sendMessage({ requestId, ok: false, error: `tmp write failed: ${err.message}` });
      return;
    }
    inputArgs = ["-i", tmp];
  }

  try {
    // 冒頭の黒画面を避けて1秒目を狙い、入力が1秒未満で取れなければ先頭のコマにする
    const jpeg = (await extractFrame(["-ss", "1", ...inputArgs])) ?? (await extractFrame(inputArgs));
    sendMessage(jpeg
      ? { requestId, ok: true, jpegB64: jpeg.toString("base64") }
      : { requestId, ok: false, error: "no frame" });
  } finally {
    if (tmp) fs.rm(tmp, { force: true }, () => {});
  }
}

/** FFmpeg で1コマを THUMB_W×THUMB_H（余白は黒）の JPEG にして返す。取れなければ null。 */
function extractFrame(inputArgs) {
  const args = [
    "-hide_banner", "-loglevel", "error",
    ...inputArgs,
    "-frames:v", "1",
    "-vf", `scale=${THUMB_W}:${THUMB_H}:force_original_aspect_ratio=decrease,` +
           `pad=${THUMB_W}:${THUMB_H}:(ow-iw)/2:(oh-ih)/2`,
    "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "5",
    "pipe:1",
  ];
  return new Promise((resolve) => {
    let ff;
    try { ff = spawn(FFMPEG, args); } catch (_) { resolve(null); return; }
    const chunks = [];
    const timer = setTimeout(() => ff.kill(), TIMEOUT_MS);
    ff.stdout.on("data", (c) => chunks.push(c));
    ff.on("error", () => { clearTimeout(timer); resolve(null); });
    ff.on("close", () => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks);
      resolve(out.length ? out : null);
    });
  });
}

module.exports = handleThumbnail;
