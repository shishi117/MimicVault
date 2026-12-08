// tests/unit/background/mediaHelpers.test.js — MimicVault
// octet-stream 対応: sniffMediaMime（先頭バイト判定）と inferExt（画像拡張子の偽装対策）の自己チェック。
// 実行: npx vitest run tests/unit/background/mediaHelpers.test.js

"use strict";

const assert = require("assert");
const { sniffMediaMime } = require("../../../background/mediaHelpers");
const { inferExt, urlPathExt } = require("../../../background/urlHelpers");

const bytes = (arr, size = 512) => { const b = new Uint8Array(size); b.set(arr); return b; };
const ascii = s => [...s].map(c => c.charCodeAt(0));

test("sniffMediaMime: マジックナンバーで動画/音声を判定し、画像は null", () => {
  assert.strictEqual(sniffMediaMime(bytes([0, 0, 0, 0x20, ...ascii("ftypisom")])), "video/mp4");
  assert.strictEqual(sniffMediaMime(bytes([0, 0, 0, 0x18, ...ascii("styp")])), "video/mp4");
  const ts = bytes([0x47]); ts[188] = 0x47;
  assert.strictEqual(sniffMediaMime(ts), "video/mp2t");
  assert.strictEqual(sniffMediaMime(bytes([0x1a, 0x45, 0xdf, 0xa3])), "video/webm");
  assert.strictEqual(sniffMediaMime(bytes(ascii("ID3"))), "audio/mpeg");
  assert.strictEqual(sniffMediaMime(bytes(ascii("OggS"))), "video/ogg");
  assert.strictEqual(sniffMediaMime(bytes([0xff, 0xd8, 0xff, 0xe0])), null, "JPEG");
  assert.strictEqual(sniffMediaMime(bytes([0x89, ...ascii("PNG")])), null, "PNG");
  assert.strictEqual(sniffMediaMime(new Uint8Array(0)), null, "空");
});

test("inferExt/urlPathExt: 画像拡張子の URL は MIME から拡張子を決める", () => {
  assert.strictEqual(inferExt("https://h/a.jpg?x=1", "video/mp4"), "mp4");
  assert.strictEqual(inferExt("https://h/a.mp4", "video/webm"), "mp4", "動画拡張子は従来どおり URL 優先");
  assert.strictEqual(inferExt("https://h/stream", "video/mp2t"), "ts");
  assert.strictEqual(urlPathExt("https://h/a/b.JPEG?v=1.2"), "JPEG");
  assert.strictEqual(urlPathExt("https://h/v1.2/stream?x=a.jpg"), "");
});
