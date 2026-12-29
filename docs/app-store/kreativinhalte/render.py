"""Render the App Store creative assets (product page header, search results) on macOS."""

import io
import json
import math
import re
from functools import cache
from pathlib import Path

from PIL import Image, ImageChops, ImageCms, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
APP = HERE.parents[2] / "app"
BUDDY = APP / "assets/images/buddy"
MARKER = json.loads((APP / "lib/map-marker-style.json").read_text())
MARKER_SVG = (APP / "assets/images/map/marker.svg").read_text()
ARIAL = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
SS = 2  # Vector shapes are drawn at twice the size and scaled down.

HEADER = (3840, 1646)
SEARCH = (3840, 2560)
# Art safe areas published by Apple: left, top, right, bottom.
HEADER_SAFE = (1097, 493, 1097 + 1646, 493 + 661)
SEARCH_SAFE = (836, 765, 836 + 2168, 765 + 1030)

DARK, GREEN = "#183d2b", "#2e6b4b"
HILLS = ["#dfe9cc", "#a9c797", "#659b74", GREEN, DARK]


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
        for x, y in points:  # Round ends, and no hairline gaps at the joints.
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


# --- the app's map markers --------------------------------------------------


def svg_number(name):
    return float(re.search(rf'{name}="([\d.]+)"', MARKER_SVG)[1])


def pin_outline():
    """Points of the app's `pinPath` (M, absolute C curves, Z) and its corners."""
    path = MARKER["pinPath"]
    if not re.fullmatch(r"M[\d.\s-]+(C[\d.\s-]+)+Z", path):
        raise ValueError("pinPath uses commands this script does not know")
    numbers = [float(n) for n in re.findall(r"-?[\d.]+", path)]
    nodes = list(zip(numbers[::2], numbers[1::2]))
    points = [nodes[0]]
    for i in range(0, len(nodes) - 1, 3):
        a, b, c, d = nodes[i : i + 4]
        for k in range(1, 61):
            t = k / 60
            u = 1 - t
            points.append(
                tuple(
                    u**3 * p + 3 * u * u * t * q + 3 * u * t * t * r + t**3 * s
                    for p, q, r, s in zip(a, b, c, d)
                )
            )
    return points


def label_style(label):
    """Same rule as resolveMapMarkerLabelStyle in app/lib/map-marker-style.js."""
    units = sum(
        1 if c in "MW@%" else 0.75 if "A" <= c <= "Z" else 0.56 for c in label
    )
    size = min(MARKER["fontSize"], (MARKER["badgeWidth"] - 6) / units)
    width = min(MARKER["badgeWidth"], math.ceil(units * size + 9))
    return size, max(MARKER["badgeHeight"], width)


def marker_tile(kind, label, scale, pad=8):
    """The app's marker as RGBA, `scale` pixels per SVG unit, `pad` units around."""
    fine = scale * 4
    w, h = MARKER["width"] + 2 * pad, MARKER["height"] + 2 * pad
    image = Image.new("RGBA", (round(w * fine), round(h * fine)), "#ffffff00")
    draw = ImageDraw.Draw(image)

    def at(x, y):
        return ((x + pad) * fine, (y + pad) * fine)

    outline = pin_outline()
    stroke = svg_number("stroke-width")
    draw.polygon([at(*p) for p in outline], MARKER["colors"][kind])
    draw.line([at(*p) for p in outline], "white", round(stroke * fine), joint="curve")
    r = stroke * fine / 2
    for x, y in (at(*p) for p in outline):  # No hairline gaps at the joints.
        draw.ellipse((x - r, y - r, x + r, y + r), "white")
    # SVG mitres the tip, the joint above is round.
    x, y = max(outline, key=lambda p: p[1])
    e = stroke / 2
    draw.polygon(
        [at(x, y), at(x - e * 0.707, y + e * 0.707), at(x, y + e * 1.414)]
        + [at(x + e * 0.707, y + e * 0.707)],
        "white",
    )
    size, width = label_style(label)
    middle, height = MARKER["width"] / 2, MARKER["badgeHeight"]
    top = MARKER["badgeY"] - height / 2
    draw.rounded_rectangle(
        (*at(middle - width / 2, top), *at(middle + width / 2, top + height)),
        height / 2 * fine,
        "white",
    )
    # The app's PNG generator centres the digits: half the cap height of Arial Bold.
    font = ImageFont.truetype(ARIAL, round(size * fine))
    baseline = MARKER["labelY"] + 0.716 / 2 * size
    draw.text(at(middle, baseline), label, MARKER["textColor"], font, anchor="ms")

    small = (round(w * scale), round(h * scale))
    image = image.resize(small, Image.Resampling.LANCZOS)
    shadow = Image.new("L", small)
    shadow.paste(image.getchannel("A"), (0, round(svg_number("dy") * scale)))
    blur = svg_number("stdDeviation") * scale
    opacity = svg_number("flood-opacity")
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: v * opacity)
    color = re.search(r'flood-color="(#\w+)"', MARKER_SVG)[1]
    tile = Image.new("RGBA", small, color)
    tile.putalpha(shadow)
    tile.alpha_composite(image)
    return tile


def marker(canvas, x, y, height, kind, label):
    """Place a marker with its tip at (x, y). Returns the box of the pin."""
    pad = 8
    outline = pin_outline()
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    scale = height / (max(ys) - min(ys))
    tile = marker_tile(kind, label, scale, pad)
    left = round(x - (MARKER["width"] / 2 + pad) * scale)
    top = round(y - (max(ys) + pad) * scale)
    canvas.paste(tile, (left, top), tile)
    half = (max(xs) - min(xs)) / 2 * scale
    return (x - half, y - height, x + half, y)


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


# --- the two assets --------------------------------------------------------


def header():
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
    canvas = pen.done()
    for x, y, kind, label in [
        (1300, 1138, "visited-stamp", "22"),
        (2520, 1138, "open-stamp", "23"),
    ]:
        inside(marker(canvas, x, y, 300, kind, label), HEADER_SAFE, "marker")
    inside(buddy(canvas, "welcome.png", 1920, 1150, 648), HEADER_SAFE, "Buddy")
    return canvas


def search():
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
    canvas = pen.done()
    for x, y, kind, label in [
        (690, 640, "visited-stamp", "76"),
        (1990, 600, "visited-stamp", "77"),
        (3260, 850, "open-stamp", "80"),
        (3330, 1500, "visited-stamp", "78"),
        (2060, 2200, "open-stamp", "81"),
        (1240, 2230, "visited-stamp", "79"),
        (500, 1300, "open-stamp", "82"),
    ]:
        marker(canvas, x, y, 420, kind, label)
    box = buddy(canvas, "map-poster.png", 2690, 1690, 800, halo=20)
    inside(box, SEARCH_SAFE, "Buddy")
    text = [("Finde", DARK), ("Stempelstellen", DARK), ("im Harz.", GREEN)]
    inside(headline(canvas, text, 845, 1280, 184, 1.26), SEARCH_SAFE, "headline")
    return canvas


ASSETS = {
    "kopfzeile-a-panorama": header,
    "suchergebnis-a-karte": search,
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
