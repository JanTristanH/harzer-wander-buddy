#!/usr/bin/env python3
"""Python 3.11+, ffmpeg/ffprobe. Run in a private working directory on macOS/Linux.

Put originals in eingang/. Run scan once, edit sortiert/katalog.json (motiv and
annotations only), then export. move and undo only simulate unless given --apply.
Keep the directory private and idle during operations. The immutable journal
supports undo after interruption. Export keeps earlier CSV and HTML files in separate backup directories.
"""
import argparse
import csv
import ctypes
from fractions import Fraction
import hashlib
from html import escape
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unicodedata
from urllib.parse import quote

SOURCE = Path("eingang")
OUT = Path("sortiert")
CAT = OUT / "katalog.json"
LOG = OUT / "verschiebungen.json"
PHOTOS = ".jpg .jpeg .png .heic .heif .webp .avif .tif .tiff .bmp".split()
VIDEOS = ".mp4 .mov .m4v .mkv .webm .avi .mts .m2ts .3gp .mpg .mpeg".split()


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def save(path, data):
    with path.open("x", encoding="utf8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())


def inspect(path, sheet):
    photo = path.suffix.lower() in PHOTOS
    info = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", path]))
    streams = info["streams"]
    v = next(s for s in streams if s["codec_type"] == "video" and not s["disposition"]["attached_pic"])
    tags = {**v.get("tags", {}), **info["format"].get("tags", {})}
    date = next((tags[k] for k in ("com.apple.quicktime.creationdate", "creation_time",
                                   "DateTimeOriginal") if k in tags), "")
    w, h = v["width"], v["height"]
    rotation = next((d["rotation"] for d in v.get("side_data_list", []) if "rotation" in d),
                    int(tags.get("rotate", 0)))
    if rotation % 180:
        w, h = h, w
    duration = 0 if photo else float(v.get("duration") or info["format"]["duration"])
    rate = v["avg_frame_rate"]
    if photo and sys.platform == "darwin":
        props = subprocess.check_output(["sips", "-g", "creation", "-g", "orientation", path],
                                        text=True)
        for line in props.splitlines()[1:]:
            key, _, value = line.strip().partition(": ")
            if key == "creation" and value != "<nil>":
                date = value
            if key == "orientation" and value in ("5", "6", "7", "8") and not rotation:
                w, h = h, w
    filters = "scale=320:240:force_original_aspect_ratio=decrease,pad=320:240:(ow-iw)/2:(oh-ih)/2"
    if not photo:
        filters = f"fps={6/duration}:round=up," + filters + ",tile=3x2"
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-i", path, "-map", "0:V:0",
                    "-vf", filters, "-frames:v", "1", "-map_metadata", "-1", "-bitexact",
                    "-pix_fmt", "rgb24", "-update", "1", sheet], check=True)
    if not sheet.is_file():
        raise ValueError(f"Keine Vorschau für {path}")
    # Discard ancillary PNG chunks (including profiles, comments and EXIF).
    data = sheet.read_bytes()
    clean = bytearray(data[:8])
    pos = 8
    while pos < len(data):
        end = pos + 12 + int.from_bytes(data[pos:pos+4], "big")
        if data[pos+4:pos+8] in (b"IHDR", b"IDAT", b"IEND"):
            clean.extend(data[pos:end])
        pos = end
    sheet.write_bytes(clean)
    return dict(typ="Foto" if photo else "Video", datum=date, sekunden=duration,
                auflösung=f"{w}×{h}", format="Hoch" if h > w else "Quer" if w > h else "Quadrat",
                fps="" if photo or rate == "0/0" else round(float(Fraction(rate)), 3),
                ton=any(s["codec_type"] == "audio" for s in streams))


