# Builds the portrait preview cards (1080x1620): title cover on top, gameplay band (y 600..1208, filled by
# scripts/encode_preview.sh), caption below. Run after: node scripts/make_covers.mjs 1080 1620 /tmp/eh_port/cover_1080x1620.png
import os
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont, ImageFilter
D = '/tmp/eh_port'; os.makedirs(D, exist_ok=True)
f = TTFont('src/assets/chakra-bold.woff2'); f.flavor = None; f.save(f'{D}/chakra.ttf')
bg = Image.open(f'{D}/cover_1080x1620.png').convert('RGBA')
GY, GH = 600, 608
caps = {'c01': ('LOOP 1 STANDS ON THE PAD', 'LOOP 2: YOUR ECHO HOLDS THE DOOR'),
        'c07': ('AN ECHO RAISES A SHIELD', "THE LASER CAN'T TOUCH YOU"),
        'rep12': ('EVERY LOOP WORKS TOGETHER', 'MASTER REPLAY')}
font = ImageFont.truetype(f'{D}/chakra.ttf', 50); font2 = ImageFont.truetype(f'{D}/chakra.ttf', 40)
for k, (a, b) in caps.items():
    im = bg.copy(); d = ImageDraw.Draw(im, 'RGBA')
    d.rectangle([0, GY + GH, 1080, 1620], fill=(3, 8, 22, 200))
    d.rectangle([0, GY - 6, 1080, GY - 3], fill=(0, 245, 255, 140)); d.rectangle([0, GY + GH + 3, 1080, GY + GH + 6], fill=(0, 245, 255, 140))
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); g = ImageDraw.Draw(glow)
    for txt, y, fn, col in [(a, GY + GH + 110, font2, (255, 176, 32, 255)), (b, GY + GH + 190, font, (233, 254, 255, 255))]:
        w = d.textlength(txt, font=fn); g.text(((1080 - w) / 2, y), txt, font=fn, fill=col)
    im = Image.alpha_composite(Image.alpha_composite(im, glow.filter(ImageFilter.GaussianBlur(10))), glow)
    im.convert('RGB').save(f'{D}/bg_{k}.png')
print('cards ->', D)
