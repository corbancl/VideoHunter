/**
 * 视频猎手 - Popup 控制逻辑
 */

// ===== State =====
let currentTabId = null;
let m3u8List = [];
let selectedItem = null;
let activeDownloader = null;

// ===== DOM Refs =====
const $ = (id) => document.getElementById(id);

const tabSniff = $("tabSniff");
const tabSettings = $("tabSettings");
const tabAbout = $("tabAbout");
const sniffBadge = $("sniffBadge");
const emptyState = $("emptyState");
const m3u8ListWrap = $("m3u8ListWrap");
const m3u8ListEl = $("m3u8List");
const listCount = $("listCount");
const downloadPanel = $("downloadPanel");
const progressSection = $("progressSection");
const selectedUrl = $("selectedUrl");
const filenameInput = $("filenameInput");
const concurrencySelect = $("concurrencySelect");
const btnDownload = $("btnDownload");
const btnCancel = $("btnCancel");
const btnClear = $("btnClear");
const btnRefresh = $("btnRefresh");
const progressBar = $("progressBar");
const progressLabel = $("progressLabel");
const progressPercent = $("progressPercent");
const progressDetail = $("progressDetail");
const logList = $("logList");

// ===== Init =====
document.addEventListener("DOMContentLoaded", async () => {
  // 获取当前 tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTabId = tab?.id;

  // 加载设置
  loadSettings();

  // 加载 M3U8 列表
  await refreshList();

  // Tab 切换
  document.querySelectorAll(".tab").forEach((el) => {
    el.addEventListener("click", () => switchTab(el.dataset.tab));
  });

  // 按钮事件
  btnRefresh.addEventListener("click", () => {
    btnRefresh.style.transform = "rotate(360deg)";
    btnRefresh.style.transition = "transform 0.5s";
    setTimeout(() => { btnRefresh.style.transform = ""; btnRefresh.style.transition = ""; }, 500);
    refreshList();
  });

  btnClear.addEventListener("click", clearList);
  btnDownload.addEventListener("click", startDownload);
  btnCancel.addEventListener("click", cancelDownload);

  // 设置项监听
  ["autoSniff", "autoClear", "downloadNotify", "saveMp4"].forEach((id) => {
    $(id)?.addEventListener("change", saveSettings);
  });
});

// ===== Tab Switch =====
function switchTab(name) {
  const tabs = { sniff: tabSniff, settings: tabSettings, about: tabAbout };
  Object.entries(tabs).forEach(([key, el]) => {
    el.classList.toggle("hidden", key !== name);
  });
  document.querySelectorAll(".tab").forEach((el) => {
    el.classList.toggle("active", el.dataset.tab === name);
  });
}

// ===== Load M3U8 List =====
async function refreshList() {
  if (!currentTabId) return;

  try {
    const resp = await chrome.runtime.sendMessage({
      action: "getM3U8List",
      tabId: currentTabId,
    });

    if (resp?.success) {
      m3u8List = resp.list || [];
      renderList();
    }
  } catch (e) {
    console.error("Failed to get M3U8 list:", e);
  }
}

// ===== Render List =====
function renderList() {
  const count = m3u8List.length;

  // Update badge
  if (count > 0) {
    sniffBadge.textContent = count;
    sniffBadge.classList.remove("hidden");
  } else {
    sniffBadge.classList.add("hidden");
  }

  listCount.textContent = count;

  if (count === 0) {
    emptyState.classList.remove("hidden");
    m3u8ListWrap.classList.add("hidden");
    downloadPanel.classList.add("hidden");
    progressSection.classList.add("hidden");
    selectedItem = null;
    return;
  }

  emptyState.classList.add("hidden");
  m3u8ListWrap.classList.remove("hidden");

  // Render items
  m3u8ListEl.innerHTML = "";
  m3u8List.forEach((item, idx) => {
    const el = document.createElement("div");
    el.className = "m3u8-item fade-in";
    if (selectedItem?.url === item.url) el.classList.add("selected");

    const urlShort = truncateUrl(item.url, 48);
    const time = formatTime(item.timestamp);
    
    // 来源图标映射
    const sourceIcon = {
      "a": "🔗",
      "script": "📜",
      "link": "🔗",
      "video": "🎬",
      "source": "📺",
      "xhr": "🌐",
      "fetch": "🌐",
    }[item.source] || "📄";

    el.innerHTML = `
      <div class="item-row1">
        <span class="item-type-badge">M3U8</span>
        <span class="item-url" title="${item.url}">${urlShort}</span>
      </div>
      <div class="item-row2">
        <span class="item-meta" title="${item.initiator}">${sourceIcon} ${item.source || "未知"}</span>
        <span class="item-time">${time}</span>
      </div>
    `;

    el.addEventListener("click", () => selectItem(item, el));
    m3u8ListEl.appendChild(el);
  });
}

// ===== Select Item =====
function selectItem(item, el) {
  document.querySelectorAll(".m3u8-item").forEach((e) => e.classList.remove("selected"));
  el.classList.add("selected");
  selectedItem = item;

  // Show download panel
  downloadPanel.classList.remove("hidden");
  progressSection.classList.add("hidden");

  // Fill in values
  selectedUrl.textContent = truncateUrl(item.url, 55);
  selectedUrl.title = item.url;

  // Generate filename
  const title = item.title || document.title || "";
  filenameInput.value = sanitizeFilename(title || extractFilenameFromUrl(item.url));
}

