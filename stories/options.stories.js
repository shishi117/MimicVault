// stories/options.stories.js — 設定ページ（options/options.html）の表示パターン
// args.settings が storage.local の ms_settings として読み込まれる。

import html from "../options/options.html?raw";
import { renderPage } from "./renderPage.js";

export default {
  title: "Options（設定ページ）",
  render: (args, { globals }) => renderPage(html, "options", args, { height: "900px", theme: globals.theme }),
  args: { settings: {} },
};

export const 初期設定 = {};

export const カスタム設定 = {
  args: {
    settings: {
      minSizeKB: 512,
      blacklist: ["ads.example.com", "*.tracker.example"],
      whitelist: [],
      hlsPreferred: "720p",
      filenameTemplate: "dl_%title",
      companionEnabled: false,
      popupMinDurationSec: 30,
      popupMinSizeKB: 200,
    },
  },
};
