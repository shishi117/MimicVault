// deploy/mac-policy.js — MimicVault
// macOS: Firefox の enterprise policy を plist（ユーザー単位の defaults）で配る / 外す。
//
// Firefox.app の中（Contents/Resources/distribution/policies.json）に置く方式は、
// macOS 13 以降のアプリ管理保護で拒否される・アプリの署名が崩れるため使わない（Issue #35）。
// 代わりに ~/Library/Preferences/<Firefox のバンドルID>.plist へ defaults コマンドで書き込む
// （sudo 不要。Firefox Developer Edition は org.mozilla.firefoxdeveloperedition）。
//
// 内容は Windows / Linux と共通の deploy/policies.json から作る（雛形は変更しない）。
// 既存の他のポリシーは消さないよう、ExtensionSettings / Preferences などは
// MimicVault の項目だけを追加・削除する。
//
// Usage:
//   node deploy/mac-policy.js install         <Firefox.app> <XPI のパス>
//   node deploy/mac-policy.js uninstall-begin <Firefox.app>   # 強制削除用の一時ポリシーを配置
//   node deploy/mac-policy.js uninstall-end   <Firefox.app>   # MimicVault の項目を全部外す
"use strict";

const { execFileSync } = require("child_process");
const fs   = require("fs");
const os   = require("os");
const path = require("path");

const EXT_ID   = "mimicvault@local";
const ENABLED  = "EnterprisePoliciesEnabled";
// EnterprisePoliciesEnabled を MimicVault が有効にした印。元から有効だった場合は
// アンインストールで消さない（他のポリシーまで無効にしてしまうため）。
const MARKER   = path.join(os.homedir(), ".mimicvault", "policies-enabled-by-mimicvault");
const TEMPLATE = path.join(__dirname, "policies.json");

// ─── plist（XML 断片）への変換 ────────────────────────────────────────────────
function xmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toPlistXml(v) {
  if (typeof v === "boolean") return v ? "<true/>" : "<false/>";
  if (typeof v === "number")  return Number.isInteger(v) ? `<integer>${v}</integer>` : `<real>${v}</real>`;
  if (typeof v === "string")  return `<string>${xmlEscape(v)}</string>`;
  if (Array.isArray(v))       return `<array>${v.map(toPlistXml).join("")}</array>`;
  if (v && typeof v === "object") {
    return `<dict>${Object.entries(v).map(([k, x]) => `<key>${xmlEscape(k)}</key>${toPlistXml(x)}`).join("")}</dict>`;
  }
  throw new Error(`plist に変換できない値です: ${v}`);
}