// ===== Start Download =====
async function startDownload() {
  if (!selectedItem) return;

  const filename = (filenameInput.value.trim() || "video") + ".ts";
  const concurrency = parseInt(concurrencySelect.value) || 5;

  // Switch UI to progress mode
  downloadPanel.classList.add("hidden");
  progressSection.classList.remove("hidden");
  clearLog();

  addLog("info", `🚀 开始嗅探并下载：${truncateUrl(selectedItem.url, 40)}`);
  addLog("info", `📦 并发线程：${concurrency}，文件名：${filename}`);

  setProgress(0, "解析 M3U8 索引...", "");
  btnDownload.disabled = true;

  try {
    const downloader = new M3U8Downloader(selectedItem.url, {
      concurrency,
      filename,
      retries: 3,
    });
    activeDownloader = downloader;

    // 监听事件
    downloader.addEventListener("info", (e) => {
      addLog("info", e.detail.message);
    });

    downloader.addEventListener("progress", (e) => {
      const d = e.detail;
      if (d.phase === "parse") {
        setProgress(5, "解析中...", d.message);
      } else if (d.phase === "download") {
        const pct = Math.round((d.current / d.total) * 90) + 5;
        setProgress(pct, `下载分片 ${d.current}/${d.total}`, `已完成 ${d.percent}%`);
      } else if (d.phase === "merge") {
        setProgress(97, "合并分片...", "正在合并所有 TS 分片");
        addLog("info", "🔧 正在合并视频分片...");
      }
    });

    downloader.addEventListener("error", (e) => {
      addLog("error", `❌ 错误：${e.detail.message}`);
    });

    downloader.addEventListener("cancelled", () => {
      addLog("warn", "⏹ 下载已取消");
      resetDownloadUI();
    });

    // 开始下载
    const buffer = await downloader.download();
    if (!buffer) return;

    addLog("success", `✅ 下载完成！大小：${formatSize(buffer.byteLength)}`);
    setProgress(100, "下载完成！", `文件大小：${formatSize(buffer.byteLength)}`);

    // 触发保存 - 使用 a 标签直接下载
    const blob = new Blob([buffer], { type: "video/mp2t" });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    
    // 延迟清理
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 1000);

    // 通知
    const notifyEnabled = $("downloadNotify")?.checked ?? true;
    if (notifyEnabled) {
      chrome.runtime.sendMessage({
        action: "showNotification",
        text: `"${filename}" 下载完成！大小 ${formatSize(buffer.byteLength)}`,
      });
    }

    setTimeout(() => {
      resetDownloadUI();
    }, 3000);
  } catch (err) {
    if (!activeDownloader?.cancelled) {
      addLog("error", `❌ 下载失败：${err.message}`);
      setProgress(0, "下载失败", err.message);
    }
    resetDownloadUI();
  }

  activeDownloader = null;
}

// ===== Cancel Download =====
function cancelDownload() {
  if (activeDownloader) {
    activeDownloader.cancel();
    activeDownloader = null;
  }
  resetDownloadUI();
}

function resetDownloadUI() {
  btnDownload.disabled = false;
  if (selectedItem) {
    downloadPanel.classList.remove("hidden");
  }
  progressSection.classList.add("hidden");
}

// ===== Clear List =====
async function clearList() {
  if (!currentTabId) return;
  await chrome.runtime.sendMessage({ action: "clearM3U8List", tabId: currentTabId });
  m3u8List = [];
  selectedItem = null;
  downloadPanel.classList.add("hidden");
  progressSection.classList.add("hidden");
  renderList();
}

// ===== Progress Helpers =====
function setProgress(pct, label, detail) {
  progressBar.style.width = pct + "%";
  progressLabel.textContent = label;
  progressPercent.textContent = pct + "%";
  progressDetail.textContent = detail;
}

function addLog(type, text) {
  const el = document.createElement("div");
  el.className = `log-item ${type}`;
  el.textContent = text;
  logList.appendChild(el);
  logList.scrollTop = logList.scrollHeight;
}

function clearLog() {
  logList.innerHTML = "";
}

// ===== Settings =====
function loadSettings() {
  chrome.storage.sync.get(["autoSniff", "autoClear", "downloadNotify", "saveMp4"], (data) => {
    if ($("autoSniff")) $("autoSniff").checked = data.autoSniff !== false;
    if ($("autoClear")) $("autoClear").checked = data.autoClear !== false;
    if ($("downloadNotify")) $("downloadNotify").checked = data.downloadNotify !== false;
    if ($("saveMp4")) $("saveMp4").checked = data.saveMp4 !== false;
  });
}

function saveSettings() {
  chrome.storage.sync.set({
    autoSniff: $("autoSniff")?.checked ?? true,
    autoClear: $("autoClear")?.checked ?? true,
    downloadNotify: $("downloadNotify")?.checked ?? true,
    saveMp4: $("saveMp4")?.checked ?? true,
  });
}

// ===== Utility =====
function truncateUrl(url, maxLen) {
  if (!url) return "";
  if (url.length <= maxLen) return url;
  return url.substring(0, maxLen - 3) + "...";
}

function extractFilenameFromUrl(url) {
  try {
    const urlObj = new URL(url);
    const name = urlObj.pathname.split("/").pop().replace(/\.m3u8.*/i, "");
    return name || "video";
  } catch {
    return "video";
  }
}

function sanitizeFilename(name) {
  return name.replace(/[\\/:*?"<>|]/g, "_").substring(0, 60).trim() || "video";
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

function formatTime(ts) {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}:${d.getSeconds().toString().padStart(2, "0")}`;
}
