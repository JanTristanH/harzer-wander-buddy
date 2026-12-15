import type { Stampbox } from './api';

export function parseStampedUserIds(value: Stampbox['stampedUserIds']) {
  if (Array.isArray(value)) {
    return new Set(value.map((id) => id.trim()).filter(Boolean));
  }

  const normalized = value?.trim();
  if (!normalized) {
    return new Set<string>();
  }

  if (normalized.startsWith('[')) {
    try {
      const parsed = JSON.parse(normalized);
      if (Array.isArray(parsed)) {
        return new Set(
          parsed
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter(Boolean)
        );
      }
    } catch {
      // Some service versions return a comma-separated value instead of JSON.
    }
  }

  return new Set(normalized.split(',').map((id) => id.trim()).filter(Boolean));
}
