"""Render the German listing from unmodified iPhone captures on macOS."""

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
BUDDY = HERE.parents[1] / "app/assets/images/buddy"
FONT = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
W, H = 1320, 2868


def landscape(index):
    image = Image.new("RGB", (W, H), "#f4efe4")
    draw = ImageDraw.Draw(image)
    for layer, color in enumerate(
        ["#dfe9cc", "#a9c797", "#659b74", "#2e6b4b", "#183d2b"]
    ):

        def ridge(x, layer=layer):
            z = (index * W + x) / 480
            return (
                940
                + layer * 346
                + 140 * math.sin(z + layer)
                + 74 * math.cos(1.7 * z + layer)
            )

        edge = [(x, ridge(x)) for x in range(0, W + 1, 4)]
        draw.polygon([(0, H), *edge, (W, H)], color)

    for k in range(19):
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
    canvas.paste("#10291f", (0, 0, W, H), shadow)
    canvas.paste(layer, pos, layer)


def render(index, spec):
    canvas = landscape(index)
    draw = ImageDraw.Draw(canvas)
    first, second = spec["headline"]
    for text, y, color in [(first, 225, "#183d2b"), (second, 399, "#2e6b4b")]:
        font = ImageFont.truetype(FONT, 140)
        width = draw.textlength(text, font=font)
        if width > 1210:
            font = font.font_variant(size=int(140 * 1210 / width))
        draw.text((W // 2, y), text, font=font, anchor="mm", fill=color)

    path = HERE / "ios" / f"{index + 1:02}.png"
    source = Image.open(path).convert("RGB")
    if not 2.1 < source.height / source.width < 2.2:
        raise ValueError(f"{path}: iPhone portrait expected")
    screen = rounded(
        source.resize(
            (926, round(926 * source.height / source.width)), Image.Resampling.LANCZOS
        ),
        78,
    )
    phone = rounded(
        Image.new("RGB", (screen.width + 54, screen.height + 54), "#13251f"), 100
    )
    phone.paste(screen, (27, 27), screen)
    place(
        canvas,
        phone.rotate(spec["angle"], expand=True, resample=Image.Resampling.BICUBIC),
        W // 2,
        1670,
    )

    detail = source
    if "detail" in spec:
        detail = Image.open(HERE / "ios" / spec["detail"]).convert("RGB")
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
    bear.thumbnail((520, 370), Image.Resampling.LANCZOS)
    place(canvas, bear, 1057 if index % 2 == 0 else 282, 2650)
    return canvas


if __name__ == "__main__":
    specs = json.loads((HERE / "layout.json").read_text(encoding="utf-8"))
    output = HERE / "de-DE"
    output.mkdir(exist_ok=True)
    for i, spec in enumerate(specs):
        render(i, spec).save(output / f"{i + 1:02}.png")
