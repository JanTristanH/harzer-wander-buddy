"""Render the App Store creative assets (product page header, search results) on macOS."""

import io
import math
from functools import cache
from pathlib import Path

from PIL import Image, ImageChops, ImageCms, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
BUDDY = HERE.parents[2] / "app/assets/images/buddy"
FONT = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
SS = 2  # Vector shapes are drawn at twice the size and scaled down.

HEADER = (3840, 1646)
SEARCH = (3840, 2560)
# Art safe areas published by Apple: left, top, right, bottom.
HEADER_SAFE = (1097, 493, 1097 + 1646, 493 + 661)
SEARCH_SAFE = (836, 765, 836 + 2168, 765 + 1030)

CREAM, DARK, GREEN = "#f4efe4", "#183d2b", "#2e6b4b"
HILLS = ["#dfe9cc", "#a9c797", "#659b74", GREEN, DARK]
YELLOW, BROWN, CORAL, BLUE = "#ffc23c", "#5a3216", "#f2603f", "#2666b0"


# --- shapes -----------------------------------------------------------------


class Pen:
    """Draws in output pixels on an image that is SS times larger."""

    def __init__(self, image):
        self.size = image.size
        self.image = image.resize((image.width * SS, image.height * SS))
        self.draw = ImageDraw.Draw(self.image)

    def polygon(self, points, fill):
        self.draw.polygon([(x * SS, y * SS) for x, y in points], fill)

    def disc(self, x, y, r, fill, ry=None):
        ry = ry or r
        box = [(x - r) * SS, (y - ry) * SS, (x + r) * SS, (y + ry) * SS]
        self.draw.ellipse(box, fill)

    def stroke(self, points, width, fill):
        points = [(x * SS, y * SS) for x, y in points]
        self.draw.line(points, fill, round(width * SS), joint="curve")
        r = width * SS / 2
        for x, y in (points[0], points[-1]):
            self.draw.ellipse((x - r, y - r, x + r, y + r), fill)

    def done(self):
        return self.image.resize(self.size, Image.Resampling.LANCZOS)


def curve(points, closed=False, steps=40):
    """Catmull-Rom spline through the given points."""
    n = len(points)
    ring = (
        [points[-1], *points, *points[:2]]
        if closed
        else [points[0], *points, points[-1]]
    )
    result = []
    for i in range(n if closed else n - 1):
        a, b, c, d = ring[i : i + 4]
        for k in range(steps):
            t = k / steps
            result.append(
                tuple(
                    0.5
                    * (
                        2 * q
                        + (r - p) * t
                        + (2 * p - 5 * q + 4 * r - s) * t * t
                        + (3 * q - p - 3 * r + s) * t**3
                    )
                    for p, q, r, s in zip(a, b, c, d)
                )
            )
    result.append(points[0] if closed else points[-1])
    return result


def dashed(pen, points, width, fill, dash, gap):
    segment, travelled = [points[0]], 0.0
    for a, b in zip(points, points[1:]):
        length = math.dist(a, b)
        on = travelled % (dash + gap) < dash
        if on:
            segment.append(b)
        elif len(segment) > 1:
            pen.stroke(segment, width, fill)
        if not on:
            segment = [b]
        travelled += length
    if len(segment) > 1:
        pen.stroke(segment, width, fill)


def spruce(pen, x, base, height, color):
    for n in range(3):
        y = base - n * height * 0.24
        half = height * (0.30 - n * 0.06)
        pen.polygon([(x - half, y), (x + half, y), (x, y - height * 0.5)], color)


def check(pen, x, y, r, fill):
    pen.stroke(
        [(x - r * 0.45, y + r * 0.02), (x - r * 0.1, y + r * 0.36)], r * 0.24, fill
    )
    pen.stroke(
        [(x - r * 0.1, y + r * 0.36), (x + r * 0.48, y - r * 0.34)], r * 0.24, fill
    )


def pin(pen, x, y, size, kind="visited", label=""):
    """Map pin whose tip is at (x, y). `size` is its total height."""
    r = size * 0.36
    cy = y - size + r
    fill = {"visited": YELLOW, "open": CORAL, "stop": GREEN, "parking": BLUE}[kind]
    pen.disc(x, y, r * 0.55, "#1f4a35", r * 0.17)
    for grow, color in ((size * 0.05, "#fffdf6"), (0, fill)):
        R = r + grow
        pen.disc(x, cy, R, color)
        pen.polygon(
            [
                (x - R * 0.86, cy + R * 0.5),
                (x + R * 0.86, cy + R * 0.5),
                (x, y + grow * 1.3),
            ],
            color,
        )
    if kind == "visited":
        check(pen, x, cy, r * 0.95, BROWN)
    elif kind == "open":
        pen.disc(x, cy, r * 0.42, "#fffdf6")
    else:
        font = ImageFont.truetype(FONT, round(r * 1.25 * SS))
        pen.draw.text((x * SS, cy * SS), label, "#fffdf6", font, anchor="mm")


