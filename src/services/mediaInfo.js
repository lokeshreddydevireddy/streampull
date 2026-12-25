import { getSpotifyInfo } from './spotify.js';
import { getInfo } from './ytdlp.js';

/**
 * Fetch metadata for any supported platform and tag the result with its platform.
 * @param {string} url Normalized URL (see validateMediaUrl)
 * @param {{ platform?: string }} [options]
 */
export async function getMediaInfo(url, { platform = 'youtube' } = {}) {
  const info = platform === 'spotify' ? await getSpotifyInfo(url) : await getInfo(url, { platform });
  return { ...info, platform };
}
