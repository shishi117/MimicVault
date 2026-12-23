// stories/renderPage.js — 拡張機能の実 HTML を、偽 browser API 付きの iframe で表示する。
// iframe にするのは、各ページのスクリプトがトップレベル const を持つ通常スクリプトで、
// ストーリー切替のたびに独立したグローバル環境が必要なため。

import mockSrc from "./browserMock.js?raw";

/**
 * @param {string} html     - popup.html / options.html の中身
 * @param {string} dir      - "popup" | "options"。/ext/<dir>/ を相対パスの基準にする
 * @param {object} scenario - browserMock.js に渡す応答データ（ストーリーの args）
 * theme: "os" | "light" | "dark"。ダーク配色の <link media="(prefers-color-scheme: dark)">
 *        の media を "all"（常に適用）/ "not all"（適用しない）に書き換えて強制する。
 */
export function renderPage(html, dir, scenario, { width = "100%", height = "600px", theme = "os" } = {}) {
  // "<" をエスケープし、データ内の "</script>" でスクリプトが途切れないようにする
  const json = JSON.stringify(scenario).replace(/</g, "\\u003c");
  const head = `<base href="${new URL(`ext/${dir}/`, location.href)}">`
    + `<script>window.__MV_SCENARIO__ = ${json};\n${mockSrc}</script>`;

  const iframe = document.createElement("iframe");
  iframe.title = dir;
  iframe.style.cssText = `width:${width};height:${height};border:1px solid #ccc;display:block;`;
  const media = { light: "not all", dark: "all" }[theme];
  if (media) html = html.replaceAll('media="(prefers-color-scheme: dark)"', `media="${media}"`);
  iframe.srcdoc = html.replace("<head>", "<head>" + head);
  return iframe;
}

/**
 * play 関数用: selector の要素が現れたら fn(iframe の window) を呼ぶ。
 * idle=true（既定）なら偽 background の応答がすべて返る（＝再描画が済む）まで待つ。
 * 読み込み途中で操作すると、後続の再描画（loadMediaMeta → renderList）で操作結果が消えるため。
 * 5秒以内に条件を満たさなければ例外にする（play の失敗として Storybook に表示される）。
 * ponytail: 100ms 間隔ポーリング。応答遅延を大きくしたストーリーでは間に合わない。
 */
export const whenReady = (selector, fn, idle = true) => async ({ canvasElement }) => {
  const iframe = canvasElement.querySelector("iframe");
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 100));
    const win = iframe.contentWindow;
    if (win?.document.querySelector(selector) && (!idle || win.__MV_PENDING__ === 0)) return fn(win);
  }
  throw new Error(`タイムアウト: ${selector}`);
};

/** play 関数用: 読み込み完了後に selector の要素をクリックする。 */
export const clickInFrame = (selector) => whenReady(selector, (win) => win.document.querySelector(selector).click());
