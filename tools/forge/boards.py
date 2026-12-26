"""Prints the sponsors' boards round the circuit, from the same invented firms as the cars. 2 across, 16 down.
Run: tools/forge/.raw/venv/bin/python tools/forge/boards.py"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import livery

W, H = 1024, 128
LOOKS = [('ARCADE', '#0d2f6b', '#f1f0ec'), ('KESTREL', '#b3121f', '#f1f0ec'), ('OKTAN', '#0c0d10', '#e8551c'), ('VOLTA', '#e9b400', '#15151a'), ('NORDVIK', '#14233f', '#a9c9d8'), ('MERIDIAN', '#f1f0ec', '#a4101a'), ('HALDEN', '#0c0d10', '#e0a800'), ('TORQ', '#e8551c', '#0c0d10'),
         ('PULSE', '#5a1a86', '#f1f0ec'), ('FUSE', '#15151a', '#dd5a12'), ('CHARGE', '#1c3f9b', '#f1f0ec'), ('GLOWGUARD', '#143a24', '#f1d94a'), ('SOLARA', '#8e2f10', '#f1e4cf'), ('BRANDT', '#d9d9d6', '#1b1d22'), ('LUMEN', '#0f6f78', '#f1f0ec'), ('VEGA', '#f1f0ec', '#11223c')]
sheet = Image.new('RGB', (W * 2, H * 16))
k = 0
for col in range(2):
    for i, (word, ground, ink) in enumerate(LOOKS if col == 0 else [(w, i_, g) if n % 2 else (w, g, i_) for n, (w, g, i_) in enumerate(LOOKS[5:] + LOOKS[:5])]):
        im = Image.new('RGB', (W, H), tuple(int(v * 255) for v in livery.hexa(ground)))
        mark = livery.logo(word, ink, .125)
        s = min(1.0, (W * .44) / mark.width, (H * .66) / mark.height)
        mark = mark.resize((int(mark.width * s), int(mark.height * s)), Image.LANCZOS)
        for x in (W * .25, W * .75):
            im.paste(mark, (int(x - mark.width / 2), (H - mark.height) // 2), mark)
        sheet.paste(im, (col * W, i * H))
out = os.path.join(livery.HERE, '..', '..', 'public', 'realm', 'ring', 'boards.webp')
sheet.save(out, quality=86, method=5)
print('boards', os.path.getsize(out) // 1024, 'kB')
