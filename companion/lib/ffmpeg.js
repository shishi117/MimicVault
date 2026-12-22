// companion/lib/ffmpeg.js — MimicVault
// FFmpeg パス解決・バージョン取得・保存先フォルダ
"use strict";

const { execFile } = require("child_process");
const fs   = require("fs");
const path = require("path");
const os   = require("os");

/**
 * 使用する ffmpeg の実行パスを決める。
 *
 * ffmpeg はインストール時に ffmpeg_deploy が companion フォルダへ必ず同梱する
 * 前提のため、PATH 上の ffmpeg は探さない（Firefox から起動された companion は
 * PATH が最小限で、特に macOS では Homebrew の ffmpeg が見えず当てにならない）。
 *
 * 候補は2つ:
 *   - process.execPath のフォルダ: コンパイル済みバイナリ自身の場所（Bun/pkg。
 *     __dirname はスナップショット仮想パスになるためこちらを使う）
 *   - app.js のフォルダ（lib/ の1つ上）: `node app.js` で動かすスクリプトモード用
 * どちらにも無ければ前者を返し、実行時に ENOENT として失敗させる。
 */
function resolveFfmpegPath() {
  const exeName    = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const candidates = [path.dirname(process.execPath), path.join(__dirname, "..")]
    .map((dir) => path.join(dir, exeName));
  return candidates.find((p) => {
    try { return fs.statSync(p).isFile(); } catch (_) { return false; }
  }) ?? candidates[0];
}

const FFMPEG = resolveFfmpegPath();

/**
 * ffmpeg -version を実行してバージョン文字列を返す。
 * ffmpeg が見つからない場合は null を返す（例外はスローしない）。
 */
function getFfmpegVersion() {
  return new Promise((resolve) => {
    execFile(FFMPEG, ["-version"], { timeout: 8000 }, (err, stdout) => {
      if (err) { resolve(null); return; }
      const match = stdout.match(/ffmpeg version ([^\s]+)/);
      resolve(match ? match[1] : "unknown");
    });
  });
}

/**
 * OS ごとのダウンロードフォルダのパスを返す。
 * 存在しない場合はホームディレクトリにフォールバック。
 */
function getDownloadsDir() {
  const home      = os.homedir();
  const downloads = path.join(home, "Downloads");
  try {
    if (fs.statSync(downloads).isDirectory()) return downloads;
  } catch (_) {}
  return home;
}

/**
 * -allowed_segment_extensions（比較的新しい FFmpeg の hls demuxer オプション）
 * に対応しているかを判定する。古い FFmpeg では "Unrecognized option" で
 * 起動自体が失敗するため、渡す前に確認する必要がある。
 * プロセス内でキャッシュし、以後は ffmpeg を再実行しない。
 */
let cachedSupportsSegExt = null;
function supportsAllowedSegmentExtensions() {
  if (cachedSupportsSegExt !== null) return Promise.resolve(cachedSupportsSegExt);
  return new Promise((resolve) => {
    execFile(FFMPEG, ["-hide_banner", "-h", "demuxer=hls"], { timeout: 8000 }, (err, stdout, stderr) => {
      cachedSupportsSegExt = !err && /allowed_segment_extensions/.test(stdout + stderr);
      resolve(cachedSupportsSegExt);
    });
  });
}

module.exports = { FFMPEG, getFfmpegVersion, getDownloadsDir, supportsAllowedSegmentExtensions };
