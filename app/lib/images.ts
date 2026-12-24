import { Platform } from 'react-native';

import { appConfig } from '@/lib/config';
import { isStaticWebsite } from '@/lib/static-website';

function normalizeBaseUrl(url: string) {
  return url.replace(/\/$/, '');
}

function resolveImageUri(uri: string) {
  const trimmedUri = uri.trim();
  if (!trimmedUri) {
    return trimmedUri;
  }

  if (isStaticWebsite || /^(https?:|file:|data:|blob:|content:|asset:)/i.test(trimmedUri)) {
    return trimmedUri;
  }

  const backendBase = normalizeBaseUrl(appConfig.backendUrl);
  if (!backendBase) {
    return trimmedUri;
  }

  if (trimmedUri.startsWith('/')) {
    return `${backendBase}${trimmedUri}`;
  }

  return `${backendBase}/${trimmedUri}`;
}

function isBackendImageUri(uri: string) {
  const backendBase = normalizeBaseUrl(appConfig.backendUrl);
  if (!backendBase) {
    return false;
  }

  return uri.startsWith(`${backendBase}/`) || uri === backendBase;
}

const NATIVE_ATTACHMENT_IMAGE_ACCEPT_HEADER = 'image/avif,image/webp,*/*';

function getAttachmentImageAcceptHeader() {
  // On web, expo-image fetches authenticated images via fetch() without format
  // fallback; avoid advertising AVIF unconditionally to browsers that cannot decode it.
  if (Platform.OS === 'web') {
    return undefined;
  }

  return NATIVE_ATTACHMENT_IMAGE_ACCEPT_HEADER;
}

function isAttachmentContentPath(pathname: string) {
  return /^\/odata\/v[24]\/api\/Attachments(?:\/[^/]+|\([^)]+\))\/content$/i.test(pathname);
}

function isBackendAttachmentUri(uri: string) {
  if (!isBackendImageUri(uri)) {
    return false;
  }

  try {
    const parsed = new URL(uri);
    return isAttachmentContentPath(parsed.pathname);
  } catch {
    return false;
  }
}

function appendAttachmentWidth(uri: string, width?: number) {
  if (!width || !Number.isFinite(width) || width <= 0) {
    return uri;
  }

  if (!isBackendImageUri(uri)) {
    return uri;
  }

  try {
    const parsed = new URL(uri);
    if (!isAttachmentContentPath(parsed.pathname)) {
      return uri;
    }

    parsed.searchParams.set('w', String(Math.round(width)));
    return parsed.toString();
  } catch {
    return uri;
  }
}

