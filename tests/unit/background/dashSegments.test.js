// tests/unit/background/dashSegments.test.js — MimicVault
// expandSegmentUrls の自己チェック。実行: npx vitest run tests/unit/background/dashSegments.test.js
"use strict";

const assert = require("assert");
const { expandSegmentUrls } = require("../../../background/dashSegments");

test("expandSegmentUrls: 幅指定付きの $Number%05d$ テンプレートも展開する", () => {
  const segInfo = {
    type: "template",
    initialization: "init-$RepresentationID$.m4s",
    media: "chunk-$RepresentationID$-$Number%05d$.m4s",
    duration: 2, timescale: 1, startNumber: 1,
    baseURL: "https://example.com/v/",
  };
  const { initUrl, segUrls } = expandSegmentUrls(segInfo, "1", 300000, 5);
  assert.strictEqual(initUrl, "https://example.com/v/init-1.m4s");
  assert.deepStrictEqual(segUrls, [
    "https://example.com/v/chunk-1-00001.m4s",
    "https://example.com/v/chunk-1-00002.m4s",
    "https://example.com/v/chunk-1-00003.m4s",
  ]);
});
