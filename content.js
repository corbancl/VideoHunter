/**
 * 视频猎手 - Content Script
 * 扫描页面中的 M3U8 链接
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

  function reportM3U8(url, source) {
    if (!isM3U8Url(url)) return;
    chrome.runtime.sendMessage({
      action: "m3u8FromContent",
      url: new URL(url, location.href).href,
      initiator: location.href,
      title: document.title,
      source: source, // 链接来源：a/link/script/video/source
    }).catch(() => {});
  }

  // ============ 扫描页面中的 M3U8 链接 ============
  function scanPageLinks() {
    const links = [];

    // 扫描 <a> 标签的 href 属性
    document.querySelectorAll("a[href]").forEach((el) => {
      if (isM3U8Url(el.href)) {
        links.push({ url: el.href, source: "a", text: el.textContent?.trim() || "" });
      }
    });

    // 扫描 <script> 标签的 src 属性
    document.querySelectorAll("script[src]").forEach((el) => {
      if (isM3U8Url(el.src)) {
        links.push({ url: el.src, source: "script", text: "" });
      }
    });

    // 扫描 <link> 标签的 href 属性
    document.querySelectorAll("link[href]").forEach((el) => {
      if (isM3U8Url(el.href)) {
        links.push({ url: el.href, source: "link", text: "" });
      }
    });

    // 扫描 <video> 标签的 src 属性
    document.querySelectorAll("video[src]").forEach((el) => {
      if (isM3U8Url(el.src)) {
        links.push({ url: el.src, source: "video", text: "" });
      }
    });

    // 扫描 <source> 标签的 src 属性
    document.querySelectorAll("source[src]").forEach((el) => {
      if (isM3U8Url(el.src)) {
        links.push({ url: el.src, source: "source", text: "" });
      }
    });

    // 去重
    const seen = new Set();
    const uniqueLinks = links.filter((link) => {
      const key = link.url;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // 报告所有找到的链接
    uniqueLinks.forEach((link) => {
      reportM3U8(link.url, link.source);
    });

    console.log(`[VideoHunter] 扫描到 ${uniqueLinks.length} 个 M3U8 链接`);
    return uniqueLinks;
  }

  // 立即扫描页面
  scanPageLinks();

  // 使用 MutationObserver 监听动态添加的元素
  const observer = new MutationObserver((mutations) => {
    let shouldScan = false;
    for (const mut of mutations) {
      for (const node of mut.addedNodes) {
        if (node.nodeType !== 1) continue;
        // 检查新增元素是否可能是链接容器
        if (node.tagName === "A" || node.tagName === "SCRIPT" || 
            node.tagName === "LINK" || node.tagName === "VIDEO" ||
            node.tagName === "SOURCE" || node.querySelector) {
          shouldScan = true;
          break;
        }
      }
      if (shouldScan) break;
    }
    if (shouldScan) {
      scanPageLinks();
    }
  });

  observer.observe(document, { childList: true, subtree: true });

})();
