import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const MAX_COVER_BYTES = 6 * 1024 * 1024;

async function downloadCover(url, destPath, fetchFn) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`cover HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (!/^image\/(jpeg|png)/i.test(type)) throw new Error(`unsupported cover type ${type}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_COVER_BYTES) throw new Error('cover size out of range');
  fs.writeFileSync(destPath, buf);
}

function runFfmpeg(args, spawnFn) {
  return new Promise((resolve, reject) => {
    const child = spawnFn('ffmpeg', args, { shell: false });
    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split(/\r?\n/).pop() || `ffmpeg exited with code ${code}`));
    });
  });
}

/**
 * Rewrite the title / artist tags (and optionally the cover art) of an audio file in place.
 * Never throws: if tagging fails the original file is left untouched.
 * @param {string} filePath
 * @param {{ title: string, artist: string, coverUrl?: string | null }} tags
 * @returns {Promise<boolean>} whether the file was retagged
 */
export async function tagAudio(filePath, tags, { spawnFn = spawn, fetchFn = fetch } = {}) {
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const tmpOut = path.join(dir, `.tagged${ext}`);
  const coverPath = path.join(dir, '.cover.jpg');
  let hasCover = false;

  try {
    if (tags.coverUrl) {
      try {
        await downloadCover(tags.coverUrl, coverPath, fetchFn);
        hasCover = true;
      } catch {
        hasCover = false; // fall back to the thumbnail already embedded by yt-dlp
      }
    }

    const args = ['-y', '-v', 'error', '-i', filePath];
    if (hasCover) args.push('-i', coverPath, '-map', '0:a', '-map', '1:v');
    else args.push('-map', '0');
    args.push('-c', 'copy', '-metadata', `title=${tags.title}`, '-metadata', `artist=${tags.artist}`);
    if (hasCover) {
      args.push('-disposition:v:0', 'attached_pic', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
    }
    if (ext === '.mp3') args.push('-id3v2_version', '3');
    args.push(tmpOut);

    await runFfmpeg(args, spawnFn);
    fs.renameSync(tmpOut, filePath);
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(tmpOut, { force: true });
    fs.rmSync(coverPath, { force: true });
  }
}
