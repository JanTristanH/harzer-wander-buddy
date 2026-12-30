"""Render the German listing from unmodified iPhone and iPad captures on macOS."""

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
BUDDY = HERE.parents[1] / "app/assets/images/buddy"
FONT = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"

# Canvas, screen width, frame, corner radii, headline size, buddy box and buddy position from the edge.
DEVICES = {
    "ios": {
        "size": (1320, 2868), "ratio": (2.1, 2.2), "output": ".",
        "screen": 926, "frame": 27, "radii": (78, 100), "center": 1670,
        "headline": (140, 225, 399), "buddy": (520, 370), "buddy_at": (263, 282, 2650),
    },
    "ipad": {
        "size": (2064, 2752), "ratio": (1.3, 1.4), "output": "ipad",
        "screen": 1480, "frame": 36, "radii": (50, 84), "center": 1610,
        "headline": (160, 210, 408), "buddy": (600, 427), "buddy_at": (330, 340, 2505),
    },
}


def landscape(index, W, H):
    scale = H / 2868
    image = Image.new("RGB", (W, H), "#f4efe4")
    draw = ImageDraw.Draw(image)
    for layer, color in enumerate(
        ["#dfe9cc", "#a9c797", "#659b74", "#2e6b4b", "#183d2b"]
    ):

        def ridge(x, layer=layer):
            z = (index * W + x) / 480
            return scale * (
                940
                + layer * 346
                + 140 * math.sin(z + layer)
                + 74 * math.cos(1.7 * z + layer)
            )

        edge = [(x, ridge(x)) for x in range(0, W + 1, 4)]
        draw.polygon([(0, H), *edge, (W, H)], color)

    for k in range(W // 68):
        x = 48 + k * 68
        y = ridge(x) + 23
        height = 80 + 55 * math.sin(k * 17 + index)
        for n in range(3):
            base = y - n * height * 0.23
            half = 38 - n * 7
            draw.polygon(
                [(x - half, base), (x + half, base), (x, base - height * 0.72)], color
            )
    return image


def rounded(image, radius):
    mask = Image.new("L", image.size)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, image.width - 1, image.height - 1), radius, 255
    )
    image.putalpha(mask)
    return image


def place(canvas, layer, x, y):
    pos = (x - layer.width // 2, y - layer.height // 2)
    shadow = Image.new("L", canvas.size)
    shadow.paste(layer.getchannel("A"), (pos[0], pos[1] + 26))
    shadow = shadow.filter(ImageFilter.GaussianBlur(34)).point(lambda p: p * 0.35)
    canvas.paste("#10291f", (0, 0, *canvas.size), shadow)
    canvas.paste(layer, pos, layer)


def render(index, spec, folder):
    device = DEVICES[folder]
    W, H = device["size"]
    if folder != "ios":
        spec = {**spec, **spec[folder]}
    canvas = landscape(index, W, H)
    draw = ImageDraw.Draw(canvas)
    first, second = spec["headline"]
    size, first_y, second_y = device["headline"]
    for text, y, color in [(first, first_y, "#183d2b"), (second, second_y, "#2e6b4b")]:
        font = ImageFont.truetype(FONT, size)
        width = draw.textlength(text, font=font)
        if width > W - 110:
            font = font.font_variant(size=int(size * (W - 110) / width))
        draw.text((W // 2, y), text, font=font, anchor="mm", fill=color)

    path = HERE / folder / f"{index + 1:02}.png"
    source = Image.open(path).convert("RGB")
    low, high = device["ratio"]
    if not low < source.height / source.width < high:
        raise ValueError(f"{path}: {folder} portrait expected")
    screen = rounded(
        source.resize(
            (device["screen"], round(device["screen"] * source.height / source.width)),
            Image.Resampling.LANCZOS,
        ),
        device["radii"][0],
    )
    frame = device["frame"]
    phone = rounded(
        Image.new("RGB", (screen.width + 2 * frame, screen.height + 2 * frame), "#13251f"),
        device["radii"][1],
    )
    phone.paste(screen, (frame, frame), screen)
    place(
        canvas,
        phone.rotate(spec["angle"], expand=True, resample=Image.Resampling.BICUBIC),
        W // 2,
        device["center"],
    )

    detail = source
    if "detail" in spec:
        detail = Image.open(HERE / folder / spec["detail"]).convert("RGB")
    left, top, right, bottom = spec["crop"]
    if not (0 <= left < right <= detail.width and 0 <= top < bottom <= detail.height):
        raise ValueError(f"{path}: crop outside screenshot")
    width, y = spec["card"]
    height = round(width * (bottom - top) / (right - left))
    if not 0 < width <= W or height / 2 > min(y, H - y):
        raise ValueError(f"{path}: card outside canvas")
    card = detail.crop(spec["crop"]).resize((width, height), Image.Resampling.LANCZOS)
    place(canvas, rounded(card, spec.get("radius", 54)), W // 2, y)

    bear = Image.open(BUDDY / spec["buddy"]).convert("RGBA")
    bear.thumbnail(device["buddy"], Image.Resampling.LANCZOS)
    right_gap, left_gap, y = device["buddy_at"]
    # The first iPad map shows shops in its lower left corner; the bear covers them.
    on_right = index % 2 == (0 if folder == "ios" else 1)
    place(canvas, bear, W - right_gap if on_right else left_gap, y)
    return canvas


if __name__ == "__main__":
    specs = json.loads((HERE / "layout.json").read_text(encoding="utf-8"))
    for folder, device in DEVICES.items():
        output = HERE / "de-DE" / device["output"]
        output.mkdir(exist_ok=True)
        for i, spec in enumerate(specs):
            render(i, spec, folder).save(output / f"{i + 1:02}.png")
