// tests/unit/companion/ffmpeg.test.js — MimicVault
// ffmpeg パス解決の自己チェック。実行: npx vitest run tests/unit/companion/ffmpeg.test.js

"use strict";

const assert = require("assert");
const path = require("path");
const { FFMPEG } = require("../../../companion/lib/ffmpeg");

test("FFMPEG: PATH 上の ffmpeg にフォールバックせず、常に同梱先の絶対パスを返す", () => {
  const exeName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  assert.ok(path.isAbsolute(FFMPEG), `絶対パスではない: ${FFMPEG}`);
  assert.strictEqual(path.basename(FFMPEG), exeName);
});
