// ============================================================
// STILL POINT Mobile Security & Sanitization Primitives
// - HTML / inline-script XSS escaping for WebViews
// - Strict WebView navigation allowlist
// - Strict raster image upload validation (magic bytes + MIME + size)
// - Canonical UUID validation for deep-linked issue IDs
// ============================================================

export type AllowedRasterMime = 'image/jpeg' | 'image/png' | 'image/webp';

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_RASTER_MIMES: readonly AllowedRasterMime[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const DISALLOWED_UPLOAD_EXTENSIONS = [
  '.svg',
  '.svgz',
  '.xml',
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.php',
  '.sh',
  '.bat',
  '.cmd',
  '.ps1',
  '.exe',
] as const;

const MAP_ALLOWED_HOSTS = new Set<string>([
  'unpkg.com',
  'basemaps.cartocdn.com',
  'a.basemaps.cartocdn.com',
  'b.basemaps.cartocdn.com',
  'c.basemaps.cartocdn.com',
  'd.basemaps.cartocdn.com',
  'tile.openstreetmap.org',
  'a.tile.openstreetmap.org',
  'b.tile.openstreetmap.org',
  'c.tile.openstreetmap.org',
]);

const WATERMARK_ALLOWED_HOSTS = new Set<string>([
  'basemaps.cartocdn.com',
  'a.basemaps.cartocdn.com',
  'b.basemaps.cartocdn.com',
  'c.basemaps.cartocdn.com',
  'd.basemaps.cartocdn.com',
  'tile.openstreetmap.org',
]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Escapes HTML special characters so untrusted strings cannot inject markup or scripts.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;')
    .replace(/\//g, '&#x2F;');
}

/**
 * Serializes JSON safely for embedding inside HTML <script> tags, neutralizing
 * </script> breakouts and JS line-separator injection.
 */
export function sanitizeForInlineScriptJson(value: unknown): string {
  const json = JSON.stringify(value) ?? 'null';
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Validates WebView navigation URLs against a strict allowlist for each context.
 * Blocks javascript:, file://, http://, and untrusted external origins.
 */
export function isAllowedWebViewUrl(
  rawUrl: string,
  context: 'map' | 'watermark'
): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (lower === 'about:blank') return true;

  if (lower.startsWith('data:')) {
    return (
      lower.startsWith('data:text/html') ||
      lower.startsWith('data:image/jpeg') ||
      lower.startsWith('data:image/jpg') ||
      lower.startsWith('data:image/png') ||
      lower.startsWith('data:image/webp')
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  return context === 'map'
    ? MAP_ALLOWED_HOSTS.has(host)
    : WATERMARK_ALLOWED_HOSTS.has(host);
}

/**
 * Inspects file header magic bytes for JPEG, PNG, or WebP and rejects XML/SVG/HTML text.
 */
export function detectRasterMimeFromBytes(
  headerBytes: Uint8Array
): AllowedRasterMime | null {
  if (!headerBytes || headerBytes.length < 4) return null;

  // Inspect leading printable ASCII for text/markup spoofing (<svg, <?xml, <!DOCTYPE, <html, <script)
  const previewLen = Math.min(headerBytes.length, 64);
  let headText = '';
  for (let i = 0; i < previewLen; i += 1) {
    headText += String.fromCharCode(headerBytes[i]);
  }
  const normalizedHead = headText.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (
    normalizedHead.startsWith('<svg') ||
    normalizedHead.startsWith('<?xml') ||
    normalizedHead.startsWith('<!doctype') ||
    normalizedHead.startsWith('<html') ||
    normalizedHead.startsWith('<script') ||
    normalizedHead.startsWith('<')
  ) {
    return null;
  }

  // JPEG: FF D8 FF
  if (
    headerBytes[0] === 0xff &&
    headerBytes[1] === 0xd8 &&
    headerBytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    headerBytes.length >= 8 &&
    headerBytes[0] === 0x89 &&
    headerBytes[1] === 0x50 &&
    headerBytes[2] === 0x4e &&
    headerBytes[3] === 0x47 &&
    headerBytes[4] === 0x0d &&
    headerBytes[5] === 0x0a &&
    headerBytes[6] === 0x1a &&
    headerBytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" <4 bytes> "WEBP"
  if (
    headerBytes.length >= 12 &&
    headerBytes[0] === 0x52 &&
    headerBytes[1] === 0x49 &&
    headerBytes[2] === 0x46 &&
    headerBytes[3] === 0x46 &&
    headerBytes[8] === 0x57 &&
    headerBytes[9] === 0x45 &&
    headerBytes[10] === 0x42 &&
    headerBytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export interface RasterUploadValidationInput {
  uri: string;
  mimeType?: string | null;
  byteLength?: number;
  headerBytes?: Uint8Array;
}

export interface RasterUploadValidationResult {
  valid: boolean;
  mimeType?: AllowedRasterMime;
  extension?: 'jpg' | 'png' | 'webp';
  error?: string;
}

export function mimeToExtension(mime: AllowedRasterMime): 'jpg' | 'png' | 'webp' {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

/**
 * Validates an image prior to uploading to Supabase Storage:
 * - Blocks .svg, .xml, .html, scripts, and non-raster MIME types
 * - Enforces > 0 B and <= 10 MB size cap
 * - Verifies magic bytes when file header bytes are available
 */
export function validateRasterImageUpload(
  input: RasterUploadValidationInput
): RasterUploadValidationResult {
  const cleanUri = (input.uri || '').trim().split('?')[0].split('#')[0];
  if (!cleanUri) {
    return { valid: false, error: 'Image file path is empty.' };
  }

  const lowerUri = cleanUri.toLowerCase();
  for (const ext of DISALLOWED_UPLOAD_EXTENSIONS) {
    if (lowerUri.endsWith(ext)) {
      return {
        valid: false,
        error: `Unsupported file type (${ext}). Only JPEG, PNG, or WebP images are permitted.`,
      };
    }
  }

  if (typeof input.mimeType === 'string' && input.mimeType.trim()) {
    const normalizedMime = input.mimeType.trim().toLowerCase() as AllowedRasterMime;
    if (!ALLOWED_RASTER_MIMES.includes(normalizedMime)) {
      return {
        valid: false,
        error: `Disallowed MIME type (${input.mimeType}). Only JPEG, PNG, or WebP images are permitted.`,
      };
    }
  }

  if (typeof input.byteLength === 'number') {
    if (!Number.isFinite(input.byteLength) || input.byteLength <= 0) {
      return { valid: false, error: 'Image file is empty or unreadable.' };
    }
    if (input.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
      return {
        valid: false,
        error: 'Image exceeds the 10 MB maximum upload size limit.',
      };
    }
  }

  if (input.headerBytes) {
    const detected = detectRasterMimeFromBytes(input.headerBytes);
    if (!detected) {
      return {
        valid: false,
        error: 'Malformed or non-raster image content rejected.',
      };
    }
    if (
      typeof input.mimeType === 'string' &&
      input.mimeType.trim() &&
      input.mimeType.trim().toLowerCase() !== detected
    ) {
      return {
        valid: false,
        error: 'Image header signature does not match declared MIME type.',
      };
    }
    return {
      valid: true,
      mimeType: detected,
      extension: mimeToExtension(detected),
    };
  }

  const fallbackMime: AllowedRasterMime =
    lowerUri.endsWith('.png') || input.mimeType === 'image/png'
      ? 'image/png'
      : lowerUri.endsWith('.webp') || input.mimeType === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';

  return {
    valid: true,
    mimeType: fallbackMime,
    extension: mimeToExtension(fallbackMime),
  };
}

/**
 * Validates deep-link issue IDs strictly against canonical UUID format
 * before any Supabase query runs.
 */
export function sanitizeDeepLinkIssueId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}
