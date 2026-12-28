// Keep in sync with app/lib/version-range.ts.
const MAX_RANGE_LENGTH = 200;
const versionPattern =
  /^v?(0|[1-9]\d{0,8})(?:\.(0|[1-9]\d{0,8}|[xX*]))?(?:\.(0|[1-9]\d{0,8}|[xX*]))?$/;
const wildcard = /^[xX*]$/;

function parsePartial(value) {
  const match = versionPattern.exec(value);
  if (!match) return null;
  const parts = [match[1], match[2], match[3]].filter(part => part !== undefined);
  const numbers = [];
  for (const part of parts) {
    if (wildcard.test(part)) break;
    numbers.push(Number(part));
  }
  // "1.x.3" is ambiguous.
  if (parts.slice(numbers.length).some(part => !wildcard.test(part))) return null;
  return numbers;
}

function pad(parts) {
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function bump(parts) {
  // Exclusive upper bound for a partial version, e.g. 1.2 -> 1.3.0.
  return parts.length === 1 ? [parts[0] + 1, 0, 0] : [parts[0], parts[1] + 1, 0];
}

function partialRange(parts) {
  if (parts.length === 3) return [{ op: '=', version: parts }];
  return [{ op: '>=', version: pad(parts) }, { op: '<', version: bump(parts) }];
}

function parseAlternative(text) {
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  if (hyphen) {
    const lower = parsePartial(hyphen[1]);
    const upper = parsePartial(hyphen[2]);
    if (!lower?.length || !upper?.length) return null;
    return [
      { op: '>=', version: pad(lower) },
      upper.length === 3 ? { op: '<=', version: upper } : { op: '<', version: bump(upper) },
    ];
  }

  const tokens = text.replace(/(<=|>=|<|>|=)\s+/g, '$1').split(/\s+/);
  const constraints = [];
  for (const token of tokens) {
    const match = /^(<=|>=|<|>|=)?(.+)$/.exec(token);
    const parts = match && parsePartial(match[2]);
    if (!parts?.length) return null;
    const op = match[1];
    if (!op || op === '=') constraints.push(...partialRange(parts));
    // A partial bound covers the whole release line, including its patches.
    else if (parts.length < 3 && op === '<=') constraints.push({ op: '<', version: bump(parts) });
    else if (parts.length < 3 && op === '>') constraints.push({ op: '>=', version: bump(parts) });
    else constraints.push({ op, version: pad(parts) });
  }
  return constraints;
}

/**
 * Parses a version range such as "1.4.2", "1.4", "<1.10.0", ">=1.2.0 <1.5.0",
 * "1.2.0 - 1.4.5" or alternatives joined by "||" or ",". An empty range matches
 * every version. Returns null for invalid input.
 */
function parseVersionRange(input) {
  const text = (input ?? '').trim();
  if (!text) return [];
  if (text.length > MAX_RANGE_LENGTH) return null;
  const parsed = [];
  for (const alternative of text.split(/\s*(?:\|\||,)\s*/)) {
    const constraints = alternative ? parseAlternative(alternative) : null;
    if (!constraints) return null;
    parsed.push(constraints);
  }
  return parsed;
}

function compare(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

function satisfies(version, { op, version: bound }) {
  const result = compare(version, bound);
  switch (op) {
    case '<': return result < 0;
    case '<=': return result <= 0;
    case '>': return result > 0;
    case '>=': return result >= 0;
    default: return result === 0;
  }
}

function parseInstalledVersion(value) {
  const match = /^(\d{1,9})(?:\.(\d{1,9}))?(?:\.(\d{1,9}))?/.exec((value ?? '').trim());
  return match ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)] : null;
}

function matchesVersionRange(range, installedVersion) {
  const parsed = parseVersionRange(range);
  if (parsed === null) return false;
  if (parsed.length === 0) return true;
  const version = parseInstalledVersion(installedVersion);
  if (!version) return false;
  return parsed.some(constraints => constraints.every(constraint => satisfies(version, constraint)));
}

module.exports = { MAX_RANGE_LENGTH, parseVersionRange, matchesVersionRange };