# --- backgrounds ------------------------------------------------------------


def sky(size, top="#f8f5ed", bottom="#efe7d5"):
    ramp = Image.linear_gradient("L").resize(size)
    return Image.composite(
        Image.new("RGB", size, bottom), Image.new("RGB", size, top), ramp
    )


def ridge(layer, base, amplitude, phase=0.0, stretch=620):
    def y(x):
        z = x / stretch + phase
        return (
            base
            + amplitude * math.sin(z + layer)
            + amplitude * 0.5 * math.cos(1.7 * z + layer)
        )

    return y


def hill(pen, line, color):
    w, h = pen.size
    pen.polygon([(0, h), *((x, line(x)) for x in range(0, w + 8, 8)), (w, h)], color)


def forest(pen, line, color, step, height, seed, skip=(0, 0)):
    for k in range(-1, pen.size[0] // step + 2):
        x = k * step + step * 0.3 * math.sin(k * 7 + seed)
        if not skip[0] < x < skip[1]:
            size = height * (1 + 0.4 * math.sin(k * 17 + seed))
            spruce(pen, x, line(x) + height * 0.2, size, color)


def relief(size, colors, peaks, low=0.1, high=0.95):
    """Height tints of a fictional mountain range, seen from above."""
    w, h = size
    gw = 320
    gh = round(gw * h / w)
    field = Image.new("F", (gw, gh))
    field.putdata(
        [
            sum(
                a
                * math.exp(
                    -(
                        ((i / gw * w - x) / (r * 1.25)) ** 2
                        + ((j / gh * h - y) / r) ** 2
                    )
                )
                for x, y, r, a in peaks
            )
            + 0.05 * math.sin(i / 11 + 2 * math.sin(j / 17))
            + 0.04 * math.cos(j / 9 + i / 23)
            for j in range(gh)
            for i in range(gw)
        ]
    )
    field = field.resize(size, Image.Resampling.BICUBIC)

    def above(level):
        return field.point(lambda v: v * 60000 + (128 - level * 60000)).convert("L")

    image = Image.new("RGB", size, colors[0])
    for n, color in enumerate(colors[1:]):
        level = low + (high - low) * n / (len(colors) - 1)
        image.paste(color, (0, 0), above(level))
    return image


# --- Buddy and text ---------------------------------------------------------


@cache
def cutout(name):
    """Buddy without the little landscape behind him, twice the source size.

    He has a closed dark brown outline. Everything that can be reached from the
    image border without crossing it is background.
    """
    source = Image.open(BUDDY / name).convert("RGBA")
    art = source.resize((source.width * 2, source.height * 2), Image.Resampling.LANCZOS)
    flat = Image.new("RGB", art.size, "white")
    flat.paste(art, (0, 0), art)
    r, g, b = flat.split()
    outline = ImageChops.multiply(
        r.point(lambda v: 255 * (v < 150)),
        ImageChops.subtract(r, g).point(lambda v: 255 * (v > 18)),
    )
    outline = ImageChops.multiply(outline, g.point(lambda v: 255 * (v < 96)))
    region = outline.point(lambda v: 1 if v else 0)
    ImageDraw.floodfill(region, (0, 0), 2)
    mask = region.point(lambda v: 0 if v == 2 else 255)
    # Drop specks such as the sparkles around the head.
    mask = mask.filter(ImageFilter.MedianFilter(5))
    flat.putalpha(mask)
    return flat.crop(mask.getbbox())


def buddy(canvas, name, x, bottom, height, halo=0, halo_color="#fffdf6", shadow=True):
    """Place Buddy with his feet at `bottom`, centred on `x`. Returns his box."""
    art = cutout(name)
    width = round(art.width * height / art.height)
    rgb = art.convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
    rgb = rgb.filter(ImageFilter.UnsharpMask(3, 90, 2))
    mask = art.getchannel("A").resize((width, height), Image.Resampling.BICUBIC)
    mask = mask.filter(ImageFilter.GaussianBlur(2.2))
    mask = mask.point(lambda v: max(0, min(255, (v - 128) * 3 + 100)))
    left, top = round(x - width / 2), round(bottom - height)
    if halo:
        pad = halo * 3
        ring = Image.new("L", (width + 2 * pad, height + 2 * pad))
        ring.paste(mask, (pad, pad))
        ring = ring.filter(ImageFilter.GaussianBlur(halo * 0.62))
        ring = ring.point(lambda v: max(0, min(255, (v - 14) * 22)))
        soft = ring.filter(ImageFilter.GaussianBlur(halo)).point(lambda v: v * 0.35)
        canvas.paste("#0c2419", (left - pad, top - pad + halo), soft)
        canvas.paste(halo_color, (left - pad, top - pad), ring)
    elif shadow:
        ground = Image.new("L", canvas.size)
        rx, ry = width * 0.42, height * 0.045
        ImageDraw.Draw(ground).ellipse((x - rx, bottom - ry * 1.4, x + rx, bottom + ry), 110)
        canvas.paste("#10291f", (0, 0), ground.filter(ImageFilter.GaussianBlur(8)))
    canvas.paste(rgb, (left, top), mask)
    return (left, top, left + width, top + height)


def headline(canvas, lines, x, middle, size, leading=1.16):
    """Left-aligned lines, vertically centred on `middle`. Returns their box."""
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.truetype(FONT, size)
    boxes = []
    for n, (text, color) in enumerate(lines):
        y = middle + (n - (len(lines) - 1) / 2) * size * leading
        draw.text((x, y), text, color, font, anchor="lm")
        boxes.append(draw.textbbox((x, y), text, font, anchor="lm"))
    return (
        min(b[0] for b in boxes),
        min(b[1] for b in boxes),
        max(b[2] for b in boxes),
        max(b[3] for b in boxes),
    )


def inside(box, safe, what):
    if box[0] < safe[0] or box[1] < safe[1] or box[2] > safe[2] or box[3] > safe[3]:
        raise ValueError(f"{what} {box} leaves the safe area {safe}")


# --- the four assets --------------------------------------------------------


def header_a():
    """Panorama without text: Buddy waves from a ridge, stamps along the trail."""
    pen = Pen(sky(HEADER))
    pen.disc(1920, 760, 520, "#fae7bd")
    pen.disc(1920, 760, 395, "#ffd978")
    lines = [
        ridge(0, 760, 90, 0.4),
        ridge(1, 900, 80, 1.1),
        ridge(2, 1010, 60, 2.2),
        lambda x: 1118 + 0.00005 * (x - 1920) ** 2 + 16 * math.sin(x / 260),
        lambda x: 1430 + 45 * math.sin(x / 430 + 1) - 0.00003 * (x - 1920) ** 2,
    ]
    for n, line in enumerate(lines[:4]):
        hill(pen, line, HILLS[n])
        if n == 2:
            forest(pen, line, HILLS[2], 74, 120, 2, (1450, 2400))
    forest(pen, lines[3], HILLS[3], 96, 190, 5, (1090, 2760))
    trail = curve(
        [(-60, 1290), (620, 1330), (1130, 1215), (1300, 1138), (1920, 1165)]
        + [(2520, 1138), (2760, 1230), (3260, 1340), (3900, 1300)]
    )
    dashed(pen, trail, 15, "#f6efdc", 44, 36)
    hill(pen, lines[4], HILLS[4])
    forest(pen, lines[4], HILLS[4], 118, 230, 1, (900, 2950))
    pins = [(1300, 1138, 250, "visited"), (2520, 1138, 250, "open")]
    for x, y, size, kind in pins:
        pin(pen, x, y, size, kind)
        inside((x - size / 2, y - size * 1.05, x + size / 2, y), HEADER_SAFE, "pin")
    canvas = pen.done()
    inside(buddy(canvas, "welcome.png", 1920, 1150, 648), HEADER_SAFE, "Buddy")
    return canvas


def header_b():
    """Dark relief map with a claim."""
    canvas = relief(
        HEADER,
        ["#143525", "#183d2b", "#1e4a34", "#25583f", "#2e6b4b", "#3a7d59"],
        [(300, 250, 520, 1), (3500, 1350, 620, 1), (3300, 150, 430, 0.8)]
        + [(700, 1500, 460, 0.85), (1950, 820, 500, 0.32)],
    )
    pen = Pen(canvas)
    route = curve(
        [(-60, 1180), (420, 1000), (830, 1290), (1500, 1400), (2300, 1330)]
        + [(2960, 1180), (3330, 860), (3900, 700)]
    )
    dashed(pen, route, 16, YELLOW, 46, 38)
    for x, y, size, kind in [
        (420, 1000, 230, "visited"),
        (830, 1290, 230, "visited"),
        (2960, 1180, 230, "open"),
    ]:
        pin(pen, x, y, size, kind)
    canvas = pen.done()
    box = buddy(canvas, "map-poster.png", 1390, 1134, 620, halo=16)
    inside(box, HEADER_SAFE, "Buddy")
    text = [("Sammle", CREAM), ("Stempel", CREAM), ("im Harz.", "#ffd978")]
    inside(headline(canvas, text, 1800, 822, 200, 1.08), HEADER_SAFE, "headline")
    return canvas


def search_a():
    """Light map full of stamp pins. Says what the app is for."""
    canvas = relief(
        SEARCH,
        ["#edf1dd", "#e3ebcf", "#cfdfb8", "#b5cfa0", "#97bb8a"],
        [(500, 350, 640, 1), (3350, 420, 720, 1), (3500, 2300, 760, 1)]
        + [(500, 2350, 700, 0.95), (1900, 2650, 520, 0.7), (1950, -100, 460, 0.6)],
    )
    pen = Pen(canvas)
    river = curve(
        [(-60, 1560), (420, 1470), (760, 1900), (1500, 2060), (2250, 1960)]
        + [(2900, 2130), (3900, 1960)]
    )
    pen.stroke(river, 58, "#9ccdd2")
    for x, y in [(210, 420), (330, 520), (120, 560), (3560, 330), (3690, 430)]:
        spruce(pen, x, y, 190, "#659b74")
    for x, y in [(3420, 2420), (3560, 2480), (3700, 2390), (260, 2420), (400, 2500)]:
        spruce(pen, x, y, 210, "#659b74")
    for x, y in [(1080, 230), (2700, 300), (2830, 240), (1760, 2440), (1900, 2500)]:
        spruce(pen, x, y, 170, "#86ad85")
    route = curve(
        [(690, 640), (1330, 500), (1990, 600), (2620, 520), (3260, 850)]
        + [(3330, 1500), (2900, 1960), (2060, 2200), (1240, 2230), (640, 1960)]
        + [(500, 1300)],
        closed=True,
    )
    dashed(pen, route, 22, GREEN, 60, 48)
    for x, y, kind in [
        (690, 640, "visited"),
        (1990, 600, "visited"),
        (3260, 850, "open"),
        (3330, 1500, "visited"),
        (2060, 2200, "open"),
        (1240, 2230, "visited"),
        (500, 1300, "open"),
    ]:
        pin(pen, x, y, 330, kind)
    canvas = pen.done()
    box = buddy(canvas, "map-poster.png", 2690, 1690, 800, halo=20)
    inside(box, SEARCH_SAFE, "Buddy")
    text = [("Finde", DARK), ("Stempelstellen", DARK), ("im Harz.", GREEN)]
    inside(headline(canvas, text, 845, 1280, 184, 1.26), SEARCH_SAFE, "headline")
    return canvas


def search_b():
    """Harz panorama with a planned round trip: car park, stops 1 to 3, back."""
    pen = Pen(sky(SEARCH))
    pen.disc(2640, 1000, 470, "#fae7bd")
    pen.disc(2640, 1000, 350, "#ffd978")
    lines = [
        ridge(0, 1010, 90, 0.2),
        ridge(1, 1500, 70, 2.0),
        ridge(2, 1640, 50, 0.6),
        lambda x: 1730 + 40 * math.sin(x / 520 + 0.6),
        lambda x: 2440 + 40 * math.sin(x / 400),
    ]
    for n, line in enumerate(lines[:4]):
        hill(pen, line, ["#e9efda", "#a9c797", "#659b74", GREEN][n])
        if n == 2:
            forest(pen, line, HILLS[2], 92, 170, 3)
    loop = curve(
        [(1000, 1960), (1500, 1860), (2100, 1840), (2700, 1870), (3080, 1990)]
        + [(2800, 2190), (2150, 2270), (1450, 2260), (980, 2140)],
        closed=True,
    )
    pen.stroke(loop, 46, "#3f8260")
    dashed(pen, loop, 22, "#f6efdc", 60, 46)
    hill(pen, lines[4], DARK)
    forest(pen, lines[4], DARK, 150, 320, 4, (900, 2950))
    for x, y, kind, label in [
        (3080, 1990, "stop", "2"),
        (1500, 1860, "stop", "1"),
        (2150, 2270, "stop", "3"),
        (1000, 2100, "parking", "P"),
    ]:
        pin(pen, x, y, 330, kind, label)
    canvas = pen.done()
    box = buddy(canvas, "welcome.png", 2605, 1788, 770)
    inside(box, SEARCH_SAFE, "Buddy")
    text = [("Plane deine", DARK), ("Stempelrunde", DARK), ("im Harz.", GREEN)]
    inside(headline(canvas, text, 845, 1085, 182, 1.24), SEARCH_SAFE, "headline")
    return canvas


ASSETS = {
    "kopfzeile-a-panorama": header_a,
    "kopfzeile-b-reliefkarte": header_b,
    "suchergebnis-a-karte": search_a,
    "suchergebnis-b-rundtour": search_b,
}


def save(image, path):
    profile = io.BytesIO(
        ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    ).getvalue()
    image.convert("RGB").save(path, optimize=True, icc_profile=profile)


if __name__ == "__main__":
    for name, make in ASSETS.items():
        save(make(), HERE / f"{name}.png")
        print(name)
