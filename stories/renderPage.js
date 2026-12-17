// stories/renderPage.js — 拡張機能の実 HTML を、偽 browser API 付きの iframe で表示する。
// iframe にするのは、各ページのスクリプトがトップレベル const を持つ通常スクリプトで、
// ストーリー切替のたびに独立したグローバル環境が必要なため。

import mockSrc from "./browserMock.js?raw";

/**
 * @param {string} html     - popup.html / options.html の中身
 * @param {string} dir      - "popup" | "options"。/ext/<dir>/ を相対パスの基準にする
 * @param {object} scenario - browserMock.js に渡す応答データ（ストーリーの args）
 */
export function renderPage(html, dir, scenario, { width = "100%", height = "600px" } = {}) {
  // "<" をエスケープし、データ内の "</script>" でスクリプトが途切れないようにする
  const json = JSON.stringify(scenario).replace(/</g, "\\u003c");
  const head = `<base href="${new URL(`ext/${dir}/`, location.href)}">`
    + `<script>window.__MV_SCENARIO__ = ${json};\n${mockSrc}</script>`;

  const iframe = document.createElement("iframe");
  iframe.title = dir;
  iframe.style.cssText = `width:${width};height:${height};border:1px solid #ccc;display:block;`;
  iframe.srcdoc = html.replace("<head>", "<head>" + head);
  return iframe;
}

/**
 * play 関数用: 偽 background の応答がすべて返り（＝再描画が済み）、要素が現れたらクリックする。
 * 読み込み途中でクリックすると、後続の再描画（loadMediaMeta → renderList）で操作結果が消えるため。
 * ponytail: 100ms 間隔ポーリング・最大5秒。応答遅延を大きくしたストーリーでは間に合わない。
 */
export const clickInFrame = (selector) => async ({ canvasElement }) => {
  const iframe = canvasElement.querySelector("iframe");
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 100));
    const win = iframe.contentWindow;
    const el = win?.document.querySelector(selector);
    if (el && win.__MV_PENDING__ === 0) return el.click();
  }
};
