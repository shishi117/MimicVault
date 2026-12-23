// stories/popup.stories.js — サイドパネル（popup/popup.html）の表示パターン
// 実 HTML/CSS/JS をそのまま使い、background からの応答だけをダミーデータで差し替える。
// 各 args は Storybook の Controls パネルから編集できる。

import html from "../popup/popup.html?raw";
import { renderPage, clickInFrame, whenReady } from "./renderPage.js";

// サムネイル代わりの単色画像
const thumb = (hue) => "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="hsl(${hue} 55% 45%)"/></svg>`);

const HLS_URL  = "https://stream.example.net/movie/master.m3u8";
const DASH_URL = "https://media.example.org/vod/manifest.mpd";

const ITEMS = [
  { url: "https://cdn.example.com/videos/sample.mp4", tag: "video", contentLength: 52_428_800, detectedAt: 4, thumbnail: thumb(200) },
  { url: HLS_URL,  tag: "video", mimeHint: "application/vnd.apple.mpegurl", detectedAt: 3, thumbnail: thumb(20) },
  { url: DASH_URL, tag: "video", mimeHint: "application/dash+xml", detectedAt: 2, thumbnail: thumb(120) },
  { url: "https://audio.example.com/podcast/ep12.m4a", tag: "audio", contentLength: 4_200_000, detectedAt: 1 },
  { url: "https://seg.example.jp/chunks/", tag: "video", isSegmentGroup: true, segmentCount: 128, groupKey: "g1", detectedAt: 0 },
];

const MEDIA_META = {
  [HLS_URL]:  { ok: true, method: "HLS",      durationSec: 1834, sizeBytes: 812_000_000, estimated: true },
  [DASH_URL]: { ok: true, method: "DASH/mux", durationSec: 600,  sizeBytes: 300_000_000, estimated: true },
};

const HLS_VARIANTS = {
  ok: true,
  variants: [
    { resolution: "1920x1080", bandwidth: 5_000_000, url: "https://stream.example.net/movie/1080.m3u8" },
    { resolution: "1280x720",  bandwidth: 2_800_000, url: "https://stream.example.net/movie/720.m3u8" },
    { resolution: "854x480",   bandwidth: 1_200_000, url: "https://stream.example.net/movie/480.m3u8" },
  ],
};

const DASH_INFO = {
  ok: true,
  mpdDuration: 600,
  videoReps: [
    { id: "v1", width: 1920, height: 1080, bandwidth: 4_500_000, codecs: "avc1.640028", segInfo: {} },
    { id: "v2", width: 1280, height: 720,  bandwidth: 2_500_000, codecs: "avc1.4d401f", segInfo: {} },
  ],
  audioReps: [
    { id: "a1", lang: "ja", bandwidth: 128_000, codecs: "mp4a.40.2", segInfo: {} },
  ],
};

export default {
  title: "Popup（サイドパネル）",
  render: (args, { globals }) => renderPage(html, "popup", args, { width: "380px", height: "640px", theme: globals.theme }),
  args: {
    latencyMs: 300,
    companionStatus: "connected",
    pageTitle: "【公式】サンプルアニメ 第12話「はじまりの朝」本編ノーカット配信",
    items: ITEMS,
    mediaMeta: MEDIA_META,
    hlsVariants: HLS_VARIANTS,
    dashInfo: DASH_INFO,
    liveSessions: [],
    bookmarkFolders: [
      { id: "f1", title: "ブックマークツールバー", depth: 0 },
      { id: "f2", title: "動画", depth: 1 },
    ],
    bookmarkLinks: {
      f1: [
        { id: "b1", title: "サンプル動画ページ", url: "https://example.com/watch/1" },
        { id: "b2", title: "ライブ配信アーカイブ", url: "https://example.com/watch/2" },
      ],
      f2: [],
    },
    settings: {},
  },
  argTypes: {
    companionStatus: { control: "select", options: ["connected", "disconnected", "error", "disabled"] },
    latencyMs: { control: { type: "number", min: 0, step: 100 }, description: "偽 background の応答遅延（ms）" },
  },
};

export const メディア一覧 = {};

export const 検出なし = { args: { items: [] } };

export const タイトル取得不可 = { args: { pageTitle: "" } };

export const DASHトラック展開 = { play: clickInFrame(".media-item--dash") };

export const HLS画質取得エラー = { args: { hlsVariants: { ok: false, error: "http_403" } } };

export const ライブ録画中 = {
  args: {
    liveSessions: [{ url: HLS_URL, state: "recording", totalSegments: 42, chunkIndex: 1, stem: "movie", filename: "movie_live.ts" }],
  },
};

export const Companion未接続 = { args: { companionStatus: "disconnected" } };

// 別タブの動画（行ごとに検出元タブのタイトル）と、他タブのパネルで始めたDLの状況を表示する
export const 全タブとDL状況 = {
  args: {
    items: [
      ...ITEMS,
      { url: "https://other.example.com/clip.mp4", tag: "video", contentLength: 30_000_000, detectedAt: 5,
        tabId: 2, tabTitle: "別タブで開いている動画ページ", thumbnail: thumb(300) },
    ],
    dlStates: [
      { map: "download", key: "https://other.example.com/clip.mp4", value: { state: "downloading", progress: 62 } },
      { map: "hls",      key: HLS_URL, value: { state: "fetching", current: 120, total: 300 } },
      { map: "download", key: "https://cdn.example.com/videos/sample.mp4", value: { state: "complete" } },
    ],
  },
};

export const ブックマーク一括DL = { play: clickInFrame("#bookmark-btn") };

// 回帰チェック: 読み込み途中でブックマークパネルを開いても、後から届いた一覧の
// 再描画（loadMediaList / loadMediaMeta → renderList）でメディア側が重なって出ないこと。
// 失敗すると play のエラーとして表示される。
export const ブックマーク読み込み中に開く = {
  args: { latencyMs: 400 },
  play: async (ctx) => {
    await whenReady("#bookmark-btn", (win) => win.document.getElementById("bookmark-btn").click(), false)(ctx);
    await whenReady("#bookmark-list li", (win) => {
      const shown = ["#toolbar", "#media-list", "#state-empty", "#state-no-match"]
        .filter(sel => !win.document.querySelector(sel).classList.contains("hidden"));
      if (shown.length) throw new Error(`ブックマーク表示中にメディア側が表示されている: ${shown.join(", ")}`);
    })(ctx);
  },
};

// ダウンロードボタンの各状態を並べて表示する（実際の状態反映関数をそのまま呼ぶ）
export const ボタン状態 = {
  play: whenReady(".media-item .dl-btn", (win) => {
    const btns = [...win.document.querySelectorAll(".media-item > .dl-btn")];
    const states = [
      { state: "downloading", progress: 45 },
      { state: "complete" },
      { state: "error" },
      { state: "downloading", progress: 0 },
    ];
    states.forEach((ds, i) => btns[i] && win.applyDownloadButtonState(btns[i], ds));
    const variantBtn = win.document.querySelector(".hls-variant-item .dl-btn");
    if (variantBtn) win.applyLiveRecordingButtonState(variantBtn, { state: "recording", totalSegments: 42 }, HLS_URL);
  }),
};