function rebaseLegacyAttachmentUri(uri: string) {
  const backendBase = normalizeBaseUrl(appConfig.backendUrl);
  if (!backendBase) {
    return uri;
  }

  try {
    const parsed = new URL(uri);
    if (!/^https?:$/i.test(parsed.protocol)) {
      return uri;
    }

    if (!isAttachmentContentPath(parsed.pathname)) {
      return uri;
    }

    const backend = new URL(backendBase);
    return `${backend.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return uri;
  }
}

const WEBSITE_STAMPBOX_ORIGIN = 'https://www.harzer-wander-buddy.de';
const WEBSITE_STAMPBOX_HOSTNAME = 'www.harzer-wander-buddy.de';
const WEBSITE_STAMPBOX_PATH_PREFIX = '/assets/images/stampboxes/';
const WEBSITE_STAMPBOX_VARIANT_SEGMENT = 'w256/';
const WEBSITE_STAMPBOX_VARIANT_MAX_WIDTH = 256;
const WEBSITE_STAMPBOX_IMAGE_EXT = /\.(?:jpe?g|png|webp|avif|gif)$/i;

const failedImageVariants = new Set<string>();

export function markImageVariantFailed(uri: string) {
  if (uri) {
    failedImageVariants.add(uri);
  }
}

export function hasImageVariantFailed(uri: string) {
  return failedImageVariants.has(uri);
}

export function resetFailedImageVariants() {
  failedImageVariants.clear();
}

function isSafeStampboxRelativePath(relPath: string) {
  if (!relPath || /^w256\//i.test(relPath) || !WEBSITE_STAMPBOX_IMAGE_EXT.test(relPath)) {
    return false;
  }

  return !relPath.split('/').some((segment) => !segment || segment === '.' || segment === '..');
}

function buildWebsiteStampboxVariantUri(uri: string, width?: number) {
  if (!width || !Number.isFinite(width) || width <= 0 || width > WEBSITE_STAMPBOX_VARIANT_MAX_WIDTH) {
    return uri;
  }

  if (isStaticWebsite && uri.startsWith(WEBSITE_STAMPBOX_PATH_PREFIX)) {
    try {
      const parsed = new URL(uri, WEBSITE_STAMPBOX_ORIGIN);
      if (!parsed.pathname.startsWith(WEBSITE_STAMPBOX_PATH_PREFIX)) {
        return uri;
      }

      const relPath = parsed.pathname.slice(WEBSITE_STAMPBOX_PATH_PREFIX.length);
      if (!isSafeStampboxRelativePath(relPath)) {
        return uri;
      }

      const variantUri = `${WEBSITE_STAMPBOX_PATH_PREFIX}${WEBSITE_STAMPBOX_VARIANT_SEGMENT}${relPath}.webp${parsed.search}${parsed.hash}`;
      return failedImageVariants.has(variantUri) ? uri : variantUri;
    } catch {
      return uri;
    }
  }

  try {
    const parsed = new URL(uri);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname.toLowerCase() !== WEBSITE_STAMPBOX_HOSTNAME ||
      parsed.port ||
      parsed.username ||
      parsed.password ||
      !parsed.pathname.startsWith(WEBSITE_STAMPBOX_PATH_PREFIX)
    ) {
      return uri;
    }

    const relPath = parsed.pathname.slice(WEBSITE_STAMPBOX_PATH_PREFIX.length);
    if (!isSafeStampboxRelativePath(relPath)) {
      return uri;
    }

    const variantUri = `${WEBSITE_STAMPBOX_ORIGIN}${WEBSITE_STAMPBOX_PATH_PREFIX}${WEBSITE_STAMPBOX_VARIANT_SEGMENT}${relPath}.webp${parsed.search}${parsed.hash}`;
    return failedImageVariants.has(variantUri) ? uri : variantUri;
  } catch {
    return uri;
  }
}

export function getWebsiteStampboxOriginalUri(uri: string): string | null {
  const variantPrefix = `${WEBSITE_STAMPBOX_PATH_PREFIX}${WEBSITE_STAMPBOX_VARIANT_SEGMENT}`;

  if (uri.startsWith(variantPrefix)) {
    try {
      const parsed = new URL(uri, WEBSITE_STAMPBOX_ORIGIN);
      if (!parsed.pathname.startsWith(variantPrefix) || !parsed.pathname.toLowerCase().endsWith('.webp')) {
        return null;
      }

      const relPath = parsed.pathname.slice(variantPrefix.length, -'.webp'.length);
      if (!isSafeStampboxRelativePath(relPath)) {
        return null;
      }

      return `${WEBSITE_STAMPBOX_PATH_PREFIX}${relPath}${parsed.search}${parsed.hash}`;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(uri);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname.toLowerCase() !== WEBSITE_STAMPBOX_HOSTNAME ||
      parsed.port ||
      parsed.username ||
      parsed.password ||
      !parsed.pathname.startsWith(variantPrefix) ||
      !parsed.pathname.toLowerCase().endsWith('.webp')
    ) {
      return null;
    }

    const relPath = parsed.pathname.slice(variantPrefix.length, -'.webp'.length);
    if (!isSafeStampboxRelativePath(relPath)) {
      return null;
    }

    return `${WEBSITE_STAMPBOX_ORIGIN}${WEBSITE_STAMPBOX_PATH_PREFIX}${relPath}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function getFallbackImageSource(
  source: AuthenticatedImageSource | null | undefined
): Exclude<AuthenticatedImageSource, string> | null {
  if (!source || typeof source === 'string') {
    return null;
  }

  const originalUri = getWebsiteStampboxOriginalUri(source.uri);
  if (!originalUri) {
    return null;
  }

  return {
    ...source,
    uri: originalUri,
    cacheKey: originalUri,
  };
}

export type AuthenticatedImageSource =
  | string
  | {
      uri: string;
      cacheKey: string;
      headers?: Record<string, string>;
    };

export type AuthenticatedImageSourceOptions = {
  width?: number;
};

export function buildAuthenticatedImageSource(
  uri: string,
  accessToken?: string | null,
  options?: AuthenticatedImageSourceOptions
) {
  const rebasedUri = rebaseLegacyAttachmentUri(resolveImageUri(uri));
  if (!rebasedUri) {
    return '';
  }

  const resolvedUri = buildWebsiteStampboxVariantUri(
    appendAttachmentWidth(rebasedUri, options?.width),
    options?.width
  );
  const shouldUseAuthHeader = Boolean(accessToken && isBackendImageUri(resolvedUri));
  const cacheKey = resolvedUri;

  if (!shouldUseAuthHeader) {
    return {
      uri: resolvedUri,
      cacheKey,
    } satisfies AuthenticatedImageSource;
  }

  const headers: Record<string, string> = {
    Authorization: `${appConfig.authMode === 'basic' ? 'Basic' : 'Bearer'} ${accessToken}`,
  };
  const acceptHeader = isBackendAttachmentUri(resolvedUri)
    ? getAttachmentImageAcceptHeader()
    : undefined;
  if (acceptHeader) {
    headers.Accept = acceptHeader;
  }

  return {
    uri: resolvedUri,
    cacheKey,
    headers,
  } satisfies AuthenticatedImageSource;
}
