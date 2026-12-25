import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export const HOST = process.env.HOST || '127.0.0.1';
export const PORT = Number(process.env.PORT) || 3000;

export const DOWNLOAD_DIR = path.join(ROOT_DIR, 'downloads');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');
export const EXTENSION_DIR = path.join(ROOT_DIR, 'extension');

export const VIDEO_FORMATS = {
  best: 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
  '1080p': 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[height<=1080]',
  '720p': 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[height<=720]',
  '480p': 'bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480][ext=mp4]/best[height<=480]',
};

export const AUDIO_FORMATS = new Set(['m4a', 'mp3']);

// Instagram serves one mp4 per reel, so there is only a single "best" video quality.
export const INSTAGRAM_VIDEO_SELECTOR = 'bv*+ba/b';

// Optional login cookies (needed by Instagram for many reels, and by YouTube for age-gated videos).
//   COOKIES_FILE=path/to/cookies.txt   or a cookies.txt file in the project root
//   COOKIES_FROM_BROWSER=chrome        (any browser name yt-dlp understands)
export const COOKIES_FILE = process.env.COOKIES_FILE || path.join(ROOT_DIR, 'cookies.txt');
export const COOKIES_FROM_BROWSER = process.env.COOKIES_FROM_BROWSER || '';

export const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