def scan():
    if not SOURCE.is_dir() or SOURCE.is_symlink():
        raise ValueError(SOURCE)
    OUT.mkdir()
    (OUT / "vorschau").mkdir()
    files = sorted(p for p in SOURCE.rglob("*") if p.is_file() and not p.is_symlink())
    rows, seen = [], {}
    for p in files:
        if p.suffix.lower() not in PHOTOS + VIDEOS or p.name.startswith("._"):
            continue
        sha = digest(p)
        preview = f"vorschau/{sha}.png"
        if sha in seen:
            technical, duplicate = seen[sha]
        else:
            technical, duplicate = inspect(p, OUT / preview), ""
            seen[sha] = technical, str(p)
        rows.append(dict(quelle=str(p), sha256=sha, duplikat_von=duplicate, vorschau=preview,
                         **technical, motiv="Sonstiges", beschreibung="", schlagwörter=[],
                         licht="", stimmung="", jahreszeit="", kamera="", qualität="",
                         beste_stelle="", reel_einstieg="", prüfhinweise=[], begleitdateien=[]))
    for p in files:
        if p.suffix.lower() not in (".json", ".aae", ".xmp", ".thm", ".srt"):
            continue
        candidates = [r for r in rows if Path(r["quelle"]).parent == p.parent]
        matches = [r for r in candidates if p.name.startswith(Path(r["quelle"]).name + ".")]
        matches = matches or [r for r in candidates if Path(r["quelle"]).stem == p.stem]
        if len(matches) == 1:
            matches[0]["begleitdateien"].append(dict(quelle=str(p), sha256=digest(p)))
        else:
            print("Zuordnung prüfen:", p, file=sys.stderr)
    save(CAT, rows)
    return rows


def safe(path, root):
    if not path.is_relative_to(root) or ".." in path.parts or path == root:
        raise ValueError(path)
    if any(p.is_symlink() for p in [path, *path.parents]):
        raise ValueError(path)
    return path


def plan(rows):
    used = set()
    moves = []
    for row in rows:
        folder = row["motiv"]
        if not folder or Path(folder).name != folder or folder == "..":
            raise ValueError(folder)
        src = Path(row["quelle"])
        group = [row, *row["begleitdateien"]]
        for i in range(1, 100000):
            stem = src.stem + (f" ({i})" if i > 1 else "")
            targets = []
            for item in group:
                name = Path(item["quelle"]).name
                name = stem + name[len(src.stem):] if name.startswith(src.stem) else stem + "." + name
                targets.append(safe(OUT / folder / name, OUT))
            keys = {unicodedata.normalize("NFC", str(p)).casefold() for p in targets}
            if len(keys) != len(group):
                raise ValueError(targets)
            if not used.intersection(keys) and not any(p.exists() for p in targets):
                used.update(keys)
                break
        else:
            raise ValueError(src)
        moves.extend([item["quelle"], str(dst), item["sha256"]] for item, dst in zip(group, targets))
    return moves


def rename_exclusive(src, dst):
    libc = ctypes.CDLL(None, use_errno=True)
    a, b = os.fsencode(src), os.fsencode(dst)
    if sys.platform == "darwin":
        result = libc.renamex_np(a, b, 4)  # RENAME_EXCL
    else:
        result = libc.renameat2(-100, a, -100, b, 1)  # AT_FDCWD, RENAME_NOREPLACE
    if result:
        raise OSError(ctypes.get_errno(), str(dst))


def transfer(undo, apply):
    moves = json.loads(LOG.read_text(encoding="utf8")) if undo else plan(json.loads(CAT.read_text(encoding="utf8")))
    pending = []
    for a, b, sha in moves:
        src, dst = safe(Path(a), SOURCE), safe(Path(b), OUT)
        if undo:
            if not dst.exists() and src.is_file() and digest(src) == sha:
                continue
            src, dst = dst, src
        if dst.exists() or not src.is_file() or digest(src) != sha:
            raise ValueError(f"Konflikt: {src} → {dst}")
        pending.append((src, dst))
    if len({src for src, _ in pending}) != len(pending):
        raise ValueError("Doppelte Quelle")
    if apply and not undo:
        save(LOG, moves)
    for src, dst in pending:
        print(src, "→", dst)
        if apply:
            dst.parent.mkdir(parents=True, exist_ok=True)
            rename_exclusive(src, dst)
    print(len(pending), "Dateien", "verschoben" if apply else "im Probelauf")


