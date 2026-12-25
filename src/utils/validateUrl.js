import { PLATFORMS, validateMediaUrl } from '../platforms/index.js';

export { validateMediaUrl };

/**
 * Validate that an input string is a safe http/https YouTube URL.
 * @param {unknown} rawUrl
 * @returns {{ valid: true, url: string } | { valid: false, error: string }}
 */
export function validateYouTubeUrl(rawUrl) {
  const result = validateMediaUrl(rawUrl);
  if (!result.valid) return result;
  if (result.platform !== 'youtube') {
    return { valid: false, error: PLATFORMS.youtube.hostError };
  }
  return { valid: true, url: result.url };
}
