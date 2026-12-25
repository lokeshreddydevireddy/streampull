import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  AUDIO_FORMATS,
  COOKIES_FILE,
  COOKIES_FROM_BROWSER,
  INSTAGRAM_VIDEO_SELECTOR,
  VIDEO_FORMATS,
} from '../config.js';

const PROGRESS_REGEX =
  /\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+~?\s*\S+(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/;

// ── Runtime configuration (set once by the preflight check) ────────────────────

let ytDlpCommand = { bin: process.env.YTDLP_BIN || 'yt-dlp', prefix: [] };
let jsRuntime = process.env.JS_RUNTIME || 'deno';

/** Tell the service how to launch yt-dlp, e.g. { bin: 'python', prefix: ['-m', 'yt_dlp'] }. */
export function setYtDlpCommand(command) {
  ytDlpCommand = { bin: command.bin, prefix: command.prefix || [] };
}

export function getYtDlpCommand() {
  return ytDlpCommand;
}

/** JavaScript runtime yt-dlp uses to solve YouTube challenges: "deno" or "node:<path>". */
export function setJsRuntime(runtime) {
  jsRuntime = runtime;
}

export function getJsRuntime() {
  return jsRuntime;
}

function spawnYtDlp(args, spawnFn = spawn) {
  return spawnFn(ytDlpCommand.bin, [...ytDlpCommand.prefix, ...args], { shell: false });
}

function cookieArgs() {
  if (COOKIES_FROM_BROWSER) return ['--cookies-from-browser', COOKIES_FROM_BROWSER];
  try {
    if (fs.existsSync(COOKIES_FILE)) return ['--cookies', COOKIES_FILE];
  } catch {
    // ignore unreadable cookie file
  }
  return [];
}

function commonArgs(platform) {
  const args = ['--no-config', '--no-warnings', ...cookieArgs()];
  // Only YouTube needs a JS runtime (signature / n-challenge solving).
  if (platform === 'youtube') args.push('--js-runtimes', jsRuntime);
  return args;
}

// ── Progress / error parsing ──────────────────────────────────────────────────

/**
 * Parse a single yt-dlp output line for download progress.
 * @param {string} line
 * @returns {{ percent: number, speed: string | null, eta: string | null } | null}
 */
export function parseProgressLine(line) {
  const match = PROGRESS_REGEX.exec(line);
  if (!match) return null;

  return {
    percent: Number.parseFloat(match[1]),
    speed: match[2] || null,
    eta: match[3] || null,
  };
}

/**
 * Turn raw yt-dlp stderr into a short, human readable message.
 * @param {string} stderr
 * @param {string} [platform]
 * @param {number | null} [code]
 */
export function friendlyError(stderr, platform = 'youtube', code = null) {
  const lines = String(stderr || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const errorLine = [...lines].reverse().find((l) => /^ERROR:/i.test(l));
  const raw = (errorLine || lines[lines.length - 1] || '').replace(/^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/i, '');
  const text = `${errorLine || ''} ${lines.join(' ')}`.toLowerCase();

  if (platform === 'instagram' && /login|log in|cookies|rate-limit|not available|empty media response|checkpoint/.test(text)) {
    return 'Instagram refused this request. The reel may be private, or Instagram wants a login. Export your browser cookies to cookies.txt (or set COOKIES_FROM_BROWSER=chrome) and try again.';
  }
  if (/private video|this video is private|sign in to confirm your age|age-restricted/.test(text)) {
    return 'This video is private or age-restricted. Add a cookies.txt (or set COOKIES_FROM_BROWSER) to download it.';
  }
  if (/sign in to confirm you.re not a bot/.test(text)) {
    return 'YouTube is asking for a bot check. Add cookies (cookies.txt or COOKIES_FROM_BROWSER) and try again.';
  }
  if (/video unavailable|has been removed|no longer available|does not exist/.test(text)) {
    return 'This media is unavailable or was removed.';
  }
  if (/unable to download webpage|timed out|connection reset|network is unreachable|getaddrinfo|temporary failure/.test(text)) {
    return 'Network problem while contacting the site. Check your connection and try again.';
  }
  if (/unsupported url/.test(text)) {
    return 'This link is not supported.';
  }
  if (raw) return raw.length > 300 ? `${raw.slice(0, 297)}...` : raw;
  return `yt-dlp exited with code ${code}`;
}

// ── Download arguments ────────────────────────────────────────────────────────

/**
 * Build yt-dlp CLI arguments for video (MP4) or audio (M4A/MP3) downloads.
 * Always places "--" before the URL to prevent argument injection.
 * @param {{ type?: 'video' | 'audio', format?: string, outputTemplate: string, url: string, platform?: string }} options
 * @returns {string[]}
 */
export function buildDownloadArgs({ type = 'video', format, outputTemplate, url, platform = 'youtube' }) {
  const baseArgs = [...commonArgs(platform), '--no-playlist', '--newline', '-N', '4'];

  if (type === 'audio') {
    const audioFormat = format && AUDIO_FORMATS.has(format) ? format : 'm4a';
    return [
      ...baseArgs,
      '-f',
      'bestaudio/best',
      '-x',
      '--audio-format',
      audioFormat,
      '--audio-quality',
      '0',
      '--embed-metadata',
      '--embed-thumbnail',
      '--convert-thumbnails',
      'jpg',
      '-o',
      outputTemplate,
      '--',
      url,
    ];
  }

  const videoSelector =
    platform === 'instagram' ? INSTAGRAM_VIDEO_SELECTOR : (format && VIDEO_FORMATS[format]) || VIDEO_FORMATS.best;
  return [
    ...baseArgs,
    '-f',
    videoSelector,
    '--merge-output-format',
    'mp4',
    '-o',
    outputTemplate,
    '--',
    url,
  ];
}

/**
 * Spawn a yt-dlp download process into outputDir.
 * @param {{ type?: 'video' | 'audio', format?: string, outputDir: string, url: string, platform?: string, outputName?: string, spawnFn?: typeof spawn }} options
 */
export function spawnDownload({ type = 'video', format, outputDir, url, platform = 'youtube', outputName, spawnFn = spawn }) {
  // A fixed output name must have "%" escaped because yt-dlp treats it as a template.
  const stem = outputName ? outputName.replace(/%/g, '%%') : '%(title).150B';
  const outputTemplate = path.join(outputDir, `${stem}.%(ext)s`);
  const args = buildDownloadArgs({ type, format, outputTemplate, url, platform });
  return spawnYtDlp(args, spawnFn);
}

// ── Metadata ──────────────────────────────────────────────────────────────────

function runYtDlpJson(args, { spawnFn = spawn, platform = 'youtube' } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnYtDlp(args, spawnFn);
    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      reject(new Error(`Failed to start yt-dlp: ${err.message}`));
    });

    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(friendlyError(stderr, platform, code)));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error(`Failed to parse yt-dlp metadata: ${err.message}`));
      }
    });
  });
}

