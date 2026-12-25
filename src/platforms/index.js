/**
 * Platform detection and URL validation for every site StreamPull supports.
 *
 * Each platform declares:
 *   - hosts:   exact hostnames that are accepted
 *   - classify: parses the URL path and returns { kind, url } or an error string
 *   - audioOnly / types: what the download API may request for it
 */

export const PLATFORM_IDS = ['youtube', 'spotify', 'jiosaavn', 'instagram'];

const SPOTIFY_PATH = /^\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/([A-Za-z0-9]{22})\/?$/;
const JIOSAAVN_PATH = /^\/(song|album|featured|s\/playlist|artist)\/[^/]+/;
const INSTAGRAM_PATH = /^\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+/;

export const PLATFORMS = {
  youtube: {
    label: 'YouTube',
    hosts: new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']),
    audioOnly: false,
    hostError: 'Only youtube.com and youtu.be URLs are allowed.',
    classify: (parsed) => ({ kind: parsed.searchParams.has('list') && !parsed.searchParams.has('v') ? 'playlist' : 'video', url: parsed.toString() }),
  },
  spotify: {
    label: 'Spotify',
    hosts: new Set(['open.spotify.com']),
    audioOnly: true,
    hostError: 'Only open.spotify.com links are supported for Spotify.',
    classify: (parsed) => {
      const match = SPOTIFY_PATH.exec(parsed.pathname);
      if (!match) return 'Only Spotify track, playlist and album links are supported.';
      return { kind: match[1], url: `https://open.spotify.com/${match[1]}/${match[2]}` };
    },
  },
  jiosaavn: {
    label: 'JioSaavn',
    hosts: new Set(['jiosaavn.com', 'www.jiosaavn.com', 'saavn.com', 'www.saavn.com']),
    audioOnly: true,
    hostError: 'Only jiosaavn.com links are supported for JioSaavn.',
    classify: (parsed) => {
      const match = JIOSAAVN_PATH.exec(parsed.pathname);
      if (!match) return 'Only JioSaavn song, album, playlist and artist links are supported.';
      return { kind: match[1] === 'song' ? 'track' : 'playlist', url: parsed.toString() };
    },
  },
  instagram: {
    label: 'Instagram',
    hosts: new Set(['instagram.com', 'www.instagram.com', 'instagr.am']),
    audioOnly: false,
    hostError: 'Only instagram.com links are supported for Instagram.',
    classify: (parsed) => {
      if (!INSTAGRAM_PATH.test(parsed.pathname)) {
        return 'Paste a link to a specific Instagram reel or video post (instagram.com/reel/…).';
      }
      // Strip tracking params (igsh etc.) — they are not needed and only add noise.
      return { kind: 'reel', url: `https://www.instagram.com${parsed.pathname}` };
    },
  },
};

/**
 * Find which platform a hostname belongs to.
 * @param {string} hostname
 * @returns {keyof typeof PLATFORMS | null}
 */
export function platformForHost(hostname) {
  const host = hostname.toLowerCase();
  for (const id of PLATFORM_IDS) {
    if (PLATFORMS[id].hosts.has(host)) return id;
  }
  return null;
}

/**
 * Validate a media URL for any supported platform.
 * @param {unknown} rawUrl
 * @param {{ platform?: string }} [options] Require a specific platform.
 * @returns {{ valid: true, url: string, platform: string, kind: string } | { valid: false, error: string }}
 */
export function validateMediaUrl(rawUrl, { platform: required } = {}) {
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

  const platform = platformForHost(parsed.hostname);
  if (!platform) {
    return {
      valid: false,
      error: 'Unsupported link. Paste a YouTube, Spotify, JioSaavn or Instagram URL.',
    };
  }

  if (required && platform !== required) {
    return { valid: false, error: `Item URL must be a ${PLATFORMS[required].label} link.` };
  }

  const result = PLATFORMS[platform].classify(parsed);
  if (typeof result === 'string') return { valid: false, error: result };
  return { valid: true, url: result.url, platform, kind: result.kind };
}
