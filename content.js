/**
 * 视频猎手 - Content Script
 * 注入到页面，通过 Hook XHR/Fetch 进一步捕获 M3U8 请求
 */

(function () {
  "use strict";

  // 防止重复注入
  if (window.__videoHunterInjected) return;
  window.__videoHunterInjected = true;

  const M3U8_PATTERNS = [
    /\.m3u8(\?.*)?$/i,
    /\/hls\/.*\.m3u8/i,
    /[?&].*m3u8/i,
    /playlist\.m3u8/i,
    /index\.m3u8/i,
    /stream\.m3u8/i,
  ];

  function isM3U8Url(url) {
    if (!url || typeof url !== "string") return false;
    try {
      const urlObj = new URL(url, location.href);
      const full = urlObj.href;
      return M3U8_PATTERNS.some((p) => p.test(full));
    } catch {
      return false;
    }
  }

  function reportM3U8(url) {
    if (!isM3U8Url(url)) return;
    chrome.runtime.sendMessage({
      action: "m3u8FromContent",
      url: new URL(url, location.href).href,
      initiator: location.href,
      title: document.title,
    }).catch(() => {});
  }

  // ============ Hook XMLHttpRequest ============
  const OrigXHR = window.XMLHttpRequest;
  function HookedXHR() {
    const xhr = new OrigXHR();
    const origOpen = xhr.open.bind(xhr);

    xhr.open = function (method, url, ...args) {
      try {
        reportM3U8(url);
      } catch (e) {}
      return origOpen(method, url, ...args);
    };

    return xhr;
  }
  HookedXHR.prototype = OrigXHR.prototype;
  Object.defineProperty(window, "XMLHttpRequest", {
    value: HookedXHR,
    writable: true,
    configurable: true,
  });

  // ============ Hook Fetch ============
  const origFetch = window.fetch;
  window.fetch = function (input, ...args) {
    try {
      const url = input instanceof Request ? input.url : String(input);
      reportM3U8(url);
    } catch (e) {}
    return origFetch.call(this, input, ...args);
  };

  // ============ 监听 Video 元素 ============
  function checkVideoSrc(el) {
    if (!el) return;
    const src = el.src || el.currentSrc;
    if (src) reportM3U8(src);

    // 检查 source 子元素
    el.querySelectorAll("source").forEach((s) => {
      if (s.src) reportM3U8(s.src);
    });
  }

  // MutationObserver 监听动态添加的 video 标签
  const observer = new MutationObserver((mutations) => {
    for (const mut of mutations) {
      for (const node of mut.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === "VIDEO") {
          checkVideoSrc(node);
          // 监听 src 变化
          node.addEventListener("loadstart", () => checkVideoSrc(node));
        }
        node.querySelectorAll?.("video").forEach((v) => {
          checkVideoSrc(v);
          v.addEventListener("loadstart", () => checkVideoSrc(v));
        });
      }
    }
  });

  observer.observe(document, { childList: true, subtree: true });

  // 检查已存在的 video 元素
  document.querySelectorAll("video").forEach((v) => {
    checkVideoSrc(v);
    v.addEventListener("loadstart", () => checkVideoSrc(v));
  });

  // ============ 监听 MediaSource ============
  if (window.MediaSource) {
    const origAddSourceBuffer = MediaSource.prototype.addSourceBuffer;
    MediaSource.prototype.addSourceBuffer = function (mimeType) {
      // HLS over MSE 通常通过 TS 分片传输，无直接 M3U8 URL
      return origAddSourceBuffer.call(this, mimeType);
    };
  }

  // ============ postMessage 通信（用于页面内脚本传递 URL）============
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.type === "VIDEOHUNTER_M3U8" && event.data.url) {
      reportM3U8(event.data.url);
    }
  });
})();
