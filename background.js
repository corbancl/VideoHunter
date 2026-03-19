/**
 * 视频猎手 - Background Service Worker
 * 负责嗅探并记录所有 M3U8 资源请求
 */

// 存储每个 tab 捕获到的 M3U8 URL
const capturedM3U8 = {};

// 监听所有网络请求，嗅探 M3U8
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    const url = details.url;
    // 匹配 M3U8 URL 模式
    if (isM3U8Url(url)) {
      const tabId = details.tabId;
      if (tabId < 0) return;

      if (!capturedM3U8[tabId]) {
        capturedM3U8[tabId] = [];
      }

      // 去重检测
      const exists = capturedM3U8[tabId].some((item) => item.url === url);
      if (!exists) {
        const entry = {
          url: url,
          timestamp: Date.now(),
          initiator: details.initiator || "",
          type: details.type,
          title: "",
        };
        capturedM3U8[tabId].push(entry);

        // 通知 popup 更新（如果已打开）
        notifyPopup(tabId, capturedM3U8[tabId].length);

        // 更新 badge
        updateBadge(tabId, capturedM3U8[tabId].length);
      }
    }
  },
  { urls: ["<all_urls>"] },
  ["requestBody"]
);

// 监听请求头，获取更多信息
chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    const url = details.url;
    if (isM3U8Url(url) && details.tabId >= 0) {
      // 可在此处理请求头信息
    }
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders"]
);

// 当 tab 关闭时清理数据
chrome.tabs.onRemoved.addListener((tabId) => {
  delete capturedM3U8[tabId];
});

// 当 tab 导航到新页面时清理旧数据
chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId === 0) {
    // 主框架导航，清空该 tab 的记录
    delete capturedM3U8[details.tabId];
    updateBadge(details.tabId, 0);
  }
});

// 处理来自 popup/content 的消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case "getM3U8List": {
      const tabId = message.tabId;
      const list = capturedM3U8[tabId] || [];
      sendResponse({ success: true, list });
      break;
    }

    case "clearM3U8List": {
      const tabId = message.tabId;
      delete capturedM3U8[tabId];
      updateBadge(tabId, 0);
      sendResponse({ success: true });
      break;
    }

    case "m3u8FromContent": {
      // 来自 content script 注入检测到的 M3U8
      const tabId = sender.tab?.id;
      if (tabId === undefined || tabId < 0) break;

      if (!capturedM3U8[tabId]) {
        capturedM3U8[tabId] = [];
      }
      const url = message.url;
      const exists = capturedM3U8[tabId].some((item) => item.url === url);
      if (!exists) {
        capturedM3U8[tabId].push({
          url,
          timestamp: Date.now(),
          initiator: message.initiator || "",
          type: "xmlhttprequest",
          title: message.title || "",
          source: message.source || "", // 链接来源：a/link/script/video/source
        });
        updateBadge(tabId, capturedM3U8[tabId].length);
        notifyPopup(tabId, capturedM3U8[tabId].length);
      }
      sendResponse({ success: true });
      break;
    }

    case "downloadM3U8": {
      // 直接使用传递过来的 data URL 进行下载
      const { dataUrl, filename } = message;
      
      chrome.downloads.download(
        {
          url: dataUrl,
          filename: filename,
          saveAs: true,
        },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            console.error("Download error:", chrome.runtime.lastError.message);
          } else {
            console.log("Download started, id:", downloadId);
          }
        }
      );
      sendResponse({ success: true });
      break;
    }

    case "showNotification": {
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon48.png",
        title: "视频猎手",
        message: message.text,
      });
      sendResponse({ success: true });
      break;
    }
  }
  return true;
});

/**
 * 判断 URL 是否为 M3U8 格式
 */
function isM3U8Url(url) {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname.toLowerCase();
    const search = urlObj.search.toLowerCase();

    // 直接路径包含 .m3u8
    if (pathname.endsWith(".m3u8")) return true;
    // 路径包含 m3u8 关键词
    if (pathname.includes(".m3u8") || pathname.includes("/m3u8")) return true;
    // 查询参数包含 m3u8
    if (search.includes("m3u8") || search.includes("hls")) return true;
    // 常见的 HLS 路径特征
    if (pathname.includes("/hls/") && pathname.endsWith(".m3u8")) return true;
    if (pathname.includes("/playlist") && (search.includes("type=m3u8") || search.includes("format=m3u8"))) return true;

    return false;
  } catch {
    return false;
  }
}

/**
 * 更新 tab badge 显示数量
 */
function updateBadge(tabId, count) {
  try {
    if (count > 0) {
      chrome.action.setBadgeText({ text: String(count), tabId });
      chrome.action.setBadgeBackgroundColor({ color: "#FF4444", tabId });
      chrome.action.setBadgeTextColor({ color: "#FFFFFF", tabId });
    } else {
      chrome.action.setBadgeText({ text: "", tabId });
    }
  } catch (e) {
    // 忽略错误（tab 可能已关闭）
  }
}

/**
 * 通知 popup 更新（通过 storage 共享状态）
 */
function notifyPopup(tabId, count) {
  chrome.storage.session
    .set({ [`m3u8_count_${tabId}`]: count })
    .catch(() => {});
}
