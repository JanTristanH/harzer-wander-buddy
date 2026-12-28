// Keep in sync with backend/hwb/srv/version-range.js.
type Version = [number, number, number];
type Constraint = { op: '<' | '<=' | '>' | '>=' | '='; version: Version };

export const MAX_VERSION_RANGE_LENGTH = 200;
const versionPattern =
  /^v?(0|[1-9]\d{0,8})(?:\.(0|[1-9]\d{0,8}|[xX*]))?(?:\.(0|[1-9]\d{0,8}|[xX*]))?$/;
const wildcard = /^[xX*]$/;

function parsePartial(value: string): number[] | null {
  const match = versionPattern.exec(value);
  if (!match) return null;
  const parts = [match[1], match[2], match[3]].filter((part): part is string => part !== undefined);
  const numbers: number[] = [];
  for (const part of parts) {
    if (wildcard.test(part)) break;
    numbers.push(Number(part));
  }
  // "1.x.3" is ambiguous.
  if (parts.slice(numbers.length).some(part => !wildcard.test(part))) return null;
  return numbers;
}

function pad(parts: number[]): Version {
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function bump(parts: number[]): Version {
  // Exclusive upper bound for a partial version, e.g. 1.2 -> 1.3.0.
  return parts.length === 1 ? [parts[0] + 1, 0, 0] : [parts[0], parts[1] + 1, 0];
}

function partialRange(parts: number[]): Constraint[] {
  if (parts.length === 3) return [{ op: '=', version: pad(parts) }];
  return [{ op: '>=', version: pad(parts) }, { op: '<', version: bump(parts) }];
}

function parseAlternative(text: string): Constraint[] | null {
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  if (hyphen) {
    const lower = parsePartial(hyphen[1]);
    const upper = parsePartial(hyphen[2]);
    if (!lower?.length || !upper?.length) return null;
    return [
      { op: '>=', version: pad(lower) },
      upper.length === 3 ? { op: '<=', version: pad(upper) } : { op: '<', version: bump(upper) },
    ];
  }

  const constraints: Constraint[] = [];
  for (const token of text.replace(/(<=|>=|<|>|=)\s+/g, '$1').split(/\s+/)) {
    const match = /^(<=|>=|<|>|=)?(.+)$/.exec(token);
    const parts = match && parsePartial(match[2]);
    if (!match || !parts?.length) return null;
    const op = match[1] as Constraint['op'] | undefined;
    if (!op || op === '=') constraints.push(...partialRange(parts));
    // A partial bound covers the whole release line, including its patches.
    else if (parts.length < 3 && op === '<=') constraints.push({ op: '<', version: bump(parts) });
    else if (parts.length < 3 && op === '>') constraints.push({ op: '>=', version: bump(parts) });
    else constraints.push({ op, version: pad(parts) });
  }
  return constraints;
}

/**
 * Parses "1.4.2", "1.4", "<1.10.0", ">=1.2.0 <1.5.0", "1.2.0 - 1.4.5" and
 * alternatives joined by "||" or ",". Empty input matches every version.
 */
export function parseVersionRange(input: string | null | undefined): Constraint[][] | null {
  const text = (input ?? '').trim();
  if (!text) return [];
  if (text.length > MAX_VERSION_RANGE_LENGTH) return null;
  const parsed: Constraint[][] = [];
  for (const alternative of text.split(/\s*(?:\|\||,)\s*/)) {
    const constraints = alternative ? parseAlternative(alternative) : null;
    if (!constraints) return null;
    parsed.push(constraints);
  }
  return parsed;
}

function compare(left: Version, right: Version) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

function satisfies(version: Version, { op, version: bound }: Constraint) {
  const result = compare(version, bound);
  switch (op) {
    case '<': return result < 0;
    case '<=': return result <= 0;
    case '>': return result > 0;
    case '>=': return result >= 0;
    default: return result === 0;
  }
}

function parseInstalledVersion(value: string | null | undefined): Version | null {
  const match = /^(\d{1,9})(?:\.(\d{1,9}))?(?:\.(\d{1,9}))?/.exec((value ?? '').trim());
  return match ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)] : null;
}

export function isValidVersionRange(input: string | null | undefined) {
  return parseVersionRange(input) !== null;
}

export function matchesVersionRange(range: string | null | undefined, installedVersion: string | null | undefined) {
  const parsed = parseVersionRange(range);
  if (parsed === null) return false;
  if (parsed.length === 0) return true;
  const version = parseInstalledVersion(installedVersion);
  return !!version && parsed.some(constraints => constraints.every(constraint => satisfies(version, constraint)));
}
