/**
 * 视频猎手图标生成器（Node.js，无第三方依赖）
 * 生成 PNG 图标：纯手写 PNG 格式输出
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ===== PNG Writer =====
function writePNG(filename, pixelsFn, width, height) {
  // Build raw pixel data (RGBA -> RGB since we use color type 2)
  const rowSize = width * 3 + 1; // +1 for filter byte
  const raw = Buffer.alloc(height * rowSize);

  for (let y = 0; y < height; y++) {
    raw[y * rowSize] = 0; // filter type: None
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelsFn(x, y, width, height);
      raw[y * rowSize + 1 + x * 3 + 0] = r;
      raw[y * rowSize + 1 + x * 3 + 1] = g;
      raw[y * rowSize + 1 + x * 3 + 2] = b;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  function chunk(type, data) {
    const typeBytes = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length);
    const chunkData = Buffer.concat([typeBytes, data]);
    const crcBuf = Buffer.alloc(4);
    // CRC32
    let crc = 0xffffffff;
    for (let i = 0; i < chunkData.length; i++) {
      crc = crc32table[(crc ^ chunkData[i]) & 0xff] ^ (crc >>> 8);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    crcBuf.writeUInt32BE(crc);
    return Buffer.concat([lenBuf, chunkData, crcBuf]);
  }

  // IHDR
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;   // bit depth
  ihdrData[9] = 2;   // color type: RGB
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = chunk('IHDR', ihdrData);
  const idat = chunk('IDAT', compressed);
  const iend = chunk('IEND', Buffer.alloc(0));

  fs.writeFileSync(filename, Buffer.concat([sig, ihdr, idat, iend]));
}

// CRC32 table
const crc32table = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[i] = c;
  }
  return t;
})();

// ===== Color Utilities =====
function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function lerpColor(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function blendOnBg(bg, fg, alpha) {
  return [
    Math.round(bg[0] * (1 - alpha) + fg[0] * alpha),
    Math.round(bg[1] * (1 - alpha) + fg[1] * alpha),
    Math.round(bg[2] * (1 - alpha) + fg[2] * alpha),
  ];
}

// ===== Icon Renderer =====
function makeIconPixelFn(size) {
  const w = size, h = size;
  const cornerR = size * 0.20;

  // Background gradient colors
  const C1 = [240, 136, 62];   // #f0883e
  const C2 = [255, 107, 107];  // #ff6b6b
  const C3 = [232, 67, 147];   // #e84393
  const WHITE = [255, 255, 255];

  function inRoundedRect(x, y) {
    const px = x + 0.5, py = y + 0.5;
    const r = cornerR;
    if (px < r && py < r) return Math.hypot(px - r, py - r) <= r;
    if (px > w - r && py < r) return Math.hypot(px - (w - r), py - r) <= r;
    if (px < r && py > h - r) return Math.hypot(px - r, py - (h - r)) <= r;
    if (px > w - r && py > h - r) return Math.hypot(px - (w - r), py - (h - r)) <= r;
    return true;
  }

  function bgColor(x, y) {
    const t = (x + y) / (w + h);
    if (t < 0.5) return lerpColor(C1, C2, t * 2);
    else return lerpColor(C2, C3, (t - 0.5) * 2);
  }

  // Wave path points (normalized)
  const wavePts = [
    [0.14, 0.44], [0.22, 0.28], [0.32, 0.55],
    [0.44, 0.20], [0.55, 0.62], [0.64, 0.38],
  ];

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function onWave(x, y) {
    const px = (x + 0.5) / w, py = (y + 0.5) / h;
    const lineWidth = Math.max(0.028, 0.065 * (48 / w));
    for (let i = 0; i < wavePts.length - 1; i++) {
      const [x1, y1] = wavePts[i];
      const [x2, y2] = wavePts[i + 1];
      const d = distToSegment(px, py, x1, y1, x2, y2);
      if (d <= lineWidth / 2) return true;
    }
    return false;
  }

  function inTriangle(x, y, p1, p2, p3) {
    function cross(o, a, b) {
      return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    }
    const p = [x + 0.5, y + 0.5];
    const d1 = cross(p1, p2, p), d2 = cross(p2, p3, p), d3 = cross(p3, p1, p);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  }

  return function (x, y) {
    if (!inRoundedRect(x, y)) {
      return [255, 255, 255]; // transparent → render as white outside (won't matter since PNG IDAT)
    }

    const bg = bgColor(x, y);

    if (size >= 48) {
      // Large: wave + play circle
      const cx = w * 0.70, cy = h * 0.68, cr = size * 0.22;
      const lw = size * 0.04;
      const px = x + 0.5, py = y + 0.5;
      const dist = Math.hypot(px - cx, py - cy);

      // Ring
      if (Math.abs(dist - cr) <= lw) {
        return blendOnBg(bg, WHITE, 0.82);
      }

      // Inside circle
      if (dist < cr - lw) {
        // Play triangle
        const tx = cx - cr * 0.25;
        const ty = cy - cr * 0.42;
        const th = cr * 0.84;
        const p1 = [tx, ty];
        const p2 = [tx, ty + th];
        const p3 = [tx + cr * 0.70, ty + th * 0.5];
        if (inTriangle(x, y, p1, p2, p3)) {
          return WHITE;
        }
        // Circle fill: light tint
        return blendOnBg(bg, WHITE, 0.18);
      }

      // Wave (only left part)
      if (onWave(x, y) && (x + 0.5) / w < 0.67) {
        return blendOnBg(bg, WHITE, 0.92);
      }

      return bg;

    } else if (size >= 32) {
      // Medium: just wave
      if (onWave(x, y)) {
        return blendOnBg(bg, WHITE, 0.95);
      }
      return bg;

    } else {
      // Small (16px): play triangle only
      const tx = w * 0.30, ty = h * 0.22;
      const th = h * 0.56;
      const p1 = [tx, ty];
      const p2 = [tx, ty + th];
      const p3 = [tx + w * 0.46, ty + th * 0.5];
      if (inTriangle(x, y, p1, p2, p3)) {
        return WHITE;
      }
      return bg;
    }
  };
}

// ===== Main =====
const iconsDir = path.join(__dirname, 'icons');
if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir, { recursive: true });

const sizes = [16, 32, 48, 128];
for (const size of sizes) {
  const outPath = path.join(iconsDir, `icon${size}.png`);
  const pixelFn = makeIconPixelFn(size);
  writePNG(outPath, pixelFn, size, size);
  const stat = fs.statSync(outPath);
  console.log(`✅ icon${size}.png  →  ${stat.size} bytes`);
}

console.log('\n🎉 所有图标生成完成！');
