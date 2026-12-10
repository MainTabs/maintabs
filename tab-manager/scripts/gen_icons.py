"""生成扩展图标：靛蓝圆角底 + 白色“标签页”线条（纯标准库，无第三方依赖）。"""

import os
import struct
import zlib

SIZES = (16, 48, 128)
BG = (79, 70, 229)     # 靛蓝
FG = (235, 238, 255)   # 近白

# 三条圆角横条：一个“标签页” + 两行内容线，坐标按比例（x0, y0, x1, y1, 圆角半径）
BARS = (
    (0.16, 0.20, 0.84, 0.40, 0.055),
    (0.16, 0.52, 0.66, 0.62, 0.045),
    (0.16, 0.70, 0.56, 0.80, 0.045),
)


def in_rounded_rect(x, y, x0, y0, x1, y1, r):
    dx = max(x0 + r - x, 0.0, x - (x1 - r))
    dy = max(y0 + r - y, 0.0, y - (y1 - r))
    return dx * dx + dy * dy <= r * r


def color_at(x, y, size):
    if not in_rounded_rect(x, y, 0.5, 0.5, size - 0.5, size - 0.5, size * 0.24):
        return (0, 0, 0, 0)  # 圆角外全透明
    for fx0, fy0, fx1, fy1, fr in BARS:
        if in_rounded_rect(x, y, fx0 * size, fy0 * size, fx1 * size, fy1 * size, fr * size):
            return (*FG, 255)
    return (*BG, 255)


def make_pixels(size):
    """逐像素绘制，2x2 超采样抗锯齿。"""
    pixels = []
    for y in range(size):
        row = []
        for x in range(size):
            sr = sg = sb = sa = 0.0
            for sy in (0.25, 0.75):
                for sx in (0.25, 0.75):
                    r, g, b, a = color_at(x + sx, y + sy, size)
                    sr += r * a
                    sg += g * a
                    sb += b * a
                    sa += a
            if sa == 0:
                row.append((0, 0, 0, 0))
            else:
                row.append((round(sr / sa), round(sg / sa), round(sb / sa), round(sa / 4)))
        pixels.append(row)
    return pixels


def write_png(path, size, pixels):
    raw = b''.join(b'\x00' + bytes(v for px in row for v in px) for row in pixels)

    def chunk(typ, data):
        return (
            struct.pack('>I', len(data)) + typ + data
            + struct.pack('>I', zlib.crc32(typ + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    with open(path, 'wb') as f:
        f.write(
            b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', ihdr)
            + chunk(b'IDAT', zlib.compress(raw))
            + chunk(b'IEND', b'')
        )


out_dir = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', 'icons'))
os.makedirs(out_dir, exist_ok=True)
for size in SIZES:
    write_png(os.path.join(out_dir, f'icon{size}.png'), size, make_pixels(size))
    print(f'icon{size}.png OK')
