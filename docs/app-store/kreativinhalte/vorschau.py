"""Mock up how the App Store crops and overlays the creative assets.

Crop ratios marked "gemessen" were measured in Apple's own illustrations, see
README.md. Everything marked "Annahme" is not documented by Apple.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import render

HERE = Path(__file__).resolve().parent
OUT = HERE / "vorschau"
ICON = HERE.parents[2] / "app/assets/images/icon.png"
SF = "/System/Library/Fonts/SFNS.ttf"
NAME, SUBTITLE = "Harzer Wander Buddy", "Stempel sammeln, Touren planen"
S = 2  # Pixels per point


def font(size, bold=False):
    face = ImageFont.truetype(SF, round(size * S))
    face.set_variation_by_name("Semibold" if bold else "Regular")
    return face


def rounded(image, radius):
    mask = Image.new("L", (image.width * 2, image.height * 2))
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, mask.width - 1, mask.height - 1), radius * 2 * S, 255
    )
    image = image.convert("RGB")
    image.putalpha(mask.resize(image.size, Image.Resampling.LANCZOS))
    return image


def crop(image, ratio):
    """Centred crop to width / height."""
    w, h = image.size
    if ratio < w / h:
        cw, ch = h * ratio, h
    else:
        cw, ch = w, w / ratio
    left, top = (w - cw) / 2, (h - ch) / 2
    return image.crop(tuple(round(v) for v in (left, top, left + cw, top + ch)))


class Screen:
    def __init__(self, w, h, dark=False):
        self.w, self.h = w, h
        self.bg, self.ink = ("#000000", "#ffffff") if dark else ("#ffffff", "#000000")
        self.box = "#2c2c2e" if dark else "#eeeeef"
        self.image = Image.new("RGB", (w * S, h * S), self.bg)
        self.draw = ImageDraw.Draw(self.image)

    def paste(self, image, x, y, w, h, radius=0):
        image = image.resize((round(w * S), round(h * S)), Image.Resampling.LANCZOS)
        image = rounded(image, radius) if radius else image.convert("RGBA")
        self.image.paste(image, (round(x * S), round(y * S)), image)

    def text(self, x, y, text, size, bold=False, fill=None, anchor="lm"):
        self.draw.text(
            (x * S, y * S), text, fill or self.ink, font(size, bold), anchor=anchor
        )

    def pill(self, x, y, w, h, fill, radius=None):
        self.draw.rounded_rectangle(
            (x * S, y * S, (x + w) * S, (y + h) * S), (radius or h / 2) * S, fill
        )

    def button(self, x, y, symbol):
        """Round glass button; x, y is the centre."""
        self.pill(x - 22, y - 22, 44, 44, "#f7f5f0")
        points = {
            "back": [(3, -8), (-5, 0), (3, 8)],
            "share": [(-5, -4), (0, -10), (5, -4)],
        }[symbol]
        line = [((x + a) * S, (y + b) * S) for a, b in points]
        self.draw.line(line, "#111111", 2 * S, joint="curve")
        if symbol == "share":
            self.draw.line((x * S, (y - 9) * S, x * S, (y + 4) * S), "#111111", 2 * S)
            box = [(x - 8) * S, (y - 2) * S, (x + 8) * S, (y + 10) * S]
            self.draw.rounded_rectangle(box, 3 * S, outline="#111111", width=2 * S)

    def info(self, y, icon=118):
        """App icon, name, subtitle and button below the header."""
        self.paste(Image.open(ICON), 20, y + 20, icon, icon, icon * 0.23)
        x = 20 + icon + 16
        self.text(x, y + 34, NAME, 20, True)
        self.text(x, y + 60, SUBTITLE, 14, fill="#8a8a8e")
        self.pill(x, y + icon - 12, 78, 32, "#0a84ff")
        self.text(x + 39, y + icon + 4, "Laden", 15, True, "#ffffff", "mm")

    def done(self, radius):
        frame = Image.new("RGB", (self.image.width + 20, self.image.height + 20), "#111")
        screen = rounded(self.image, radius)
        frame.paste(screen, (10, 10), screen)
        return rounded(frame, radius + 5)


def iphone_header(asset, dark=False):
    s = Screen(393, 440, dark)
    s.paste(crop(asset, 1.53), 0, 0, 393, 257)
    s.pill(134, 12, 125, 36, "#000000")
    # iOS picks a light or dark status bar to suit the artwork.
    bright = asset.crop((900, 0, 1300, 300)).convert("L").resize((1, 1)).getpixel((0, 0))
    s.text(68, 30, "9:41", 16, True, "#111111" if bright > 128 else "#ffffff", "mm")
    s.button(38, 82, "back")
    s.button(355, 82, "share")
    s.info(257)
    return s.done(44)


def duo_landscape(asset):
    s = Screen(730, 450)
    s.paste(crop(asset, 2.72), 0, 0, 730, 730 / 2.72)
    s.pill(676, 14, 38, 66, "#e9e7e0")
    s.text(695, 32, "9:41", 11, True, "#111111", "mm")
    s.button(695, 114, "back")
    s.button(695, 160, "share")
    s.info(268)
    return s.done(36)


def duo_portrait(asset):
    s = Screen(470, 390)
    s.paste(crop(asset, 2.34), 0, 0, 470, 201)
    s.pill(401, 22, 40, 134, "#e9e7e0", 20)
    s.pill(403, 28, 36, 36, "#000000")
    s.text(421, 92, "9:41", 11, True, "#111111", "mm")
    s.button(421, 200, "back")
    s.button(421, 250, "share")
    s.info(201)
    return s.done(30)


def ipad(asset, w):
    s = Screen(w, round(w * 9 / 21) + 175)
    s.paste(asset, 0, 0, w, w * 9 / 21)
    s.button(40, 48, "back")
    s.button(w - 40, 48, "share")
    s.info(round(w * 9 / 21))
    return s.done(20)


def search_result(asset, dark=False):
    s = Screen(393, 420, dark)
    s.pill(20, 18, 300, 44, s.box)
    s.text(44, 40, "harz wandern", 16)
    s.pill(329, 18, 44, 44, s.box)
    s.text(351, 40, "×", 24, anchor="mm")
    s.paste(Image.open(ICON), 20, 82, 60, 60, 14)
    s.text(92, 94, NAME, 15, True)
    s.text(92, 115, SUBTITLE, 12, fill="#8a8a8e")
    s.pill(303, 95, 70, 30, s.box)
    s.text(338, 110, "Laden", 14, True, "#0a84ff", "mm")
    s.paste(asset, 20, 162, 353, 353 / 1.5, 14)
    return s.done(44)


def guide(asset, safe, width):
    """The whole asset with Apple's safe area and the iPhone crop."""
    image = asset.copy()
    draw = ImageDraw.Draw(image)
    draw.rectangle(safe, outline="#ff00aa", width=12)
    if asset.size == render.HEADER:
        half = asset.height * 1.53 / 2
        for x in (asset.width / 2 - half, asset.width / 2 + half):
            draw.line((x, 0, x, asset.height), "#0a84ff", 12)
    return image.resize(
        (width, round(width * asset.height / asset.width)), Image.Resampling.LANCZOS
    ).convert("RGBA")


