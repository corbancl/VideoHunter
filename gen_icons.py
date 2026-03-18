"""
生成视频猎手 Chrome 插件图标 (PNG)
需要安装: pip install Pillow
"""
import math
import struct
import zlib
import os

def write_png(filename, pixels, width, height):
    """手写 PNG 生成，无需第三方库"""
    def make_chunk(chunk_type, data):
        chunk = chunk_type + data
        return struct.pack('>I', len(data)) + chunk + struct.pack('>I', zlib.crc32(chunk) & 0xffffffff)

    # PNG signature
    sig = b'\x89PNG\r\n\x1a\n'

    # IHDR
    ihdr_data = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    ihdr = make_chunk(b'IHDR', ihdr_data)

    # IDAT
    raw = b''
    for y in range(height):
        raw += b'\x00'  # filter type none
        for x in range(width):
            r, g, b, a = pixels[y * width + x]
            raw += bytes([r, g, b])

    compressed = zlib.compress(raw, 9)
    idat = make_chunk(b'IDAT', compressed)

    # IEND
    iend = make_chunk(b'IEND', b'')

    with open(filename, 'wb') as f:
        f.write(sig + ihdr + idat + iend)

def lerp_color(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))

def generate_icon(size):
    """生成指定尺寸的图标"""
    pixels = []
    w, h = size, size

    # 颜色定义
    c1 = (240, 136, 62)   # #f0883e
    c2 = (255, 107, 107)  # #ff6b6b
    c3 = (232, 67, 147)   # #e84393

    r = size * 0.2  # 圆角半径

    def in_rounded_rect(x, y, rx):
        """判断点是否在圆角矩形内"""
        px, py = x + 0.5, y + 0.5
        # 距四个圆角圆心的距离
        corners = [
            (rx, rx),
            (w - rx, rx),
            (rx, h - rx),
            (w - rx, h - rx),
        ]
        # 简单近似：对角落区域做圆角检测
        if px < rx and py < rx:
            return math.sqrt((px-rx)**2 + (py-rx)**2) <= rx
        elif px > w-rx and py < rx:
            return math.sqrt((px-(w-rx))**2 + (py-rx)**2) <= rx
        elif px < rx and py > h-rx:
            return math.sqrt((px-rx)**2 + (py-(h-rx))**2) <= rx
        elif px > w-rx and py > h-rx:
            return math.sqrt((px-(w-rx))**2 + (py-(h-rx))**2) <= rx
        return True

    def bg_color(x, y):
        """背景渐变色"""
        t = (x + y) / (w + h)
        if t < 0.5:
            return lerp_color(c1, c2, t * 2)
        else:
            return lerp_color(c2, c3, (t - 0.5) * 2)

    def draw_wave(x, y):
        """波形检测"""
        # 波形折线点（比例坐标）
        pts = [(0.15, 0.42), (0.25, 0.30), (0.38, 0.52),
               (0.48, 0.22), (0.58, 0.60), (0.66, 0.38)]

        px, py = (x + 0.5) / w, (y + 0.5) / h
        lw = max(1.5, size * 0.055)

        for i in range(len(pts) - 1):
            x1, y1 = pts[i]
            x2, y2 = pts[i+1]

            # 点到线段的距离
            dx, dy = x2 - x1, y2 - y1
            if dx == 0 and dy == 0:
                continue
            t = ((px - x1) * dx + (py - y1) * dy) / (dx*dx + dy*dy)
            t = max(0, min(1, t))
            cx2, cy2 = x1 + t*dx, y1 + t*dy
            dist = math.sqrt((px-cx2)**2 + (py-cy2)**2)

            # 考虑宽高比例
            dist_px = dist * w
            if dist_px <= lw / 2:
                return True
        return False

    def draw_circle_play(x, y):
        """播放圆按钮"""
        cx, cy = w * 0.70, h * 0.68
        cr = size * 0.22
        px, py = x + 0.5, y + 0.5
        dist = math.sqrt((px-cx)**2 + (py-cy)**2)
        lw = size * 0.04

        # 圆环
        if abs(dist - cr) <= lw:
            return 'ring'

        # 播放三角
        if dist < cr - lw:
            tx = cx - cr * 0.25
            ty = cy - cr * 0.42
            th = cr * 0.84
            # 三角形内部
            p1 = (tx, ty)
            p2 = (tx, ty + th)
            p3 = (tx + cr * 0.7, ty + th * 0.5)
            # 叉积判断
            def cross(o, a, b):
                return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])
            p = (px, py)
            if (cross(p1,p2,p)>=0) == (cross(p2,p3,p)>=0) == (cross(p3,p1,p)>=0):
                return 'triangle'
        return None

    for y in range(h):
        for x in range(w):
            if not in_rounded_rect(x, y, r):
                pixels.append((0, 0, 0, 0))
                continue

            bg = bg_color(x, y)

            if size >= 48:
                # 大图标：波形 + 播放按钮
                circ = draw_circle_play(x, y)
                if circ == 'triangle':
                    pixels.append((255, 255, 255, 255))
                elif circ == 'ring':
                    pixels.append((220, 220, 220, 200))
                elif draw_wave(x, y):
                    pixels.append((255, 255, 255, 230))
                else:
                    # 圆形内部填色
                    cx, cy = w * 0.70, h * 0.68
                    cr = size * 0.22
                    px, py = x + 0.5, y + 0.5
                    dist = math.sqrt((px-cx)**2 + (py-cy)**2)
                    if dist < cr:
                        # 叠加半透明白色
                        r2 = min(255, int(bg[0] * 0.5 + 255 * 0.5))
                        g2 = min(255, int(bg[1] * 0.5 + 255 * 0.5))
                        b2 = min(255, int(bg[2] * 0.5 + 255 * 0.5))
                        pixels.append((r2, g2, b2, 255))
                    else:
                        pixels.append((bg[0], bg[1], bg[2], 255))

            elif size >= 32:
                # 中图标：波形
                if draw_wave(x, y):
                    pixels.append((255, 255, 255, 230))
                else:
                    pixels.append((bg[0], bg[1], bg[2], 255))
            else:
                # 16px：播放三角
                tx, ty_t = w*0.30, h*0.22
                th = h*0.56
                p1 = (tx, ty_t)
                p2 = (tx, ty_t + th)
                p3 = (tx + w*0.48, ty_t + th*0.5)

                def cross(o, a, b):
                    return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])

                px2, py2 = x+0.5, y+0.5
                p = (px2, py2)
                in_tri = (cross(p1,p2,p)>=0) == (cross(p2,p3,p)>=0) == (cross(p3,p1,p)>=0)

                if in_tri:
                    pixels.append((255, 255, 255, 255))
                else:
                    pixels.append((bg[0], bg[1], bg[2], 255))

    return pixels


def main():
    sizes = [16, 32, 48, 128]
    output_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icons')
    os.makedirs(output_dir, exist_ok=True)

    for size in sizes:
        print(f'Generating icon{size}.png...')
        pixels = generate_icon(size)
        out_path = os.path.join(output_dir, f'icon{size}.png')
        write_png(out_path, pixels, size, size)
        print(f'  -> {out_path} ({os.path.getsize(out_path)} bytes)')

    print('\n✅ 所有图标生成完成！')


if __name__ == '__main__':
    main()
