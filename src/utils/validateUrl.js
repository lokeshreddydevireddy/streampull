import { ALLOWED_HOSTS } from '../config.js';

/**
 * Validate that an input string is a safe http/https YouTube URL.
 * @param {unknown} rawUrl
 * @returns {{ valid: true, url: string } | { valid: false, error: string }}
 */
export function validateYouTubeUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, error: 'URL is required.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only http and https URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'URLs with embedded credentials are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return { valid: false, error: 'Only youtube.com and youtu.be URLs are allowed.' };
  }

  return { valid: true, url: parsed.toString() };
}

