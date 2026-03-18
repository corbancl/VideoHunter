/**
 * 视频猎手 - M3U8 下载引擎
 * 负责解析 M3U8 索引、下载 TS 分片、合并为 MP4
 */

class M3U8Downloader extends EventTarget {
  constructor(url, options = {}) {
    super();
    this.url = url;
    this.options = {
      concurrency: options.concurrency || 5, // 并发下载数
      retries: options.retries || 3,         // 失败重试次数
      timeout: options.timeout || 30000,     // 单片超时（ms）
      filename: options.filename || "video.ts",
    };

    this.segments = [];
    this.totalSegments = 0;
    this.downloadedSegments = 0;
    this.cancelled = false;
    this.baseUrl = "";
  }

  // 发出事件
  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  // ======= 解析 M3U8 =======
  async parseM3U8(url, depth = 0) {
    if (depth > 3) throw new Error("M3U8 嵌套层数过深");

    const resp = await this.fetchWithRetry(url);
    const text = await resp.text();
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

    // 计算 base URL
    const baseUrl = url.substring(0, url.lastIndexOf("/") + 1);

    // 检查是否为 Master Playlist（包含多个码率）
    if (text.includes("#EXT-X-STREAM-INF")) {
      // 选择最高码率的流
      let bestUrl = null;
      let bestBandwidth = -1;

      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith("#EXT-X-STREAM-INF")) {
          const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/);
          const bandwidth = bwMatch ? parseInt(bwMatch[1]) : 0;

          if (bandwidth > bestBandwidth && i + 1 < lines.length) {
            bestBandwidth = bandwidth;
            const nextLine = lines[i + 1];
            bestUrl = nextLine.startsWith("http")
              ? nextLine
              : baseUrl + nextLine;
          }
        }
      }

      if (bestUrl) {
        this.emit("info", { message: `发现多码率流，选择最高质量：${Math.round(bestBandwidth / 1000)}kbps` });
        return this.parseM3U8(bestUrl, depth + 1);
      }
    }

    // 解析媒体 Playlist，提取 TS 分片
    const segments = [];
    let encryptionKey = null;
    let encryptionIV = null;
    let duration = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // 加密信息
      if (line.startsWith("#EXT-X-KEY")) {
        const methodMatch = line.match(/METHOD=([^,]+)/);
        const uriMatch = line.match(/URI="([^"]+)"/);
        const ivMatch = line.match(/IV=0x([0-9a-fA-F]+)/);

        if (methodMatch && methodMatch[1] !== "NONE") {
          const keyUrl = uriMatch
            ? uriMatch[1].startsWith("http") ? uriMatch[1] : baseUrl + uriMatch[1]
            : null;
          encryptionKey = { method: methodMatch[1], url: keyUrl };
          if (ivMatch) encryptionIV = ivMatch[1];
        } else {
          encryptionKey = null;
        }
      }

      // 分片时长
      if (line.startsWith("#EXTINF")) {
        const durMatch = line.match(/#EXTINF:([\d.]+)/);
        if (durMatch) duration += parseFloat(durMatch[1]);

        // 下一行是分片 URL
        if (i + 1 < lines.length) {
          const segLine = lines[i + 1];
          if (!segLine.startsWith("#")) {
            const segUrl = segLine.startsWith("http")
              ? segLine
              : segLine.startsWith("//")
              ? location.protocol + segLine
              : baseUrl + segLine;

            segments.push({
              url: segUrl,
              index: segments.length,
              encryption: encryptionKey ? { ...encryptionKey, iv: encryptionIV } : null,
            });
          }
        }
      }
    }

    this.baseUrl = baseUrl;
    return { segments, duration };
  }

  // ======= 主下载流程 =======
  async download() {
    this.cancelled = false;
    this.emit("start", { url: this.url });

    try {
      // 1. 解析 M3U8
      this.emit("progress", { phase: "parse", message: "正在解析 M3U8 索引..." });
      const { segments, duration } = await this.parseM3U8(this.url);

      if (segments.length === 0) {
        throw new Error("未找到任何视频分片，可能是不支持的格式");
      }

      this.segments = segments;
      this.totalSegments = segments.length;
      this.emit("info", {
        message: `共发现 ${segments.length} 个分片，预计时长 ${Math.round(duration)}s`,
      });

      // 检查加密
      const hasEncryption = segments.some((s) => s.encryption);
      if (hasEncryption) {
        this.emit("info", { message: "⚠️ 检测到 AES-128 加密，正在尝试解密..." });
      }

      // 2. 并发下载所有分片
      this.emit("progress", { phase: "download", message: "开始下载视频分片...", total: segments.length });
      const buffers = await this.downloadSegmentsConcurrent(segments);

      if (this.cancelled) {
        this.emit("cancelled", {});
        return null;
      }

      // 3. 合并所有分片
      this.emit("progress", { phase: "merge", message: "正在合并视频分片..." });
      const merged = this.mergeSegments(buffers);

      this.emit("complete", {
        buffer: merged,
        size: merged.byteLength,
        segments: segments.length,
      });

      return merged;
    } catch (err) {
      if (!this.cancelled) {
        this.emit("error", { message: err.message || "下载失败", error: err });
      }
      throw err;
    }
  }

  // ======= 并发下载分片 =======
  async downloadSegmentsConcurrent(segments) {
    const results = new Array(segments.length);
    let index = 0;
    this.downloadedSegments = 0;

    // 加密密钥缓存
    const keyCache = {};

    const worker = async () => {
      while (index < segments.length && !this.cancelled) {
        const current = index++;
        const seg = segments[current];

        try {
          let buffer = await this.fetchSegment(seg.url);

          // 解密处理
          if (seg.encryption?.method === "AES-128" && seg.encryption.url) {
            buffer = await this.decryptAES128(buffer, seg.encryption, keyCache, current);
          }

          results[current] = buffer;
          this.downloadedSegments++;

          this.emit("progress", {
            phase: "download",
            current: this.downloadedSegments,
            total: this.totalSegments,
            percent: Math.round((this.downloadedSegments / this.totalSegments) * 100),
          });
        } catch (err) {
          throw new Error(`下载第 ${current + 1} 个分片失败: ${err.message}`);
        }
      }
    };

    // 启动并发 workers
    const workers = Array.from({ length: this.options.concurrency }, () => worker());
    await Promise.all(workers);

    return results;
  }

  // ======= 下载单个分片（带重试）=======
  async fetchSegment(url) {
    for (let attempt = 0; attempt < this.options.retries; attempt++) {
      try {
        const resp = await this.fetchWithRetry(url);
        return await resp.arrayBuffer();
      } catch (err) {
        if (attempt === this.options.retries - 1) throw err;
        await sleep(1000 * (attempt + 1));
      }
    }
  }

  // ======= 带超时的 fetch =======
  async fetchWithRetry(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeout);

    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": navigator.userAgent,
          Referer: location.href,
        },
      });

      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${url}`);
      return resp;
    } finally {
      clearTimeout(timer);
    }
  }

  // ======= AES-128 解密 =======
  async decryptAES128(buffer, encryption, keyCache, segIndex) {
    const keyUrl = encryption.url;

    // 缓存密钥
    if (!keyCache[keyUrl]) {
      const resp = await fetch(keyUrl);
      keyCache[keyUrl] = await resp.arrayBuffer();
    }

    const keyBuffer = keyCache[keyUrl];

    // 构建 IV（如果没有指定，使用分片序号）
    let iv;
    if (encryption.iv) {
      const ivHex = encryption.iv.replace(/^0x/i, "").padStart(32, "0");
      iv = new Uint8Array(ivHex.match(/.{2}/g).map((b) => parseInt(b, 16)));
    } else {
      iv = new Uint8Array(16);
      const view = new DataView(iv.buffer);
      view.setUint32(12, segIndex);
    }

    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyBuffer,
      { name: "AES-CBC" },
      false,
      ["decrypt"]
    );

    return crypto.subtle.decrypt({ name: "AES-CBC", iv }, cryptoKey, buffer);
  }

  // ======= 合并 TS 分片 =======
  mergeSegments(buffers) {
    const totalSize = buffers.reduce((acc, buf) => acc + (buf ? buf.byteLength : 0), 0);
    const merged = new Uint8Array(totalSize);
    let offset = 0;

    for (const buf of buffers) {
      if (!buf) continue;
      merged.set(new Uint8Array(buf), offset);
      offset += buf.byteLength;
    }

    return merged.buffer;
  }

  // ======= 取消下载 =======
  cancel() {
    this.cancelled = true;
    this.emit("cancelled", {});
  }
}

// ======= 工具函数 =======
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 从 URL 或页面标题生成文件名
 */
function generateFilename(url, pageTitle) {
  // 优先使用页面标题
  if (pageTitle) {
    return pageTitle.replace(/[\\/:*?"<>|]/g, "_").substring(0, 50) + ".ts";
  }

  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const name = pathname.split("/").pop().replace(".m3u8", "").replace(/[^a-z0-9_\-\u4e00-\u9fa5]/gi, "_");
    return (name || "video") + ".ts";
  } catch {
    return "video.ts";
  }
}

/**
 * 格式化文件大小
 */
function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + " MB";
  return (bytes / 1024 / 1024 / 1024).toFixed(2) + " GB";
}

/**
 * 格式化时间戳
 */
function formatTime(ts) {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}:${d.getSeconds().toString().padStart(2, "0")}`;
}
