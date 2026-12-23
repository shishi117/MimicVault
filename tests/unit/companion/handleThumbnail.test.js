// tests/unit/companion/handleThumbnail.test.js — MimicVault
// handleThumbnail の自己チェック。実行: npx vitest run tests/unit/companion/handleThumbnail.test.js
// 切り出しのテストは、companion が使う同梱 ffmpeg（companion/ffmpeg）が無い環境では skip する
// （companion は PATH 上の ffmpeg を使わないため、テストも同じ ffmpeg で行う）。
"use strict";

const assert = require("assert");
const { spawnSync } = require("child_process");
const handleThumbnail = require("../../../companion/lib/handleThumbnail");
const { FFMPEG } = require("../../../companion/lib/ffmpeg");

const hasFfmpeg = spawnSync(FFMPEG, ["-version"]).status === 0;

/** handleThumbnail が stdout に書く Native Messaging フレームを横取りして応答を返す */
async function call(msg) {
  const orig = process.stdout.write;
  let reply;
  process.stdout.write = (buf) => { reply = JSON.parse(Buffer.from(buf).subarray(4).toString()); return true; };
  try { await handleThumbnail({ requestId: 1, ...msg }); } finally { process.stdout.write = orig; }
  return reply;
}

test("handleThumbnail: http(s) 以外の URL は拒否する（ローカルファイル読み出し対策）", async () => {
  const res = await call({ inputUrl: "file:///etc/passwd" });
  assert.strictEqual(res.ok, false);
});

test.skipIf(!hasFfmpeg)("handleThumbnail: MPEG-TS の断片から 160x90 の JPEG を返す", async () => {
  const ts = spawnSync(FFMPEG, [
    "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=2",
    "-c:v", "libx264", "-f", "mpegts", "pipe:1",
  ], { maxBuffer: 64 * 1024 * 1024 }).stdout;

  const res = await call({ inputB64: ts.toString("base64") });
  assert.strictEqual(res.ok, true, res.error);
  const jpeg = Buffer.from(res.jpegB64, "base64");
  assert.deepStrictEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8], "JPEG の先頭マーカー");
  // SOF0 マーカーから高さ・幅を読む
  const sof = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
  assert.deepStrictEqual([jpeg.readUInt16BE(sof + 5), jpeg.readUInt16BE(sof + 7)], [90, 160]);
});