// ─── 書き込み先（defaults コマンド）─────────────────────────────────────────
// store = { get(key), set(key, value), del(key) }。テストではメモリ上の実装に差し替える。
function defaultsStore(domain) {
  const run = (args, opts = {}) => execFileSync("defaults", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], ...opts });
  const exists = (key) => { try { run(["read", domain, key]); return true; } catch (_) { return false; } };
  return {
    get(key) {
      if (!exists(key)) return undefined;
      // 読めない値（JSON にできない型など）は例外のまま止める。{} 扱いで上書きすると他の設定を消すため。
      // defaults read の出力は旧形式で解析しにくいため、書き出した plist から plutil で JSON として取り出す
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mimicvault-"));
      try {
        const file = path.join(tmp, "domain.plist");
        run(["export", domain, file]);
        const extract = (fmt) => execFileSync("plutil", ["-extract", key, fmt, "-o", "-", file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        try {
          return JSON.parse(extract("json"));
        } catch (_) {
          // plutil の json は最上位が dict / array の値しか出力できず、真偽値（EnterprisePoliciesEnabled 等）は
          // "Invalid object in plist for JSON format" で失敗するため、単一の値は raw で読む（macOS 12 以降）。
          // dict 内に日付などがあって json にできない場合は raw も失敗し、例外のまま止まる。
          // ponytail: 文字列の "true"/"false" も真偽値として扱い、数値は文字列のまま返す（今読む単一の値は真偽値だけのため）
          const raw = extract("raw").replace(/\n$/, "");
          return raw === "true" ? true : raw === "false" ? false : raw;
        }
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    set(key, value) { run(["write", domain, key, toPlistXml(value)]); },
    del(key)        { if (exists(key)) run(["delete", domain, key]); },
  };
}

// ─── 追加・削除の手順（store に対する純粋な操作）────────────────────────────
function mergeIn(store, key, entries) {
  store.set(key, { ...(store.get(key) || {}), ...entries });
}

function removeFrom(store, key, names) {
  const cur = store.get(key);
  if (!cur) return;
  for (const n of names) delete cur[n];
  if (Object.keys(cur).length) store.set(key, cur);
  else store.del(key);
}

/** policies（policies.json の "policies"）を追加し、ポリシー機能を有効にする。MimicVault が有効にしたなら true。 */
function install(store, policies) {
  const enabledByUs = store.get(ENABLED) !== true;
  for (const [key, entries] of Object.entries(policies)) mergeIn(store, key, entries);
  store.set(ENABLED, true);
  return enabledByUs;
}

/**
 * 強制インストール指定を外し、Extensions.Uninstall に MimicVault を加える（この後 Firefox を
 * 一度起動すると、プロファイルから拡張機能が削除される）。MimicVault が有効にしたなら true。
 */
function beginUninstall(store) {
  const enabledByUs = store.get(ENABLED) !== true;
  removeFrom(store, "ExtensionSettings", [EXT_ID]);
  const ext = store.get("Extensions") || {};
  ext.Uninstall = [...new Set([...(ext.Uninstall || []), EXT_ID])];
  store.set("Extensions", ext);
  store.set(ENABLED, true);
  return enabledByUs;
}

/** MimicVault が加えた項目をすべて外す。enabledByUs なら EnterprisePoliciesEnabled も消す。 */
function endUninstall(store, policies, enabledByUs) {
  const ext = store.get("Extensions");
  if (ext) {
    ext.Uninstall = (ext.Uninstall || []).filter((id) => id !== EXT_ID);
    if (!ext.Uninstall.length) delete ext.Uninstall;
    if (Object.keys(ext).length) store.set("Extensions", ext);
    else store.del("Extensions");
  }
  for (const [key, entries] of Object.entries(policies)) removeFrom(store, key, Object.keys(entries));
  if (enabledByUs) store.del(ENABLED);
}

// ─── コマンドライン ─────────────────────────────────────────────────────────
function loadPolicies(xpiPath) {
  const raw = fs.readFileSync(TEMPLATE, "utf8").replace(/__XPI_PATH__/g, xpiPath);
  return JSON.parse(raw).policies;
}

function bundleId(app) {
  return execFileSync("defaults", ["read", path.join(app, "Contents", "Info"), "CFBundleIdentifier"], { encoding: "utf8" }).trim();
}

function main([cmd, app, xpiPath]) {
  if (!cmd || !app || (cmd === "install" && !xpiPath)) {
    console.error("Usage: node deploy/mac-policy.js install <Firefox.app> <xpi> | uninstall-begin <Firefox.app> | uninstall-end <Firefox.app>");
    process.exit(2);
  }
  const domain = bundleId(app);
  const store  = defaultsStore(domain);
  const policies = loadPolicies(xpiPath || "");

  if (cmd === "install") {
    if (install(store, policies)) { fs.mkdirSync(path.dirname(MARKER), { recursive: true }); fs.writeFileSync(MARKER, ""); }
    console.log(`[OK] ポリシーを書き込みました: ~/Library/Preferences/${domain}.plist`);
  } else if (cmd === "uninstall-begin") {
    if (beginUninstall(store)) { fs.mkdirSync(path.dirname(MARKER), { recursive: true }); fs.writeFileSync(MARKER, ""); }
    console.log(`[OK] 強制削除用の一時ポリシーを書き込みました: ${domain}`);
  } else if (cmd === "uninstall-end") {
    endUninstall(store, policies, fs.existsSync(MARKER));
    fs.rmSync(MARKER, { force: true });
    console.log(`[OK] MimicVault のポリシーを外しました: ${domain}`);
  } else {
    console.error(`不明なコマンドです: ${cmd}`);
    process.exit(2);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { toPlistXml, install, beginUninstall, endUninstall, EXT_ID };
