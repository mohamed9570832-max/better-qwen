#!/usr/bin/env python3
# يولّد أيقونات PNG (16/48/128) بدون أي مكتبات خارجية.
import zlib, struct, math, os

def png_chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

def make_icon(size):
    # ألوان: خلفية بنفسجية، دائرة وسطى سماوية
    c1 = (108, 92, 231)   # #6c5ce7
    c2 = (0, 206, 201)    # #00cec9
    c3 = (255, 255, 255)  # أبيض لللمسة
    radius = size * 0.22          # نصف قطر زوايا التدوير
    cx = cy = size / 2.0
    circ_r = size * 0.30          # نصف قطر الدائرة الوسطى
    raw = bytearray()
    for y in range(size):
        raw.append(0)  # فلتر السطر
        for x in range(size):
            # تحديد الشفافية عند الزوايا (مربع مُدوّر)
            a = 255
            for (ex, ey) in [(0,0),(size-1,0),(0,size-1),(size-1,size-1)]:
                # احسب أقرب زاوية
                pass
            # حساب المسافة من الزاوية لأقرب ركن
            nx = min(x, size-1-x)
            ny = min(y, size-1-y)
            if nx < radius and ny < radius:
                d = radius - math.hypot(radius-nx, radius-ny)
                if d < 0:
                    a = 0
            # لون البكسل
            dx, dy = x - cx, y - cy
            dist = math.hypot(dx, dy)
            if dist <= circ_r:
                # تدرّج داخل الدائرة
                t = dist / circ_r
                r = int(c2[0] + (c3[0]-c2[0])*t*0.6)
                g = int(c2[1] + (c3[1]-c2[1])*t*0.6)
                b = int(c2[2] + (c3[2]-c2[2])*t*0.6)
                col = (r, g, b)
            else:
                col = c1
            raw.extend([col[0], col[1], col[2], max(0, a)])
    # بناء ملف PNG
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    png = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', ihdr) + png_chunk(b'IDAT', idat) + png_chunk(b'IEND', b'')
    return png

out_dir = os.path.join(os.path.dirname(__file__), 'icons')
os.makedirs(out_dir, exist_ok=True)
for s in (16, 48, 128):
    with open(os.path.join(out_dir, f'icon{s}.png'), 'wb') as f:
        f.write(make_icon(s))
    print('wrote icon', s)
