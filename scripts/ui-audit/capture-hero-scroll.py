"""Capture hero scroll-collapse evidence on the locally served web build (guest view).

Serve an export first (see README.md), then run:
  python scripts/ui-audit/capture-hero-scroll.py
Writes PNGs plus checks.json into docs/screenshots/hero-scroll-collapse/.
"""
import asyncio
import json
import re
import sys
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/screenshots/hero-scroll-collapse"
OUT.mkdir(parents=True, exist_ok=True)
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8083/app/rnweb"


async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            viewport={"width": 390, "height": 844}, reduced_motion="reduce"
        )
        await context.route("**/app.harzer-wander-buddy.de/**", lambda r: r.abort())
        page = await context.new_page()
        errors: list[str] = []
        checks: list[dict] = []
        page.on(
            "pageerror",
            lambda e: errors.append(re.sub(r"https?://\S+", "<url>", str(e))),
        )

        async def shot(name: str) -> None:
            await page.evaluate("document.fonts.ready")
            await page.wait_for_timeout(500)
            await page.screenshot(path=str(OUT / f"{name}.png"))

        async def hero_height() -> float | None:
            box = await page.get_by_test_id("stamp-hero-collapse").bounding_box()
            return box["height"] if box else None

        await page.goto(BASE + "/", wait_until="networkidle")
        welcome = page.get_by_role("button", name="Ohne Konto stöbern")
        if await welcome.count():
            await welcome.first.click()
        await page.get_by_test_id("stamp-progress-hero").wait_for()
        await shot("01-hero-sichtbar")
        initial = await hero_height()
        checks.append({"state": "initial", "heroHeight": initial})

        await page.mouse.move(195, 600)
        await page.mouse.wheel(0, 900)
        await page.wait_for_timeout(700)
        await shot("02-hero-ausgeblendet")
        scrolled_down = await hero_height()
        checks.append({"state": "scrolled-down", "heroHeight": scrolled_down})

        await page.mouse.wheel(0, -500)
        await page.wait_for_timeout(700)
        await shot("03-hero-zurueck")
        scrolled_up = await hero_height()
        checks.append({"state": "scrolled-up", "heroHeight": scrolled_up})

        (OUT / "checks.json").write_text(
            json.dumps({"checks": checks, "pageErrors": errors}, indent=2)
        )
        print(json.dumps({"checks": checks, "pageErrors": errors}, indent=2))
        assert initial and initial > 100, "Hero should be visible initially"
        assert scrolled_down is not None and scrolled_down < 10, (
            "Hero should collapse when scrolling down"
        )
        assert scrolled_up and scrolled_up > 100, "Hero should return when scrolling up"
        assert not errors, f"Page errors: {errors}"
        await browser.close()


asyncio.run(main())