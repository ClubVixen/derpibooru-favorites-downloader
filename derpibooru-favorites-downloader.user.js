// ==UserScript==
// @name         Derpibooru Favorite Auto-Download + Thumbnail Download
// @namespace    local.derpibooru.fave-download
// @version      1.2.1
// @description  Direct full-resolution image/video downloads on favorite or thumbnail click; single-transfer mode with progress diagnostics.
// @match        https://derpibooru.org/*
// @match        https://trixiebooru.org/*
// @match        https://tantabus.ai/*
// @match        https://www.tantabus.ai/*
// @match        https://www.tantabuscdn.net/*
// @run-at       document-idle
// @grant        GM_download
// @connect      derpicdn.net
// @connect      *.derpicdn.net
// @connect      derpibooru.org
// @connect      *.derpibooru.org
// @connect      trixiebooru.org
// @connect      *.trixiebooru.org
// @connect      tantabus.ai
// @connect      *.tantabus.ai
// @connect      tantabuscdn.net
// @connect      *.tantabuscdn.net
// ==/UserScript==

(() => {
  'use strict';

  const AUTO_DOWNLOAD_ON_FAVE = true;
  const DOWNLOAD_FOLDER = 'Derpibooru'; // '' = Downloads root
  // A single GM_download call is made for each image. No automatic re-fetch.
  const activeDownloads = new Set();
  const metadataCache = new Map();
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  const css = document.createElement('style');
  css.textContent = `
    .derpi-full-download {
      z-index: 2147483647 !important;
      background: rgba(18, 24, 32, .94) !important;
      color: white !important;
      border: 1px solid rgba(255,255,255,.7) !important;
      border-radius: 5px !important;
      padding: 5px 8px !important;
      font: bold 12px/1.3 sans-serif !important;
      cursor: pointer !important;
      text-decoration: none !important;
      white-space: nowrap !important;
      pointer-events: auto !important;
      touch-action: manipulation !important;
    }
    .derpi-full-download:hover { background: #226e51 !important; }
    .derpi-full-download:disabled { opacity: .7; cursor: wait !important; }
    .derpi-full-download--overlay { position: absolute !important; }
    .derpi-full-download--header { display: inline-block !important; margin-left: 8px; }
  `;
  (document.head || document.documentElement).appendChild(css);

  function imageIdFrom(node) {
    if (!node) return null;
    const direct = node.getAttribute?.('data-image-id') ||
      node.closest?.('[data-image-id]')?.getAttribute('data-image-id');
    if (direct && /^\d+$/.test(direct)) return direct;

    const box = node.closest?.('.media-box');
    const link = box?.querySelector('a[href*="/images/"], a[href^="/"]');
    if (link) {
      const match = new URL(link.href, location.origin).pathname.match(/^\/(?:images\/)?(\d+)(?:\/|$)/);
      if (match) return match[1];
    }
    return location.pathname.match(/^\/(?:images\/)?(\d+)(?:\/|$)/)?.[1] || null;
  }

  async function getOriginal(id) {
    if (!metadataCache.has(id)) {
      const promise = (async () => {
        const response = await fetch(`${location.origin}/api/v1/json/images/${id}`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' }
        });
        if (!response.ok) throw new Error(`Image API returned HTTP ${response.status}`);

        const image = (await response.json()).image;
        if (!image) throw new Error('Image not found in API response');
        let url = image.representations?.full || image.view_url;
        if (!url) throw new Error('Image API returned no original file URL');

        // SVG uploads can sometimes have a PNG view representation.
        if (String(image.format).toLowerCase() === 'svg') {
          url = url.replace(/\.(?:png|jpe?g)(?=\?|$)/i, '.svg');
        }

        const parsed = new URL(url, location.origin);
        const allowed = ['derpicdn.net', 'derpibooru.org', 'trixiebooru.org', 'tantabus.ai', 'tantabuscdn.net'];
        if (parsed.protocol !== 'https:' || !allowed.some(host =>
          parsed.hostname === host || parsed.hostname.endsWith('.' + host))) {
          throw new Error(`Unexpected media host: ${parsed.hostname}`);
        }

        // Match the actual file extension, particularly important for GIF/WebM/MP4.
        const urlExt = parsed.pathname.match(/\.([a-z0-9]{2,6})$/i)?.[1]?.toLowerCase();
        const format = String(image.format || '').toLowerCase();
        const extension = urlExt || format;
        if (!/^[a-z0-9]{2,6}$/.test(extension)) throw new Error('Unrecognized file format');
        return { url: parsed.href, name: `${id}.${extension}` };
      })();
      metadataCache.set(id, promise);
      promise.catch(() => metadataCache.delete(id));
    }
    return metadataCache.get(id);
  }

  function downloadUsingGM(url, name, button) {
    return new Promise((resolve, reject) => {
      const start = performance.now();
      let lastProgressLog = 0;
      let finishingReported = false;
      try {
        GM_download({
          url,
          name,
          saveAs: false,
          conflictAction: 'uniquify',
          // Deliberately no 120-second timeout. The older script could timeout
          // and re-download the entire file via GM_xmlhttpRequest/Blob.
          onprogress: event => {
            const loaded = Number(event?.loaded || 0);
            const total = Number(event?.total || 0);
            const percent = total > 0 ? Math.min(100, Math.round(100 * loaded / total)) : null;
            if (button && percent !== null) {
              button.textContent = percent === 100 ? '⬇ Finishing…' : `⬇ ${percent}%`;
            }
            const now = performance.now();
            if (now - lastProgressLog >= 5000 || (percent === 100 && !finishingReported)) {
              console.info(`[Derpi Downloader] ${name}: ${percent === null ? `${loaded} bytes` : `${percent}%`} transferred after ${((now-start)/1000).toFixed(1)}s`);
              lastProgressLog = now;
            }
            if (percent === 100) finishingReported = true;
          },
          onload: () => {
            console.info(`[Derpi Downloader] Completed ${name} in ${((performance.now()-start)/1000).toFixed(1)}s`);
            resolve();
          },
          onerror: event => reject(new Error(event?.error || event?.details || 'GM_download failed')),
          ontimeout: () => reject(new Error('GM_download timed out'))
        });
      } catch (error) { reject(error); }
    });
  }

  async function downloadFull(id, button = null) {
    if (!id || activeDownloads.has(id)) return;
    activeDownloads.add(id);
    const defaultText = button?.textContent;
    if (button) { button.disabled = true; button.textContent = '⬇ Starting…'; }
    try {
      const { url, name } = await getOriginal(id);
      const filename = DOWNLOAD_FOLDER ? `${DOWNLOAD_FOLDER}/${name}` : name;
      await downloadUsingGM(url, filename, button);
      if (button) button.textContent = '✓ Saved';
    } catch (error) {
      if (button) { button.textContent = '⚠ Failed'; button.title = String(error.message || error); }
      console.error(`[Derpi Downloader] Download failed for image #${id} (no automatic retry):`, error);
    } finally {
      activeDownloads.delete(id);
      if (button) setTimeout(() => {
        button.disabled = false;
        button.textContent = defaultText;
      }, 2000);
    }
  }

  function createButton(id, isOverlay) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'derpi-full-download derpi-full-download--' + (isOverlay ? 'overlay' : 'header');
    button.textContent = '⬇ Full';
    button.title = `Download original image/video #${id} (without opening it)`;

    // Block thumbnail link handlers before they get this event in bubbling.
    // The button is also deliberately NOT a descendant of any thumbnail <a>.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'dblclick', 'auxclick']) {
      button.addEventListener(type, event => event.stopPropagation());
    }
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      downloadFull(id, button);
    }, true);
    button.addEventListener('keydown', event => event.stopPropagation());
    return button;
  }

  // Position the sibling button over the actual thumbnail rectangle.
  function positionButton(box, button) {
    if (!box.isConnected || !button.isConnected) return;
    const thumb = box.querySelector('.thumb') || box.querySelector('.media-box__content');
    if (!thumb) return;
    const rect = thumb.getBoundingClientRect();
    const parent = box.getBoundingClientRect();
    if (rect.width < 5 || rect.height < 5) return;
    button.style.left = Math.max(0, rect.right - parent.left - button.offsetWidth - 6) + 'px';
    button.style.top = Math.max(0, rect.bottom - parent.top - button.offsetHeight - 6) + 'px';
  }

  let layoutScheduled = false;
  function positionAll() {
    if (layoutScheduled) return;
    layoutScheduled = true;
    requestAnimationFrame(() => {
      layoutScheduled = false;
      document.querySelectorAll('.media-box').forEach(box => {
        const button = [...box.children].find(el => el.classList?.contains('derpi-full-download--overlay'));
        if (button) positionButton(box, button);
      });
    });
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(positionAll) : null;

  function addButtons() {
    document.querySelectorAll('.media-box').forEach(box => {
      if (box.querySelector('.derpi-full-download--overlay')) return;
      const id = imageIdFrom(box);
      const thumb = box.querySelector('.thumb') || box.querySelector('.media-box__content');
      if (!id || !thumb) return;

      // The key fix: add the button to the card as a SIBLING of the link,
      // not inside the anchor that opens an image or fullscreen preview.
      if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
      const button = createButton(id, true);
      box.appendChild(button);
      resizeObserver?.observe(thumb);
      resizeObserver?.observe(box);
      positionButton(box, button);
    });

    const pageId = location.pathname.match(/^\/(?:images\/)?(\d+)(?:\/|$)/)?.[1];
    const fave = document.querySelector('.block__header a.interaction--fave');
    const header = fave?.closest('.block__header');
    if (pageId && header && !header.querySelector('.derpi-full-download--header')) {
      header.appendChild(createButton(pageId, false));
    }
    positionAll();
  }

  document.addEventListener('click', async event => {
    if (!AUTO_DOWNLOAD_ON_FAVE || !(event.target instanceof Element)) return;
    if (event.target.closest('.derpi-full-download')) return;
    const fave = event.target.closest('a.interaction--fave');
    if (!fave || fave.classList.contains('active')) return;
    const id = imageIdFrom(fave);
    if (!id) return;

    for (const delayMs of [200, 350, 500, 800, 1300, 2000]) {
      await sleep(delayMs);
      const current = fave.isConnected ? fave :
        document.querySelector(`.media-box[data-image-id="${id}"] a.interaction--fave`) ||
        document.querySelector(`a.interaction--fave[data-image-id="${id}"]`);
      if (current?.classList.contains('active')) {
        downloadFull(id);
        return;
      }
    }
    console.debug(`[Derpi Downloader] Favorite did not activate for image #${id}; skipped.`);
  }, true);

  let addScheduled = false;
  const observer = new MutationObserver(() => {
    if (addScheduled) return;
    addScheduled = true;
    setTimeout(() => { addScheduled = false; addButtons(); }, 150);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', positionAll);
  addButtons();
})();
