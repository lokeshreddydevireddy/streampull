// Shared by the popup and the background service worker.

export const DEFAULT_SERVER = 'http://127.0.0.1:3000';

export const PLATFORM_LABELS = {
  youtube: 'YouTube',
  spotify: 'Spotify',
  jiosaavn: 'JioSaavn',
  instagram: 'Instagram',
};

export const AUDIO_ONLY = new Set(['spotify', 'jiosaavn']);

const HOSTS = {
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'],
  spotify: ['open.spotify.com'],
  jiosaavn: ['jiosaavn.com', 'www.jiosaavn.com', 'saavn.com', 'www.saavn.com'],
  instagram: ['instagram.com', 'www.instagram.com', 'instagr.am'],
};

const PATHS = {
  spotify: [/^\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/[A-Za-z0-9]{22}\/?$/, 'Open a Spotify track, album or playlist page.'],
  jiosaavn: [/^\/(song|album|featured|s\/playlist|artist)\/[^/]+/, 'Open a JioSaavn song, album or playlist page.'],
  instagram: [/^\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+/, 'Open a specific Instagram reel or video post.'],
};

/** Work out whether a tab URL can be downloaded. */
export function classify(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return { platform: null, error: 'This page cannot be downloaded.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { platform: null, error: 'This page cannot be downloaded.' };
  }
  const host = url.hostname.toLowerCase();
  const platform = Object.keys(HOSTS).find((id) => HOSTS[id].includes(host));
  if (!platform) {
    return { platform: null, error: 'Open a YouTube, Spotify, JioSaavn or Instagram page first.' };
  }
  const rule = PATHS[platform];
  if (rule && !rule[0].test(url.pathname)) return { platform, error: rule[1] };
  return { platform, error: null };
}

export function sanitizeFilename(name) {
  const clean = String(name || 'download')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return (clean || 'download').slice(0, 150);
}

/** The StreamPull address. Only local addresses are allowed (they match host_permissions). */
export async function getServer() {
  const { server } = await chrome.storage.local.get('server');
  return normalizeServer(server) || DEFAULT_SERVER;
}

export function normalizeServer(value) {
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

export async function api(server, path, body) {
  let res;
  try {
    res = await fetch(`${server}/api${path}`, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : undefined);
  } catch {
    throw new Error('StreamPull is not running. Start it, then try again.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON response
  }
  if (!res.ok) throw new Error(data?.error || `StreamPull returned HTTP ${res.status}.`);
  return data;
}

export async function isServerUp(server) {
  try {
    const res = await fetch(`${server}/api/health`, { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch {
    return false;
  }
}

export const JOB_KEY = 'job';

export async function readJob() {
  const { [JOB_KEY]: job } = await chrome.storage.local.get(JOB_KEY);
  return job || null;
}

export async function writeJob(job) {
  if (job) await chrome.storage.local.set({ [JOB_KEY]: job });
  else await chrome.storage.local.remove(JOB_KEY);
}
