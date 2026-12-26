const { parse } = require("parse5");
const { createHash } = require("node:crypto");
const SOURCE_URL = "https://www.harzer-wandernadel.de/defektmeldungen/";
const { canonicalCatalogKey, isSpecialStamp } = require('./special-stamp-identity');
const specialCatalogue = require('../catalogue/special-stamps.json');

function normalize(text) {
  return text
    .normalize("NFKC")
    .replace(/[\u00ad\u200b]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
function nameKey(text) {
  return normalize(text)
    .toLocaleLowerCase("de")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
// Walk in document order without recursion, skipping navigation and form content.
function* descendants(root) {
  const stack = [...(root.childNodes || [])].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (/^(script|style|nav|footer|form)$/.test(node.tagName)) continue;
    yield node;
    for (let i = (node.childNodes?.length || 0) - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
}

function parseOfficialNotices(html, stamps) {
  let active = false;
  let foundHeading = false;
  let sectionKind = "defect";
  let specialSection = false;
  const entries = [];
  for (const element of descendants(parse(html))) {
    if (!/^(h[1-4]|li|p)$/.test(element.tagName)) continue;
    const children = [...descendants(element)];
    const text = normalize(children.map(node => node.nodeName === "#text" ? node.value : "").join(""));
    if (
      /^h[1-4]$/.test(element.tagName) &&
      /^Aktuell gemeldete Defekte$/i.test(text)
    ) {
      active = foundHeading = true;
      continue;
    }
    if (/^Defekt melden$/i.test(text) || /^Auf dieser Seite/.test(text))
      active = false;
    if (/^h[1-4]$/.test(element.tagName)) {
      if (/^Sonderstempelstellen$/i.test(text)) specialSection = true;
      if (/^Numerische Stempelstellen$/i.test(text) || /Weitere wichtige Informationen/i.test(text)) specialSection = false;
    }
    if (
      /^h[1-4]$/.test(element.tagName) &&
      /Weitere wichtige Informationen/i.test(text)
    )
      sectionKind = "info";
    if (
      !active ||
      element.tagName !== "li" ||
      children.some(node => node.tagName === "li") ||
      !text
    )
      continue;
    if (text.length > 2000)
      throw new Error("Quelleneintrag ist unerwartet lang.");
    if (children.some(node => node.tagName === "a" &&
      node.attrs.some(attr => attr.name === "href" && attr.value.startsWith("#")))) continue;
    const numbers = [
      ...new Set(
        [
          ...text.matchAll(
            /\b(?:HWN|Stempelstelle(?:\s+Nummer)?)\s+(\d{1,3})\b/gi,
          ),
        ].map((match) => Number(match[1])),
      ),
    ];
    const candidates =
      numbers.length > 1
        ? []
        : numbers.length === 1
          ? stamps.filter(
              (s) =>
                !specialSection && !/\b(?:Sonderstempel|Jubiläumstempel)/i.test(text) &&
                !isSpecialStamp(s) &&
                /^\d+$/.test(s.number || "") && Number(s.number) === numbers[0],
            )
          : stamps.filter((s) => {
              const special = specialCatalogue.stamps.find((entry) => entry.catalogKey === canonicalCatalogKey(s.catalogKey));
              // Unresolved identities never become a match just because their label is identical.
              if (special?.identityStatus === 'unverified') return false;
              if (specialSection && !isSpecialStamp(s)) return false;
              return nameKey(s.name) === nameKey(text) ||
                (isSpecialStamp(s) && special?.noticeAliases.some(alias => normalize(alias) === text));
            });
    const kind = /sperr|nicht (?:zu )?erreich|entfällt|gesperrt|gefahr/i.test(
      text,
    )
      ? "closure"
      : /versetzt|zutritt|standort/i.test(text)
        ? "info"
        : sectionKind;
    const sourceKey = createHash("sha256").update(text).digest("hex");
    if (!entries.some((e) => e.sourceKey === sourceKey))
      entries.push({
        sourceKey,
        kind,
        message: text,
        stamp_ID: candidates.length === 1 ? candidates[0].ID : null,
        stampName: candidates.length === 1 ? candidates[0].name : null,
      });
  }
  // A redesign, challenge page or empty result must never clear existing warnings.
  if (!foundHeading || !entries.length)
    throw new Error(
      "Quellenseite nicht sicher erkannt; bestehende Hinweise bleiben erhalten.",
    );
  return entries;
}
module.exports = { SOURCE_URL, parseOfficialNotices };
