# 视频猎手 (VideoHunter)

<div align="center">

![视频猎手](icons/icon128.png)

**专业的 M3U8 视频流嗅探与下载 Chrome 扩展**

[![Version](https://img.shields.io/badge/version-1.0.0-orange.svg)](https://github.com/VideoHunter/VideoHunter)
[![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-blue.svg)](https://chrome.google.com/webstore)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

</div>

---

## ✨ 功能特性

- 🎯 **自动嗅探** — 自动捕获当前页面中所有 M3U8 / HLS 视频流请求
- ⚡ **多线程下载** — 支持 3/5/8/12 线程并发下载，速度更快
- 🔐 **AES-128 解密** — 自动处理 AES-128 加密的 HLS 流
- 📦 **分片合并** — 自动将所有 TS 分片合并为完整视频文件
- 🔴 **实时 Badge** — 扩展图标实时显示嗅探到的资源数量
- 🌊 **多码率选择** — 自动选择 Master Playlist 中最高画质码率
- 💾 **自定义文件名** — 支持自定义输出文件名

## 🚀 安装使用

### 开发者模式安装

1. 下载本项目代码：
   ```
   git clone https://github.com/your-username/VideoHunter.git
   ```

2. 打开 Chrome，进入扩展管理页：
   ```
   chrome://extensions/
   ```

3. 开启右上角「开发者模式」

4. 点击「加载已解压的扩展程序」，选择本项目文件夹

5. 安装完成！扩展栏出现视频猎手图标

### 使用方法

1. 打开包含视频的网页，播放视频
2. 点击浏览器工具栏的「视频猎手」图标
3. 插件会自动显示嗅探到的 M3U8 资源列表
4. 点击任意资源，配置文件名和线程数
5. 点击「开始下载」即可

## 📁 项目结构

```
VideoHunter/
├── manifest.json       # Chrome 扩展清单（Manifest V3）
├── background.js       # Service Worker - 网络请求嗅探
├── content.js          # Content Script - Hook XHR/Fetch
├── popup.html          # 弹出窗口界面
├── popup.js            # 弹出窗口逻辑
├── lib/
│   └── downloader.js   # M3U8 下载引擎（解析/下载/解密/合并）
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── gen_icons.js        # 图标生成脚本
```

## 🛠 技术原理

```
┌─────────────────────────────────────────────┐
│             用户访问视频网页                    │
└──────────────────┬──────────────────────────┘
                   │
         ┌─────────▼──────────┐
         │   Content Script    │  Hook XHR / Fetch API
         └─────────┬──────────┘
                   │ postMessage
         ┌─────────▼──────────┐
         │  Background Worker  │  webRequest 拦截
         │  (Service Worker)   │  URL 模式匹配
         └─────────┬──────────┘
                   │ storage
         ┌─────────▼──────────┐
         │     Popup UI        │  React-like 原生 JS
         └─────────┬──────────┘
                   │
         ┌─────────▼──────────┐
         │  M3U8 Downloader    │
         │  ┌───────────────┐  │
         │  │ 1. Parse M3U8 │  │  支持 Master/Media Playlist
         │  │ 2. Download TS│  │  并发多线程下载
         │  │ 3. AES Decrypt│  │  Web Crypto API
         │  │ 4. Merge TS   │  │  ArrayBuffer 合并
         │  └───────────────┘  │
         └────────────────────┘
```

## ⚙️ 技术栈

- **Chrome Extension Manifest V3**
- **Web Crypto API** — AES-128 解密
- **webRequest API** — 网络请求拦截
- **Fetch API** — 分片下载
- **Streams API** — 大文件合并
- 原生 HTML/CSS/JavaScript，无任何第三方依赖

## 📋 已知限制

- 部分视频网站使用 DRM 加密（Widevine/FairPlay），本工具无法处理
- 需要浏览器有网络访问权限
- 大型视频（>2GB）可能受浏览器内存限制

## 📝 License

MIT License © 2026 VideoHunter
