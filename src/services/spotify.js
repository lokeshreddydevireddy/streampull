/**
 * Spotify support.
 *
 * Spotify audio is DRM protected and is never downloaded from Spotify itself.
 * Instead we read the public track list / metadata from Spotify's embed page,
 * then find the matching song on YouTube and download that audio (the same
 * approach spotDL uses). The result is tagged with Spotify's title and artist.
 */
import { searchYouTube } from './ytdlp.js';

const EMBED_URL = 'https://open.spotify.com/embed';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const NEXT_DATA = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;
const META_TTL_MS = 30 * 60 * 1000;
const metaCache = new Map();

function cacheSet(url, meta) {
  metaCache.set(url, { meta, at: Date.now() });
  if (metaCache.size > 500) {
    const oldest = metaCache.keys().next().value;
    metaCache.delete(oldest);
  }
}

function cacheGet(url) {
  const hit = metaCache.get(url);
  if (!hit) return null;
  if (Date.now() - hit.at > META_TTL_MS) {
    metaCache.delete(url);
    return null;
  }
  return hit.meta;
}

function bestImage(entity) {
  const candidates = [];
  const push = (img) => {
    if (img?.url) candidates.push({ url: img.url, width: img.maxWidth || img.width || 0 });
  };
  for (const img of entity?.visualIdentity?.image || []) push(img);
  for (const img of entity?.coverArt?.sources || []) push(img);
  if (entity?.coverArt?.url) push(entity.coverArt);
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.width - a.width);
  // Largest image first: it is used as embedded cover art.
  return (candidates.find((c) => c.width >= 300) || candidates[0]).url;
}

function idFromUri(uri) {
  const match = /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri || '');
  return match ? match[1] : null;
}

function trackFromEntity(entity, image) {
  const artists = Array.isArray(entity.artists)
    ? entity.artists.map((a) => a.name).filter(Boolean).join(', ')
    : entity.subtitle || '';
  return {
    id: entity.id || idFromUri(entity.uri),
    title: entity.title || entity.name || 'Unknown track',
    artist: artists || 'Unknown artist',
    durationSec: typeof entity.duration === 'number' ? Math.round(entity.duration / 1000) : null,
    thumbnail: image,
  };
}

/**
 * Download and parse a Spotify embed page.
 * @param {'track' | 'playlist' | 'album'} kind
 * @param {string} id
 * @param {{ fetchFn?: typeof fetch }} [options]
 */
