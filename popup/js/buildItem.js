// popup/js/buildItem.js — MimicVault
// リストアイテム生成 buildItem

"use strict";

// ─── リストアイテム生成 ───────────────────────────────────────────────────────
function buildItem(item) {
  const li = document.createElement("li");
  li.className = "media-item";

  // ── サムネイル ──
  const thumbWrap = document.createElement("div");
  thumbWrap.className = "media-thumb";

  const img = document.createElement("img");
  img.className = "thumb-img";
  img.alt = "";
  img.dataset.url = item.url;
  img.dataset.tabId = item.tabId;

  if (item.thumbnail) {
    // background にキャッシュ済みのサムネイルがあればそのまま表示
    img.src = item.thumbnail;
    img.classList.add("thumb-img--loaded");
  }
  // キャッシュがない場合は後の requestThumbnails() でキューに積む

  thumbWrap.appendChild(img);
  li.appendChild(thumbWrap);

  // ── タグバッジ ──
  const tagBadge = document.createElement("span");
  tagBadge.className = "tag-badge";
  tagBadge.textContent = item.tag ?? "video";

  // ── 情報エリア ──
  const info = document.createElement("div");
  info.className = "media-info";

  // タイトル（検出元タブの動画見出し or タブタイトル。ファイル名と同じ取得元）。
  // ponytail: タイトルはタブ単位で1つなので、同じページの行はすべて同じタイトルになる。
  // 行の区別はドメインとメタチップで行う。
  let titleEl = null;
  if (item.tabTitle) {
    titleEl = document.createElement("div");
    titleEl.className = "media-title";
    titleEl.textContent = item.tabTitle;
    titleEl.title = item.tabTitle;
  }

  // ドメイン（タイトルが無い場合はこれが行の識別子）
  const domain = extractDomain(item.url);
  const domainEl = document.createElement("div");
  domainEl.className = "media-domain";
  domainEl.textContent = domain;

  // メタチップ行: 方式・長さ・サイズ
  const meta = document.createElement("div");
  meta.className = "media-meta";

  const metaInfo = mediaMetaStore.get(item.url);  // 先読み取得済みなら { method, durationSec, sizeBytes }

  // 方式（DASH/mux は先読み後に上書きされる）
  meta.appendChild(makeChip(metaInfo?.method ?? mediaMethodLabel(item)));

  // 収集ストリームは長さ不明なので断片数を出す。それ以外は長さ（未取得なら "…"）。
  const isStream = mediaMethodLabel(item) !== "mp4分割";
  if (item.isSegmentGroup) {
    meta.appendChild(makeChip(`${item.segmentCount ?? 0}断片`));
  } else if (metaInfo?.durationSec) {
    meta.appendChild(makeChip(formatDuration(metaInfo.durationSec)));
  } else if (isStream) {
    meta.appendChild(makeChip("…"));
  }

  // ファイルサイズ（結合後の推定は "~" 付き、無ければ従来の contentLength）
  if (metaInfo?.sizeBytes != null) {
    const sizeChip = makeChip("~" + formatSize(metaInfo.sizeBytes));
    sizeChip.classList.add("meta-chip--size");
    meta.appendChild(sizeChip);
  } else if (item.contentLength != null) {
    const sizeChip = makeChip(formatSize(item.contentLength));
    sizeChip.classList.add("meta-chip--size");
    meta.appendChild(sizeChip);
  }

  if (titleEl) info.appendChild(titleEl);
  info.appendChild(domainEl);
  info.appendChild(meta);

  li.appendChild(tagBadge);
  li.appendChild(info);

  // ── ダウンロードボタン ──
  const dlBtn = buildDownloadButton(item);
  li.appendChild(dlBtn);

  // m3u8 アイテムは画質一覧を常時表示する（折りたたみはしない）
  const isHls = isHlsUrl(item.url) ||
    (item.mimeHint ?? "").includes("mpegurl") ||
    (item.mimeHint ?? "").includes("m3u8");

  if (isHls) {
    renderHlsVariants(li, item, dlBtn);
  }

  // ── DASH アコーディオン（ステップ11） ──────────────────────────────────
  const isDash = isDashUrl(item.url) ||
    (item.mimeHint ?? "").includes("dash+xml") ||
    (item.mimeHint ?? "").includes("mpd");

  if (isDash) {
    li.classList.add("media-item--dash");
    li.title = "クリックしてトラック一覧を表示";
    li.addEventListener("click", (e) => {
      if (e.target.closest(".dl-btn")) return;
      toggleDashAccordion(li, item);
    });
  }

  return li;
}

