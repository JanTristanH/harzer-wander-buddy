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

const ATTACHMENT_IMAGE_ACCEPT_HEADER = 'image/avif,image/webp,*/*';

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

  const resolvedUri = appendAttachmentWidth(rebasedUri, options?.width);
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
  if (isBackendAttachmentUri(resolvedUri)) {
    headers.Accept = ATTACHMENT_IMAGE_ACCEPT_HEADER;
  }

  return {
    uri: resolvedUri,
    cacheKey,
    headers,
  } satisfies AuthenticatedImageSource;
}