def export(rows):
    if not rows:
        raise ValueError("Keine Medien")
    destinations = {a: b for a, b, _ in json.loads(LOG.read_text(encoding="utf8"))} if LOG.exists() else {}
    cards = []
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        csv_path = Path(tmp) / "katalog.csv"
        with csv_path.open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f, delimiter=";")
            writer.writerow(["datei", *rows[0], "freigabe"])
            for row in rows:
                status = "Vor Veröffentlichung prüfen" if row["prüfhinweise"] else "Ohne Hinweis"
                path = safe(Path(row["quelle"]), SOURCE)
                if str(path) in destinations:
                    dest = safe(Path(destinations[str(path)]), OUT)
                    if dest.exists():
                        path = dest
                values = [str(path), *[row[k] for k in rows[0]], status]
                fields = [json.dumps(v, ensure_ascii=False) if isinstance(v, list) else str(v)
                          for v in values]
                writer.writerow(["'" + s if s.lstrip().startswith(("=", "+", "-", "@")) else s
                                 for s in fields])
                display = dict(row, ton="vorhanden" if row["ton"] else "nicht vorhanden")
                details = " · ".join(f"{k.capitalize()}: {', '.join(v) if isinstance(v, list) else v}"
                                     for k, v in display.items()
                                     if v != "" and v != [] and k not in
                                     ("beschreibung", "vorschau", "sha256", "begleitdateien"))
                preview = safe(OUT / row["vorschau"], OUT)
                cards.append(f"""<article data-motiv="{escape(row['motiv'])}"
 data-format="{escape(row['format'])}" data-typ="{escape(row['typ'])}" data-status="{status}">
<img loading="lazy" alt="" src="{quote(str(preview.relative_to(OUT)))}">
<h2><a href="{quote(os.path.relpath(path.absolute(), OUT))}">{escape(path.name)}</a></h2>
<strong>{status}</strong><p>{escape(row['beschreibung'])}</p>{escape(details)}</article>""")
        page = Path(tmp) / "uebersicht.html"
        page.write_text(r"""<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Medienkatalog</title><style>
body{background:#f7f5ef;color:#224535;font:16px/1.5 system-ui;margin:4%}
h1,h2{font-family:Georgia,serif}a{color:inherit}input,select,article{background:white;
border:1px solid #dedacc;border-radius:14px;padding:12px;color:inherit;font:inherit}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(410px,100%),1fr));gap:20px}
article{overflow-wrap:anywhere;font-size:14px}img{width:100%;border-radius:8px}
strong{color:#985121}p{font-size:16px}</style>
<h1>Medienkatalog</h1><nav><input type="search" placeholder="Suchen …"></nav>
<p id="count"></p><main>""" + "".join(cards) + r"""</main><script>
const cards = [...document.querySelectorAll('article')], nav = document.querySelector('nav');
const filters = ['motiv','format','typ','status'].map(key => {
  const select = document.createElement('select');
  select.add(new Option(key[0].toUpperCase()+key.slice(1)+' · alle',''));
  for(const value of [...new Set(cards.map(c=>c.dataset[key]))].sort())
    select.add(new Option(value,value));
  nav.append(select);
  return [key,select];
});
const normalize = s => s.normalize().toLowerCase();
function update(){
  const words = normalize(nav.querySelector('input').value).split(/\s+/);
  for(const c of cards){
    const text = normalize(c.textContent);
    c.hidden = words.some(w=>!text.includes(w)) ||
      filters.some(([k,s])=>s.value && s.value!==c.dataset[k]);
  }
  document.querySelector('#count').textContent = cards.filter(c=>!c.hidden).length+' von '+cards.length;
}
nav.oninput = update;
update();
</script></html>""", encoding="utf8")
        backup = None
        for file in (csv_path, page):
            target = OUT / file.name
            if target.is_file():
                if backup is None:
                    backup = Path(tempfile.mkdtemp(prefix="export-", dir=OUT))
                rename_exclusive(target, backup / file.name)
            rename_exclusive(file, target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["scan", "export", "move", "undo"])
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if OUT.is_symlink():
        parser.error(str(OUT))
    if args.command in ("move", "undo"):
        transfer(args.command == "undo", args.apply)
        if args.apply:
            export(json.loads(CAT.read_text(encoding="utf8")))
    else:
        export(scan() if args.command == "scan" else json.loads(CAT.read_text(encoding="utf8")))
