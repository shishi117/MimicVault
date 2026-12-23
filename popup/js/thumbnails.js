// popup/js/thumbnails.js — MimicVault
// サムネイル取得キュー requestThumbnails/enqueueThumb/fetchThumb

"use strict";

// ─── サムネイルリクエスト ─────────────────────────────────────────────────────

/**
 * リスト内の未取得アイテムを順番にキューへ積む。
 * background キャッシュ済み（img--loaded クラス付き）はスキップ。
 */
function requestThumbnails() {
  const imgs = elList.querySelectorAll(".thumb-img:not(.thumb-img--loaded):not(.thumb-img--failed)");
  for (const img of imgs) {
    enqueueThumb(img.dataset.url, Number(img.dataset.tabId), img);
  }
}

// ─── サムネイルキュー ─────────────────────────────────────────────────────────
/**
 * サムネイル取得は content.js の隠れ <video> を使うため、同時に複数走ると
 * ページの帯域・CPU を圧迫する。ここでは最大 2 並列に制限するキューを使う。
 */
const THUMB_CONCURRENCY = 2;
let thumbRunning = 0;
const thumbQueue = []; // { url, tabId, imgEl } の配列

function enqueueThumb(url, tabId, imgEl) {
  thumbQueue.push({ url, tabId, imgEl });
  drainThumbQueue();
}

function drainThumbQueue() {
  while (thumbRunning < THUMB_CONCURRENCY && thumbQueue.length > 0) {
    const task = thumbQueue.shift();
    thumbRunning++;
    fetchThumb(task).finally(() => {
      thumbRunning--;
      drainThumbQueue();
    });
  }
}

/**
 * background に CAPTURE_THUMBNAIL を送り、返ってきた dataURL を img 要素に反映する。
 * 生成（動画の一部を取得して1コマ切り出す等）とキャッシュは background/thumbnail.js が行う。
 * このパネル（ページに埋め込まれた iframe）からは browser.tabs を使えないことがあるため、
 * 他の処理と同じく background 経由にしている。
 */
async function fetchThumb({ url, tabId, imgEl }) {
  try {
    const res = await browser.runtime.sendMessage({
      type: "CAPTURE_THUMBNAIL",
      tabId,
      url,
    });
    if (res?.ok && res.dataURL) {
      imgEl.src = res.dataURL;
      imgEl.classList.add("thumb-img--loaded");
      // allItems 内の該当アイテムにも反映する。ここで更新しておかないと、
      // loadMediaMeta() 完了後の renderList() 再描画（buildItem() が allItems
      // から作り直す）でサムネイルが消えてしまう。
      const item = allItems.find(it => it.url === url);
      if (item) item.thumbnail = res.dataURL;
    } else {
      // 動画・ページ画像のどちらからも作れなかった → プレースホルダーのまま
      imgEl.classList.add("thumb-img--failed");
    }
  } catch (_) {
    imgEl.classList.add("thumb-img--failed");
  }
}



