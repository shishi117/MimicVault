// tests/unit/deploy/macPolicy.test.js — MimicVault
// macOS の plist ポリシー追加・削除の自己チェック（defaults の代わりにメモリ上の store を使う）。
// 実行: npx vitest run tests/unit/deploy/macPolicy.test.js

"use strict";

const assert = require("assert");
const { toPlistXml, install, beginUninstall, endUninstall, EXT_ID } = require("../../../deploy/mac-policy");

const memStore = (init = {}) => {
  const data = JSON.parse(JSON.stringify(init));
  return {
    data,
    get: (k) => (k in data ? JSON.parse(JSON.stringify(data[k])) : undefined),
    set: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)); },
    del: (k) => { delete data[k]; },
  };
};

const policies = {
  ExtensionSettings: { [EXT_ID]: { installation_mode: "force_installed", install_url: "file:///Users/a/.mimicvault/mimicvault.xpi" } },
  Preferences: { "extensions.allowPrivateBrowsingByDefault": { Value: true, Status: "locked" } },
};

test("toPlistXml: 入れ子・真偽値・XML特殊文字を plist に変換する", () => {
  assert.strictEqual(
    toPlistXml({ a: true, "b&c": ["<x>", 1] }),
    "<dict><key>a</key><true/><key>b&amp;c</key><array><string>&lt;x&gt;</string><integer>1</integer></array></dict>",
  );
});

test("インストール→アンインストールで元の状態に戻り、他のポリシーは残る", () => {
  const before = {
    AppleLanguages: ["ja"],                                   // Firefox 自身の設定（ポリシー以外）
    ExtensionSettings: { "other@x": { installation_mode: "blocked" } },
    DisableTelemetry: true,
  };
  const store = memStore(before);

  const enabledByUs = install(store, policies);
  assert.strictEqual(enabledByUs, true);
  assert.strictEqual(store.data.EnterprisePoliciesEnabled, true);
  assert.deepStrictEqual(Object.keys(store.data.ExtensionSettings).sort(), [EXT_ID, "other@x"].sort());

  assert.strictEqual(beginUninstall(store), false);           // install 時に有効化済み
  assert.ok(!(EXT_ID in store.data.ExtensionSettings));
  assert.deepStrictEqual(store.data.Extensions, { Uninstall: [EXT_ID] });

  endUninstall(store, policies, enabledByUs);
  assert.deepStrictEqual(store.data, before);
});

test("元からポリシーが有効なら、アンインストールで EnterprisePoliciesEnabled を消さない", () => {
  const store = memStore({ EnterprisePoliciesEnabled: true });
  const enabledByUs = install(store, policies);
  assert.strictEqual(enabledByUs, false);
  beginUninstall(store);
  endUninstall(store, policies, enabledByUs);
  assert.deepStrictEqual(store.data, { EnterprisePoliciesEnabled: true });
});