def sheet(rows, title):
    """Rows of (label, image) on one page."""
    gap = 56
    width = max(sum(i.width + gap for _, i in row) for row in rows) + gap
    height = 150 + sum(max(i.height for _, i in row) + 110 for row in rows)
    page = Image.new("RGB", (width, height), "#d9d6cd")
    draw = ImageDraw.Draw(page)
    draw.text((gap, 74), title, "#183d2b", font(24, True), anchor="lm")
    y = 150
    for row in rows:
        x = gap
        for label, image in row:
            draw.text((x, y + 12), label, "#333333", font(12.5), anchor="lm")
            page.paste(image, (x, y + 40), image)
            x += image.width + gap
        y += max(i.height for _, i in row) + 110
    return page


def main():
    OUT.mkdir(exist_ok=True)
    assets = {n: Image.open(HERE / f"{n}.png").convert("RGB") for n in render.ASSETS}
    for name, asset in assets.items():
        if name.startswith("kopfzeile"):
            rows = [
                [
                    ("Datei · pink: sicherer Bereich · blau: iPhone-Zuschnitt",
                     guide(asset, render.HEADER_SAFE, 1500)),
                    ("Nur sicherer Bereich (engster Fall)",
                     asset.crop(render.HEADER_SAFE).resize((1000, 402)).convert("RGBA")),
                ],
                [
                    ("iPhone hoch · gemessen", iphone_header(asset)),
                    ("iPhone hoch, dunkel", iphone_header(asset, True)),
                    ("iPhone Duo innen, quer · gemessen", duo_landscape(asset)),
                ],
                [
                    ("iPhone Duo außen · gemessen", duo_portrait(asset)),
                    ("iPad hoch · Annahme: ganzes Bild", ipad(asset, 744)),
                ],
                [
                    ("iPad quer · Annahme: ganzes Bild", ipad(asset, 1180)),
                ],
            ]
        else:
            rows = [
                [
                    ("Datei · pink: sicherer Bereich", guide(asset, render.SEARCH_SAFE, 1200)),
                    ("Nur sicherer Bereich (engster Fall)",
                     asset.crop(render.SEARCH_SAFE).resize((1000, 475)).convert("RGBA")),
                ],
                [
                    ("iPhone · gemessen", search_result(asset)),
                    ("iPhone, dunkel", search_result(asset, True)),
                ],
            ]
        render.save(sheet(rows, name), OUT / f"{name}.png")

    keys = list(assets)
    rows = [
        [(f"{k} · {assets[k].width} × {assets[k].height}",
          guide(assets[k], render.HEADER_SAFE, 1400)) for k in keys[:2]],
        [(label, image) for k in keys[:2] for label, image in (
            (f"{k} · iPhone hoch", iphone_header(assets[k])),
            ("iPhone Duo innen, quer", duo_landscape(assets[k]).resize((1147, 724))))],
        [(f"{k} · {assets[k].width} × {assets[k].height}",
          guide(assets[k], render.SEARCH_SAFE, 1400)) for k in keys[2:]],
        [(label, image) for k in keys[2:] for label, image in (
            (f"{k} · iPhone", search_result(assets[k])),
            ("dunkel", search_result(assets[k], True)))],
    ]
    render.save(sheet(rows, "App Store · Kreativ-Inhalte · Übersicht"), HERE / "uebersicht.png")


if __name__ == "__main__":
    main()
