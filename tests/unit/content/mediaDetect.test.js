// tests/unit/content/mediaDetect.test.js — MimicVault
// findManifestUrls（ページ本文からの HLS/DASH マニフェスト URL 抽出）の自己チェック。
// 実行: npx vitest run tests/unit/content/mediaDetect.test.js

"use strict";

const assert = require("assert");

global.browser = { runtime: { onMessage: { addListener: () => {} } } };
const { findManifestUrls } = require("../../../content/mediaDetect");

test("findManifestUrls: HTML 属性・JSON エスケープ・クエリ付き URL を拾う", () => {
  const html = `
    <video data-src="https://cdn.a.com/v/master.m3u8?token=1&amp;exp=2"></video>
    <script>var cfg = {"hls":"https:\\/\\/cdn.b.com\\/x\\/index.m3u8?sig=a\\u0026t=3","n":1};</script>
    <script>player.load('https://cdn.c.com/d/manifest.mpd');</script>
    <a href="https://example.com/page.html">x</a>
    <img src="https://cdn.d.com/x.mpdata.png">`;
  assert.deepStrictEqual(findManifestUrls(html), [
    "https://cdn.a.com/v/master.m3u8?token=1&exp=2",
    "https://cdn.b.com/x/index.m3u8?sig=a&t=3",
    "https://cdn.c.com/d/manifest.mpd",
  ]);
  assert.deepStrictEqual(findManifestUrls(html + html).length, 3, "同じ URL は1件");
});
