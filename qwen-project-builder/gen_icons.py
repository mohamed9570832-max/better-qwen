#!/usr/bin/env python3
"""يولّد أيقونات الإضافة (16/48/128) بدون أي مكتبات خارجية.

التصميم: مربع داكن بحواف دائرية + تدرّج بنفسجي/سماوي + معيّن (◆) أبيض في الوسط
مع تنعيم حواف (supersampling) حتى تبدو واضحة على الشاشات العادية والعالية.
"""
import zlib
import struct
import os

ACCENT_A = (139, 92, 246)   # #8b5cf6
ACCENT_B = (34, 211, 238)   # #22d3ee
SS = 4                      # معامل التنعيم


def png_chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)


def mix(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(round(c1[i] + (c2[i] - c1[i]) * t)) for i in range(3))


def rounded_rect_inside(x, y, size, radius):
    """هل النقطة داخل مربع بحواف دائرية؟"""
    cx = min(max(x, radius), size - radius)
    cy = min(max(y, radius), size - radius)
    dx, dy = x - cx, y - cy
    return dx * dx + dy * dy <= radius * radius


def sample(x, y, size):
    """يعيد (r, g, b, a) لنقطة واحدة بدقة عالية."""
    radius = size * 0.27
    if not rounded_rect_inside(x, y, size, radius):
        return (0, 0, 0, 0)

    # تدرّج على المحور القطري (يمين = بنفسجي، يسار = سماوي)
    t = (x + (size - y)) / (2.0 * size)
    bg = mix(ACCENT_A, ACCENT_B, t)

    # تعتيم خفيف في الأسفل لإحساس بالعمق
    depth = min(1.0, 0.55 + 0.45 * (y / size))
    bg = tuple(int(c * depth) for c in bg)

    # المعيّن الأبيض في الوسط
    cx = cy = size / 2.0
    d = abs(x - cx) + abs(y - cy)
    half = size * 0.26
    if d <= half:
        return (255, 255, 255, 255)

    return (bg[0], bg[1], bg[2], 255)


def make_icon(size):
    raw = bytearray()
    for py in range(size):
        raw.append(0)  # فلتر السطر
        for px in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    x = px + (sx + 0.5) / SS
                    y = py + (sy + 0.5) / SS
                    sr, sg, sb, sa = sample(x, y, size)
                    r += sr * sa
                    g += sg * sa
                    b += sb * sa
                    a += sa
            if a == 0:
                raw.extend([0, 0, 0, 0])
            else:
                raw.extend([r // a, g // a, b // a, a // (SS * SS)])

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    return (b'\x89PNG\r\n\x1a\n'
            + png_chunk(b'IHDR', ihdr)
            + png_chunk(b'IDAT', idat)
            + png_chunk(b'IEND', b''))


def main():
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icons')
    os.makedirs(out_dir, exist_ok=True)
    for size in (16, 48, 128):
        data = make_icon(size)
        with open(os.path.join(out_dir, f'icon{size}.png'), 'wb') as f:
            f.write(data)
        print('wrote', f'icon{size}.png', len(data), 'bytes')


if __name__ == '__main__':
    main()
