// tests/unit/scripts/shellMultibyteVar.test.js — MimicVault
// シェルスクリプトの自己チェック。実行: npx vitest run tests/unit/scripts/shellMultibyteVar.test.js
//
// macOS 標準の bash 3.2 は UTF-8 環境で、変数名の直後にある全角文字（「」等）の
// 先頭バイトまで変数名として読んでしまい、set -u で「unbound variable」になる。
// 全角文字の直前の変数は ${VAR} と波かっこで囲むこと。

"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "../../..");
const files = ["scripts", "deploy", "companion"]
  .flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".sh")).map((f) => `${d}/${f}`))
  .concat("companion/mimic-vault");

test("シェルスクリプト: 全角文字の直前に波かっこなしの $変数 が無い", () => {
  const hits = files.flatMap((f) =>
    fs.readFileSync(path.join(ROOT, f), "utf8").split("\n")
      .map((line, i) => (/\$[A-Za-z_]\w*[^\x00-\x7F]/.test(line) ? `${f}:${i + 1}: ${line.trim()}` : null))
      .filter(Boolean));
  assert.deepStrictEqual(hits, []);
});