/**
 * Fetch metadata for a video / playlist / reel / song using yt-dlp.
 * Spotify links are handled separately by services/spotify.js.
 * @param {string} url
 * @param {{ spawnFn?: typeof spawn, platform?: string }} [options]
 */
export async function getInfo(url, { spawnFn = spawn, platform = 'youtube' } = {}) {
  const args = [...commonArgs(platform), '--dump-single-json'];
  // Instagram needs full extraction for a single post; everything else lists playlists flat (fast).
  if (platform !== 'instagram') args.push('--flat-playlist');
  args.push('--', url);

  const data = await runYtDlpJson(args, { spawnFn, platform });
  return normalizeMetadata(data, url, platform);
}

/**
 * Search YouTube and return flat results (id, title, duration, channel, ...).
 * @param {string} query
 * @param {{ limit?: number, spawnFn?: typeof spawn }} [options]
 */
export async function searchYouTube(query, { limit = 8, spawnFn = spawn } = {}) {
  const args = [
    ...commonArgs('youtube'),
    '--dump-single-json',
    '--flat-playlist',
    '--',
    `ytsearch${limit}:${query}`,
  ];
  const data = await runYtDlpJson(args, { spawnFn, platform: 'youtube' });
  return (data.entries || []).filter((entry) => entry && entry.id);
}

