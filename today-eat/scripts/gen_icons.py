# -*- coding: utf-8 -*-
"""生成 PWA 图标: 192/512 PNG + apple-touch-icon + maskable + favicon"""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public')

def make_icon(size, maskable=False):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 背景圆角渐变(用纯色+稍深底模拟)
    pad = int(size * 0.12) if maskable else 0
    bg = img.crop((pad, pad, size - pad, size - pad))
    bd = ImageDraw.Draw(bg)
    # 主题橙红
    bd.rounded_rectangle([(0, 0), (bg.width, bg.height)], radius=int(bg.width * 0.22), fill=(255, 107, 53, 255))
    img.paste(bg, (pad, pad), bg)
    # 画一个碗 + 筷子 的极简图案
    cx, cy = size / 2, size * 0.6
    r = size * 0.22
    d.ellipse([cx - r, cy - r * 0.55, cx + r, cy + r * 0.9], fill=(255, 255, 255, 255))
    d.ellipse([cx - r, cy - r * 0.55, cx + r, cy - r * 0.1], fill=(255, 230, 210, 255))
    # 蒸汽线
    d.line([cx - r * 0.4, cy - r * 0.9, cx - r * 0.4, cy - r * 1.5], fill=(255, 255, 255, 200), width=max(2, int(size * 0.012)))
    d.line([cx + r * 0.1, cy - r * 0.8, cx + r * 0.1, cy - r * 1.6], fill=(255, 255, 255, 200), width=max(2, int(size * 0.012)))
    return img

for s in (192, 512):
    make_icon(s).save(os.path.join(OUT, f'icon-{s}.png'))
    make_icon(s, maskable=True).save(os.path.join(OUT, f'icon-maskable-{s}.png'))
make_icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
make_icon(64).save(os.path.join(OUT, 'favicon.png'))
print('图标已生成到', OUT)
