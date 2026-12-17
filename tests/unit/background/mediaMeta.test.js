// tests/unit/background/mediaMeta.test.js — MimicVault
// 単体 mp4 の再生時間読み取り（readMp4Box / mvhdDurationInMoov）の自己チェック。
// 実行: npx vitest run tests/unit/background/mediaMeta.test.js
"use strict";

const assert = require("assert");
const { readMp4Box, mvhdDurationInMoov } = require("../../../background/mediaMeta");
const { box, fullBox, u32be, concatBytes } = require("../../../background/mp4BoxWriter");

// mvhd v0: 作成/更新時刻(4+4) → timescale(4) → duration(4)
const mvhdV0 = (timescale, duration) =>
  fullBox("mvhd", 0, 0, u32be(0), u32be(0), u32be(timescale), u32be(duration));
// mvhd v1: 作成/更新時刻(8+8) → timescale(4) → duration(8)
const mvhdV1 = (timescale, duration) =>
  fullBox("mvhd", 1, 0, new Uint8Array(16), u32be(timescale), u32be(0), u32be(duration));

test("mvhd v0 / v1 から秒数を読む（moov 内で mvhd より前に別の box があっても可）", () => {
  const v0 = box("moov", box("udta"), mvhdV0(1000, 6000));
  assert.strictEqual(mvhdDurationInMoov(v0, 0), 6);
  const v1 = box("moov", mvhdV1(90000, 900000));
  assert.strictEqual(mvhdDurationInMoov(v1, 0), 10);
});

test("トップレベルの box をたどって末尾の moov に着く（mdat を読み飛ばす）", () => {
  const file = concatBytes([box("ftyp", new Uint8Array(8)), box("mdat", new Uint8Array(100)),
    box("moov", mvhdV0(600, 1800))]);
  let pos = 0, b;
  while ((b = readMp4Box(file, pos)).type !== "moov") pos += b.size;
  assert.strictEqual(mvhdDurationInMoov(file, pos), 3);
});

test("mp4 でない（WebM）・長さ不明は null", () => {
  assert.strictEqual(readMp4Box(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]), 0), null);
  assert.strictEqual(mvhdDurationInMoov(box("moov", mvhdV0(1000, 0xffffffff)), 0), null);
  assert.strictEqual(mvhdDurationInMoov(box("moov", box("trak")), 0), null);
});
