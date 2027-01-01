import contextlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from scripts import clip_catalog as catalog


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-n", *args], check=True)


class CatalogTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(contextlib.chdir(tmp.name))
        catalog.SOURCE.mkdir()

    def test_roundtrip(self):
        ffmpeg("-f", "lavfi", "-i", "testsrc2=s=160x90:r=10:d=1", "-f", "lavfi", "-i",
               "sine=d=1", "-metadata", "creation_time=2020-01-02T00:00:00Z",
               "-metadata", "comment=PRIVATE", "base.mp4")
        clip = catalog.SOURCE / "A" / "Grün & <x>.mp4"
        clip.parent.mkdir()
        ffmpeg("-display_rotation", "90", "-i", "base.mp4", "-metadata", "creation_time=2020-01-02T00:00:00Z",
               "-metadata", "comment=PRIVATE", "-c", "copy", clip)
        other = catalog.SOURCE / "B" / clip.name
        other.parent.mkdir()
        shutil.copyfile(clip, other)
        sidecar = Path(str(other) + ".supplemental-metadata.json")
        sidecar.write_text("{}")
        ffmpeg("-f", "lavfi", "-i", "color=s=32x32", "-frames:v", "1", "eingang/p.jpg")
        rows = catalog.scan()
        first, second, photo = rows
        self.assertEqual(photo["typ"], "Foto")
        self.assertEqual(first["auflösung"], "90×160")
        self.assertEqual(first["format"], "Hoch")
        self.assertEqual(first["fps"], 10)
        self.assertTrue(first["ton"])
        self.assertTrue(first["datum"].startswith("2020"))
        self.assertEqual(second["duplikat_von"], str(clip))
        self.assertNotIn(b"PRIVATE", (catalog.OUT / first["vorschau"]).read_bytes())
        first["beschreibung"] = '</article><script>alert("x")</script>'
        (catalog.OUT / "katalog.csv").write_text("alte Daten")
        catalog.export(rows)
        self.assertEqual(next(catalog.OUT.glob("export-*/katalog.csv")).read_text(), "alte Daten")
        page = (catalog.OUT / "uebersicht.html").read_text()
        self.assertNotIn("<script>alert", page)
        self.assertIn("Grün &amp; &lt;x&gt;", page)
        catalog.transfer(False, False)
        self.assertFalse(catalog.LOG.exists())
        catalog.transfer(False, True)
        target = catalog.OUT / "Sonstiges" / "Grün & <x> (2).mp4"
        self.assertEqual(catalog.digest(target), second["sha256"])
        self.assertTrue(Path(str(target) + ".supplemental-metadata.json").exists())
        other.write_text("Konflikt")
        with self.assertRaises(ValueError):
            catalog.transfer(True, True)
        self.assertFalse(clip.exists())
        other.unlink()
        target.rename(other)  # interrupted undo
        catalog.transfer(True, False)
        self.assertFalse(clip.exists())
        catalog.transfer(True, True)
        self.assertTrue(sidecar.exists())
        self.assertEqual(catalog.digest(clip), first["sha256"])

    def test_no_overwrite_or_escape(self):
        a, b = Path("a"), Path("b")
        a.write_text("one")
        b.write_text("two")
        with self.assertRaises(OSError):
            catalog.rename_exclusive(a, b)
        self.assertEqual(b.read_text(), "two")
        catalog.OUT.mkdir()
        (catalog.OUT / "link").symlink_to(catalog.SOURCE.absolute())
        for path in ("sortiert/link/file", "sortiert/../file", "/file"):
            with self.assertRaises(ValueError):
                catalog.safe(Path(path), catalog.OUT)
