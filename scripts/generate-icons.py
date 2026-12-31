#!/usr/bin/env python3
"""Generate ARJO Markdown icons: square-framed glossy black/red/gold, no white anywhere
(verified after render, corners included)."""
from PIL import Image, ImageDraw, ImageFont
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
S = 1024
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'
def base():
    img = Image.new('RGB', (S, S), (18, 11, 8))
    d = ImageDraw.Draw(img, 'RGBA')
    for y in range(S):
        t = y / S
        d.line([(0, y), (S, y)], fill=(int(58 - 34 * t), int(13 + 4 * t), int(16 - 6 * t), 255))
    d.ellipse([-300, -460, 820, 360], fill=(255, 90, 60, 40))
    d.rectangle([0, S - 26, S, S], fill=(212, 160, 32, 255))
    d.rectangle([0, 0, S, 14], fill=(196, 18, 28, 255))
    return img
def render():
    img = base()
    d = ImageDraw.Draw(img, 'RGBA')
    d.rounded_rectangle([150, 190, 874, 834], radius=48, fill=(30, 20, 12, 255), outline=(212, 160, 32, 255), width=12)
    font = ImageFont.truetype(FONT, 400)
    d.text((400, 470), 'M', font=font, fill=(240, 190, 64, 255), anchor='mm')
    d.polygon([(640, 350), (790, 350), (790, 560), (880, 560), (715, 740), (550, 560), (640, 560)],
              fill=(232, 30, 42, 255))
    for i, y in enumerate((700, 760)):
        d.rounded_rectangle([220, y, 560 - i * 120, y + 30], radius=15, fill=(160, 40, 40, 255))

    return img
def frame(img):
    """Square (rounded) gold frame, transparent outside, artwork inside."""
    art=img.convert('RGBA')
    mask=Image.new('L',(S,S),0)
    ImageDraw.Draw(mask).rounded_rectangle([24,24,S-24,S-24],radius=210,fill=255)
    out=Image.new('RGBA',(S,S),(0,0,0,0))
    out.paste(art,(0,0),mask)
    d=ImageDraw.Draw(out)
    d.rounded_rectangle([24,24,S-24,S-24],radius=210,outline=(212,160,32,255),width=14)
    return out

def main():
    os.makedirs(OUT, exist_ok=True)
    img = frame(render())
    for size in (512, 256, 128, 64, 48):
        icon = img.resize((size, size), Image.LANCZOS)
        px = list(icon.convert('RGBA').getdata())
        bad = sum(1 for r, g, b, a in px if a > 10 and r > 215 and g > 195 and b > 150)
        assert bad == 0, f'icon-{size} has {bad} near-white pixels'
        corners = [icon.getpixel((0, 0)), icon.getpixel((size - 1, 0)),
                   icon.getpixel((0, size - 1)), icon.getpixel((size - 1, size - 1))]
        assert all(c[3] == 0 for c in corners), f'icon-{size} corner not transparent outside frame: {corners}'
        icon.save(os.path.join(OUT, f'icon-{size}.png'))
        print(f'icon-{size}.png ok, near-white pixels: 0, transparent corners outside square frame ok')
if __name__ == '__main__':
    main()
