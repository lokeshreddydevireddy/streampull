import path from 'node:path';
import { spawn } from 'node:child_process';
import { AUDIO_FORMATS, VIDEO_FORMATS } from '../config.js';

const PROGRESS_REGEX =
  /\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+~?\s*\S+(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/;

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
 * Build yt-dlp CLI arguments for video (MP4) or audio (M4A/MP3) downloads.
 * Always places "--" before the URL to prevent argument injection.
 * @param {{ type?: 'video' | 'audio', format?: string, outputTemplate: string, url: string }} options
 * @returns {string[]}
 */
export function buildDownloadArgs({ type = 'video', format, outputTemplate, url }) {
  const baseArgs = [
    '--no-config',
    '--no-playlist',
    '--js-runtimes',
    'deno',
    '--newline',
    '--no-warnings',
  ];

  if (type === 'audio') {
    const audioFormat = format && AUDIO_FORMATS.has(format) ? format : 'm4a';
    return [
      ...baseArgs,
      '-f',
      'bestaudio/best',
      '-x',
      '--audio-format',
      audioFormat,
      '-o',
      outputTemplate,
      '--',
      url,
    ];
  }

  const videoSelector = (format && VIDEO_FORMATS[format]) || VIDEO_FORMATS.best;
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
 * Fetch metadata for a YouTube video or playlist using yt-dlp.
 * @param {string} url
 * @param {{ spawnFn?: typeof spawn }} [options]
 */
export function getInfo(url, { spawnFn = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '--no-config',
      '--dump-single-json',
      '--flat-playlist',
      '--js-runtimes',
      'deno',
      '--no-warnings',
      '--',
      url,
    ];

    const child = spawnFn('yt-dlp', args, { shell: false });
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
        reject(new Error(stderr.trim() || `yt-dlp exited with code ${code}`));
        return;
      }

      try {
        const data = JSON.parse(stdout);
        resolve(normalizeMetadata(data, url));
      } catch (err) {
        reject(new Error(`Failed to parse yt-dlp metadata: ${err.message}`));
      }
    });
  });
}

function normalizeMetadata(data, fallbackUrl) {
  const isPlaylist = data._type === 'playlist' || Array.isArray(data.entries);

  if (isPlaylist) {
    const entries = (data.entries || []).filter(Boolean);
    const items = entries.map((entry) => ({
      id: entry.id || null,
      title: entry.title || 'Untitled Video',
      duration: entry.duration ?? null,
      url: entry.url || (entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : null),
      thumbnail: entry.thumbnails?.[0]?.url || entry.thumbnail || null,
    }));

    return {
      type: 'playlist',
      title: data.title || 'Untitled Playlist',
      thumbnail: data.thumbnails?.[0]?.url || items[0]?.thumbnail || null,
      items,
    };
  }

  const thumbnail = data.thumbnail || data.thumbnails?.[0]?.url || null;
  return {
    type: 'video',
    title: data.title || 'Untitled Video',
    thumbnail,
    duration: data.duration ?? null,
    items: [
      {
        id: data.id || null,
        title: data.title || 'Untitled Video',
        duration: data.duration ?? null,
        url: data.webpage_url || fallbackUrl,
        thumbnail,
      },
    ],
  };
}

/**
 * Spawn a yt-dlp download process into outputDir.
 * @param {{ type?: 'video' | 'audio', format?: string, outputDir: string, url: string, spawnFn?: typeof spawn }} options
 */
export function spawnDownload({ type = 'video', format, outputDir, url, spawnFn = spawn }) {
  const outputTemplate = path.join(outputDir, '%(title)s.%(ext)s');
  const args = buildDownloadArgs({ type, format, outputTemplate, url });
  return spawnFn('yt-dlp', args, { shell: false });
}