function pickThumbnail(data) {
  if (data.thumbnail) return data.thumbnail;
  const thumbs = Array.isArray(data.thumbnails) ? data.thumbnails : [];
  const best = [...thumbs].reverse().find((t) => t?.url);
  return best?.url || null;
}

function joinArtists(data) {
  if (Array.isArray(data.artists) && data.artists.length) return data.artists.join(', ');
  return data.artist || data.uploader || data.channel || null;
}

function instagramTitle(data) {
  const firstLine = String(data.description || data.title || '')
    .split(/\r?\n/)[0]
    .trim();
  const owner = data.uploader || data.channel || data.uploader_id;
  if (firstLine && !/^video by /i.test(firstLine)) {
    return firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine;
  }
  return owner ? `Reel by ${owner}` : 'Instagram Reel';
}

export function normalizeMetadata(data, fallbackUrl, platform = 'youtube') {
  const isPlaylist = data._type === 'playlist' || Array.isArray(data.entries);

  if (platform === 'instagram') {
    const entries = (data.entries || []).filter(Boolean);
    const carousel = isPlaylist && entries.length > 1;
    const first = isPlaylist ? entries[0] || {} : data;
    const title = instagramTitle(isPlaylist ? { ...first, ...data, description: data.description || first.description } : data);
    const thumbnail = pickThumbnail(first) || pickThumbnail(data);
    const duration = isPlaylist ? null : (data.duration ?? null);
    return {
      type: 'video',
      platform,
      title,
      artist: data.uploader || first.uploader || null,
      thumbnail,
      duration,
      carousel,
      carouselCount: carousel ? entries.length : undefined,
      items: [{ id: data.id || null, title, duration, url: fallbackUrl, thumbnail }],
    };
  }

  if (isPlaylist) {
    const entries = (data.entries || []).filter(Boolean);
    const items = entries.map((entry) => {
      const entryUrl =
        entry.url && /^https?:/i.test(entry.url)
          ? entry.url
          : entry.webpage_url || (entry.id && platform === 'youtube' ? `https://www.youtube.com/watch?v=${entry.id}` : null);
      return {
        id: entry.id || null,
        title: entry.title || (platform === 'youtube' ? 'Untitled Video' : 'Untitled Track'),
        artist: joinArtists(entry),
        duration: entry.duration ?? null,
        url: entryUrl,
        thumbnail: entry.thumbnails?.[0]?.url || entry.thumbnail || null,
      };
    });

    return {
      type: 'playlist',
      platform,
      title: data.title || 'Untitled Playlist',
      artist: joinArtists(data),
      thumbnail: pickThumbnail(data) || items[0]?.thumbnail || null,
      items,
    };
  }

  const thumbnail = pickThumbnail(data);
  const artist = platform === 'youtube' ? null : joinArtists(data);
  return {
    type: 'video',
    platform,
    title: data.title || (platform === 'youtube' ? 'Untitled Video' : 'Untitled Track'),
    artist,
    thumbnail,
    duration: data.duration ?? null,
    items: [
      {
        id: data.id || null,
        title: data.title || (platform === 'youtube' ? 'Untitled Video' : 'Untitled Track'),
        artist,
        duration: data.duration ?? null,
        url: data.webpage_url || fallbackUrl,
        thumbnail,
      },
    ],
  };
}
