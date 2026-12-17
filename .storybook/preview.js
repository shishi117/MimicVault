// Storybook プレビュー設定 — ツールバーに配色（OS / ライト / ダーク）切替を追加する。
// 実際の切替は stories/renderPage.js が theme-dark.css の media 属性を書き換えて行う。

export default {
  globalTypes: {
    theme: {
      description: "配色",
      toolbar: {
        title: "配色",
        items: [
          { value: "os", title: "OS の設定に従う" },
          { value: "light", title: "ライト" },
          { value: "dark", title: "ダーク" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "os" },
};
