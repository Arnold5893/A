// Inline images travel with documents, drafts and Markdown exports.
export const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(',');
export const IMAGE_MIN_WIDTH = 24;
export const IMAGE_MAX_WIDTH = 4096;
export function isImageWidth(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= IMAGE_MIN_WIDTH && value <= IMAGE_MAX_WIDTH;
}

export function isImageSource(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;
  const bytes = match[2].length / 4 * 3 - (match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0);
  return bytes > 0 && bytes <= IMAGE_MAX_BYTES;
}