export async function fetchEmbedEntity(kind, id, { fetchFn = fetch } = {}) {
  let res;
  try {
    res = await fetchFn(`${EMBED_URL}/${kind}/${id}`, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('Could not reach Spotify. Check your internet connection and try again.');
  }

  if (res.status === 404) {
    throw new Error(`That Spotify ${kind} was not found. It may be private or deleted.`);
  }
  if (!res.ok) {
    throw new Error(`Spotify returned HTTP ${res.status}. Try again in a moment.`);
  }

  const html = await res.text();
  const match = NEXT_DATA.exec(html);
  if (!match) throw new Error('Spotify changed its page layout, so this link could not be read.');

  let entity;
  try {
    entity = JSON.parse(match[1])?.props?.pageProps?.state?.data?.entity;
  } catch {
    entity = null;
  }
  if (!entity) throw new Error(`That Spotify ${kind} could not be read. It may be private.`);
  return entity;
}

/**
 * Read a Spotify track / playlist / album link and return normalized metadata
 * in the same shape as getInfo() from ytdlp.js.
 * @param {string} url Normalized Spotify URL (see validateMediaUrl).
 * @param {{ fetchFn?: typeof fetch }} [options]
 */
export async function getSpotifyInfo(url, { fetchFn = fetch } = {}) {
  const [, kind, id] = /open\.spotify\.com\/(track|playlist|album)\/([A-Za-z0-9]{22})/.exec(url) || [];
  if (!kind) throw new Error('Unsupported Spotify link.');

  const entity = await fetchEmbedEntity(kind, id, { fetchFn });
  const image = bestImage(entity);

  if (kind === 'track') {
    const meta = trackFromEntity(entity, image);
    cacheSet(url, meta);
    return {
      type: 'video',
      platform: 'spotify',
      title: meta.title,
      artist: meta.artist,
      thumbnail: image,
      duration: meta.durationSec,
      items: [
        {
          id: meta.id,
          title: `${meta.artist} - ${meta.title}`,
          artist: meta.artist,
          duration: meta.durationSec,
          url,
          thumbnail: image,
        },
      ],
    };
  }

  const tracks = (entity.trackList || []).filter((t) => idFromUri(t.uri));
  if (tracks.length === 0) {
    throw new Error(`This Spotify ${kind} has no readable tracks. It may be private or empty.`);
  }

  const items = tracks.map((t) => {
    const trackId = idFromUri(t.uri);
    const trackUrl = `https://open.spotify.com/track/${trackId}`;
    const meta = {
      id: trackId,
      title: t.title || 'Unknown track',
      artist: t.subtitle || 'Unknown artist',
      durationSec: typeof t.duration === 'number' ? Math.round(t.duration / 1000) : null,
      thumbnail: image, // playlists/albums share one cover image
    };
    cacheSet(trackUrl, meta);
    return {
      id: trackId,
      title: `${meta.artist} - ${meta.title}`,
      artist: meta.artist,
      duration: meta.durationSec,
      url: trackUrl,
      thumbnail: null,
    };
  });

  return {
    type: 'playlist',
    platform: 'spotify',
    title: entity.name || entity.title || (kind === 'album' ? 'Spotify Album' : 'Spotify Playlist'),
    artist: entity.subtitle || null,
    thumbnail: image,
    items,
  };
}

/**
 * Metadata for one Spotify track URL (from cache, otherwise re-fetched).
 * @param {string} trackUrl
 * @param {{ fetchFn?: typeof fetch }} [options]
 */
export async function getTrackMeta(trackUrl, { fetchFn = fetch } = {}) {
  const cached = cacheGet(trackUrl);
  if (cached) return cached;
  const [, id] = /\/track\/([A-Za-z0-9]{22})/.exec(trackUrl) || [];
  if (!id) throw new Error('Unsupported Spotify track link.');
  const entity = await fetchEmbedEntity('track', id, { fetchFn });
  const meta = trackFromEntity(entity, bestImage(entity));
  cacheSet(trackUrl, meta);
  return meta;
}

// ── YouTube matching ──────────────────────────────────────────────────────────

const BAD_WORDS = [
  'live', 'cover', 'reaction', 'karaoke', 'instrumental', 'remix', 'slowed', 'sped up',
  'speed up', 'nightcore', '8d', 'reverb', 'mashup', 'tutorial', 'lesson', 'piano version',
  'acoustic', 'bass boosted', 'ringtone', 'status', 'edit',
];

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasWord(haystack, word) {
  return new RegExp(`(^|\\s)${word}(\\s|$)`).test(haystack);
}

/**
 * Score one YouTube search result against a Spotify track. Higher is better.
 * @param {{ title: string, artist: string, durationSec: number | null }} meta
 * @param {{ title?: string, channel?: string, uploader?: string, duration?: number, view_count?: number }} entry
 */
export function scoreCandidate(meta, entry) {
  const wantTitle = normalize(meta.title);
  const wantArtist = normalize(meta.artist.split(',')[0]);
  const gotTitle = normalize(entry.title);
  const rawTitle = String(entry.title || '').toLowerCase();
  const channel = normalize(entry.channel || entry.uploader);
  let score = 0;

  if (meta.durationSec && entry.duration) {
    const diff = Math.abs(entry.duration - meta.durationSec);
    if (diff <= 3) score += 50;
    else if (diff <= 8) score += 35;
    else if (diff <= 15) score += 15;
    else if (diff <= 30) score -= 20;
    else score -= 60;
  }

  if (wantTitle && gotTitle.includes(wantTitle)) score += 25;
  if (wantArtist && (gotTitle.includes(wantArtist) || channel.includes(wantArtist))) score += 20;
  if (/ - topic$/i.test(String(entry.channel || entry.uploader || ''))) score += 30; // auto-generated, exact audio
  if (/vevo$/.test(channel.replace(/\s/g, ''))) score += 8;
  if (/official/.test(rawTitle)) score += 5;
  if (/official (video|music video|mv)/.test(rawTitle)) score -= 3; // prefer audio uploads over long intros

  const wantRaw = `${meta.title} ${meta.artist}`.toLowerCase();
  for (const word of BAD_WORDS) {
    if (hasWord(gotTitle, word) && !wantRaw.includes(word)) score -= 35;
  }

  if (entry.view_count) score += Math.min(10, Math.log10(entry.view_count + 1));
  return score;
}

/**
 * Pick the best YouTube result for a Spotify track.
 * @returns {object | null}
 */
export function pickBestMatch(meta, entries) {
  let best = null;
  let bestScore = -Infinity;
  for (const entry of entries) {
    const score = scoreCandidate(meta, entry);
    if (score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Find the YouTube video that best matches a Spotify track.
 * @param {{ title: string, artist: string, durationSec: number | null }} meta
 * @param {{ searchFn?: typeof searchYouTube }} [options]
 * @returns {Promise<{ url: string, title: string }>}
 */
export async function findYouTubeMatch(meta, { searchFn = searchYouTube } = {}) {
  const primaryArtist = meta.artist.split(',')[0].trim();
  const queries = [`${primaryArtist} - ${meta.title}`, `${meta.title} ${meta.artist} audio`];

  let lastError = null;
  for (const query of queries) {
    try {
      const entries = await searchFn(query);
      const best = pickBestMatch(meta, entries);
      if (best) {
        return { url: `https://www.youtube.com/watch?v=${best.id}`, title: best.title || meta.title };
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error(`No YouTube match found for "${meta.artist} - ${meta.title}".`);
}
