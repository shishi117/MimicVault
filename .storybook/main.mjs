// Storybook 設定 — MimicVault
// popup/・options/ の実ファイル（HTML/CSS/JS）を /ext/ 以下にそのまま静的配信し、
// （/popup/ に置くと stories の "?raw" import と URL が衝突するため /ext/ に分ける）
// ストーリー側で iframe に読み込んで表示する（stories/renderPage.js 参照）。

/** @type {import('@storybook/html-vite').StorybookConfig} */
export default {
  framework: "@storybook/html-vite",
  stories: ["../stories/*.stories.js"],
  staticDirs: [
    { from: "../popup", to: "/ext/popup" },
    { from: "../options", to: "/ext/options" },
  ],
  viteFinal(config) {
    // popup/・options/ の CSS/JS はモジュールグラフ外なので HMR されない。
    // 変更時はプレビューを丸ごと再読み込みしてデザイン調整を即反映する。
    config.plugins.push({
      name: "mimicvault-reload-extension-ui",
      handleHotUpdate({ file, server }) {
        if (/[\\/](popup|options)[\\/]/.test(file)) server.ws.send({ type: "full-reload" });
      },
    });
    return config;
  },
};
