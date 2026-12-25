import { ZipArchive } from 'archiver';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DOWNLOAD_DIR } from '../config.js';
import { sanitizeFilename } from '../utils/sanitizeFilename.js';
import { findYouTubeMatch, getTrackMeta } from './spotify.js';
import { tagAudio } from './tagger.js';
import { friendlyError, parseProgressLine, spawnDownload } from './ytdlp.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CONCURRENT_DOWNLOADS = 3;
const JOB_RETENTION_MS = 2 * 60 * 60 * 1000;
const IGNORED_EXTENSIONS = new Set([
  '.part', '.ytdl', '.temp', '.tmp', '.jpg', '.jpeg', '.png', '.webp', '.json', '.vtt', '.srt', '.description',
]);

/** Default Spotify resolver: read the track, then find its best YouTube match. */
async function defaultResolveSpotify(trackUrl) {
  const meta = await getTrackMeta(trackUrl);
  const match = await findYouTubeMatch(meta);
  return { meta, match };
}

export function createJobManager({
  downloadDir = DOWNLOAD_DIR,
  spawnFn = spawn,
  maxConcurrency = MAX_CONCURRENT_DOWNLOADS,
  resolveSpotify = defaultResolveSpotify,
  tagFn = tagAudio,
} = {}) {
  const resolvedBaseDir = path.resolve(downloadDir);
  const jobs = new Map();

  function serializeItem(item) {
    return {
      index: item.index,
      id: item.id,
      title: item.title,
      status: item.status,
      phase: item.phase,
      percent: item.percent,
      speed: item.speed,
      eta: item.eta,
      filename: item.filename,
      error: item.error,
    };
  }

  function serializeJob(job) {
    return {
      id: job.id,
      url: job.url,
      title: job.title,
      type: job.type,
      format: job.format,
      platform: job.platform,
      isPlaylist: job.items.length > 1,
      status: job.status,
      percent: job.percent,
      speed: job.speed,
      eta: job.eta,
      filename: job.filename,
      error: job.error,
      items: job.items.map(serializeItem),
      failures: job.failures,
    };
  }

  function notify(job) {
    const payload = serializeJob(job);
    for (const listener of job.subscribers) {
      listener(payload);
    }
  }

  function cleanupDir(dirPath) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }

  function isInsideBaseDir(targetPath) {
    const resolvedTarget = path.resolve(targetPath);
    return (
      resolvedTarget !== resolvedBaseDir &&
      resolvedTarget.startsWith(resolvedBaseDir + path.sep)
    );
  }

  function listDownloadedFiles(itemDir) {
    if (!fs.existsSync(itemDir)) return [];
    return fs
      .readdirSync(itemDir, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          !entry.name.startsWith('.') &&
          !IGNORED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      )
      .map((entry) => ({
        filename: sanitizeFilename(entry.name),
        filePath: path.join(itemDir, entry.name),
      }))
      .filter((file) => isInsideBaseDir(file.filePath));
  }

  function recomputeOverallProgress(job) {
    if (job.items.length === 0) {
      job.percent = 0;
      return;
    }
    const sum = job.items.reduce((acc, item) => {
      if (item.status === 'completed') return acc + 100;
      if (item.status === 'error' || item.status === 'cancelled') return acc + 100;
      return acc + (Number(item.percent) || 0);
    }, 0);
    job.percent = Math.round((sum / job.items.length) * 10) / 10;

    if (job.items.length === 1) {
      job.speed = job.items[0].speed;
      job.eta = job.items[0].eta;
    } else {
      const active = job.items.find((i) => i.status === 'downloading' && (i.speed || i.eta));
      job.speed = active?.speed || null;
      job.eta = active?.eta || null;
    }
  }

  function createZipArchive(zipPath, files) {
    return new Promise((resolve, reject) => {
      const archive = new ZipArchive({ store: true });
      const output = fs.createWriteStream(zipPath);

      output.on('close', resolve);
      output.on('error', reject);
      archive.on('error', reject);

      archive.pipe(output);

      const usedNames = new Set();
      for (const file of files) {
        let entryName = sanitizeFilename(file.filename);
        if (usedNames.has(entryName)) {
          const ext = path.extname(entryName);
          const base = ext ? entryName.slice(0, -ext.length) : entryName;
          let counter = 2;
          while (usedNames.has(`${base} (${counter})${ext}`)) {
            counter += 1;
          }
          entryName = `${base} (${counter})${ext}`;
        }
        usedNames.add(entryName);
        archive.file(file.filePath, { name: entryName });
      }

      archive.finalize();
    });
  }

  async function finalizeJob(job) {
    if (job.status === 'cancelled') {
      cleanupDir(job.jobDir);
      notify(job);
      return;
    }

    const succeeded = job.items.filter((i) => i.status === 'completed' && i.filePath);
    const failed = job.items.filter((i) => i.status === 'error');
    job.failures = failed.map((i) => ({
      index: i.index,
      title: i.title,
      error: i.error || 'Download failed',
    }));

    if (succeeded.length === 0) {
      job.status = 'error';
      job.error = failed[0]?.error || 'All downloads failed.';
      cleanupDir(job.jobDir);
      notify(job);
      return;
    }

    if (job.items.length === 1 && succeeded.length === 1) {
      const single = succeeded[0];
      job.status = 'completed';
      job.percent = 100;
      job.filename = single.filename;
      job.filePath = single.filePath;
      notify(job);
      return;
    }

    try {
      job.status = 'packaging';
      notify(job);

      const zipBase = sanitizeFilename(job.title || 'playlist', 'playlist');
      const zipFilename = `${zipBase}.zip`;
      const zipPath = path.join(job.jobDir, zipFilename);

      await createZipArchive(zipPath, succeeded);

      // Remove individual item temp directories once packaged into the ZIP
      cleanupDir(path.join(job.jobDir, 'items'));

      if (job.status === 'cancelled') {
        cleanupDir(job.jobDir);
        notify(job);
        return;
      }

      job.status = 'completed';
      job.percent = 100;
      job.filename = zipFilename;
      job.filePath = zipPath;
      notify(job);
    } catch (err) {
      job.status = 'error';
      job.error = `Failed to create ZIP archive: ${err.message}`;
      cleanupDir(job.jobDir);
      notify(job);
    }
  }

  function failItem(job, item, itemDir, message) {
    item.status = 'error';
    item.phase = null;
    item.error = message;
    cleanupDir(itemDir);
    recomputeOverallProgress(job);
    notify(job);
  }

  async function runItem(job, item) {
    if (job.status === 'cancelled') {
      item.status = 'cancelled';
      return;
    }

    const itemDir = path.join(job.jobDir, 'items', String(item.index));
    fs.mkdirSync(itemDir, { recursive: true });

    item.status = 'downloading';
    item.phase = 'downloading';
    notify(job);

    // What yt-dlp should actually fetch. Spotify tracks are matched to a YouTube video first.
    let source = { url: item.url, platform: job.platform, outputName: undefined };
    if (job.platform === 'instagram' && item.title && item.title !== 'Video') {
      // Instagram's own titles are generic ("Video by ..."); use the caption we showed the user.
      source.outputName = sanitizeFilename(item.title, 'instagram-reel');
    }
    let spotifyMeta = null;

    if (job.platform === 'spotify') {
      item.phase = 'matching';
      notify(job);
      try {
        const { meta, match } = await resolveSpotify(item.url);
        spotifyMeta = meta;
        source = {
          url: match.url,
          platform: 'youtube',
          outputName: sanitizeFilename(`${meta.artist} - ${meta.title}`, 'track'),
        };
      } catch (err) {
        if (job.status === 'cancelled') {
          item.status = 'cancelled';
          return;
        }
        failItem(job, item, itemDir, err.message || 'Could not find this track.');
        return;
      }
      if (job.status === 'cancelled') {
        item.status = 'cancelled';
        return;
      }
      item.phase = 'downloading';
      notify(job);
    }

    await new Promise((resolve) => {
      const child = spawnDownload({
        type: job.type,
        format: job.format,
        outputDir: itemDir,
        url: source.url,
        platform: source.platform,
        outputName: source.outputName,
        spawnFn,
      });
      item.process = child;

      let stdoutBuffer = '';
      let stderrText = '';

      function handleChunk(chunk, isStderr = false) {
        const text = chunk.toString();
        if (isStderr) {
          stderrText += text;
        }

        stdoutBuffer += text;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() || '';

        for (const line of lines) {
          const progress = parseProgressLine(line);
          if (progress && item.status === 'downloading' && job.status !== 'cancelled') {
            item.percent = progress.percent;
            item.speed = progress.speed;
            item.eta = progress.eta;
            recomputeOverallProgress(job);
            notify(job);
          }
        }
      }

      child.stdout?.on('data', (chunk) => handleChunk(chunk, false));
      child.stderr?.on('data', (chunk) => handleChunk(chunk, true));

      child.on('error', (err) => {
        item.process = null;
        item.phase = null;
        if (job.status === 'cancelled') {
          item.status = 'cancelled';
        } else {
          item.status = 'error';
          item.error = `Failed to start yt-dlp: ${err.message}`;
        }
        recomputeOverallProgress(job);
        notify(job);
        resolve();
      });

      child.on('close', async (code) => {
        item.process = null;

        if (job.status === 'cancelled' || item.status === 'cancelled') {
          item.status = 'cancelled';
          item.phase = null;
          resolve();
          return;
        }

        try {
          if (code === 0) {
            let files = listDownloadedFiles(itemDir);
            if (files.length === 0) {
              item.status = 'error';
              item.error = 'Download finished, but output file was not found.';
              cleanupDir(itemDir);
            } else {
              let found = files[0];
              if (files.length > 1) {
                // e.g. an Instagram carousel post: bundle every video into one ZIP.
                const zipName = `${sanitizeFilename(item.title, 'download')}.zip`;
                const zipPath = path.join(itemDir, zipName);
                await createZipArchive(zipPath, files);
                found = { filename: zipName, filePath: zipPath };
              } else if (spotifyMeta) {
                item.phase = 'tagging';
                notify(job);
                await tagFn(found.filePath, {
                  title: spotifyMeta.title,
                  artist: spotifyMeta.artist,
                  coverUrl: spotifyMeta.thumbnail,
                });
              }
              item.status = 'completed';
              item.percent = 100;
              item.filename = found.filename;
              item.filePath = found.filePath;
            }
          } else {
            item.status = 'error';
            item.error = friendlyError(stderrText, source.platform, code);
            cleanupDir(itemDir);
          }
        } catch (err) {
          item.status = 'error';
          item.error = `Failed to finish download: ${err.message}`;
          cleanupDir(itemDir);
        }

        item.phase = null;
        recomputeOverallProgress(job);
        notify(job);
        resolve();
      });
    });
  }

  async function processQueue(job) {
    let nextIndex = 0;
    const workerCount = Math.min(maxConcurrency, job.items.length);

    async function worker() {
      while (job.status !== 'cancelled') {
        const current = nextIndex;
        nextIndex += 1;
        if (current >= job.items.length) break;
        await runItem(job, job.items[current]);
      }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    await finalizeJob(job);
  }

  function reapOldJobs() {
    const cutoff = Date.now() - JOB_RETENTION_MS;
    for (const [id, job] of jobs) {
      const finished = job.status === 'completed' || job.status === 'error' || job.status === 'cancelled';
      if (finished && job.createdAt < cutoff && job.subscribers.size === 0) {
        cleanupDir(job.jobDir);
        jobs.delete(id);
      }
    }
  }

  function createJob({ url, title, type = 'video', format = 'best', items, platform = 'youtube' }) {
    reapOldJobs();
    const id = crypto.randomUUID();
    const jobDir = path.join(resolvedBaseDir, id);
    fs.mkdirSync(jobDir, { recursive: true });

    const normalizedItems =
      Array.isArray(items) && items.length > 0
        ? items.map((item, idx) => ({
            index: idx,
            id: item.id || null,
            title: item.title || `Item ${idx + 1}`,
            url: item.url,
            status: 'queued',
            phase: null,
            percent: 0,
            speed: null,
            eta: null,
            filename: null,
            filePath: null,
            error: null,
            process: null,
          }))
        : [
            {
              index: 0,
              id: null,
              title: title || 'Video',
              url,
              status: 'queued',
              phase: null,
              percent: 0,
              speed: null,
              eta: null,
              filename: null,
              filePath: null,
              error: null,
              process: null,
            },
          ];

    const job = {
      id,
      url,
      title: title || normalizedItems[0]?.title || 'download',
      type,
      format,
      platform,
      createdAt: Date.now(),
      status: 'downloading',
      percent: 0,
      speed: null,
      eta: null,
      filename: null,
      filePath: null,
      error: null,
      failures: [],
      jobDir,
      items: normalizedItems,
      subscribers: new Set(),
    };

    jobs.set(id, job);
    processQueue(job);

    return serializeJob(job);
  }

  function getJob(id) {
    if (typeof id !== 'string' || !UUID_REGEX.test(id)) return null;
    const job = jobs.get(id);
    return job ? serializeJob(job) : null;
  }

  function getDownloadFile(id) {
    if (typeof id !== 'string' || !UUID_REGEX.test(id)) return null;
    const job = jobs.get(id);
    if (!job || job.status !== 'completed' || !job.filePath) return null;
    if (!isInsideBaseDir(job.filePath) || !fs.existsSync(job.filePath)) return null;
    return { filename: job.filename, filePath: job.filePath };
  }

  function cleanupJob(id) {
    if (typeof id !== 'string' || !UUID_REGEX.test(id)) return;
    const job = jobs.get(id);
    if (!job) return;
    cleanupDir(job.jobDir);
    job.filePath = null;
  }

  function cancelJob(id) {
    if (typeof id !== 'string' || !UUID_REGEX.test(id)) return null;
    const job = jobs.get(id);
    if (!job) return null;

    if (job.status === 'downloading' || job.status === 'queued' || job.status === 'packaging') {
      job.status = 'cancelled';
      for (const item of job.items) {
        if (item.status === 'queued') {
          item.status = 'cancelled';
        }
        if (item.process && !item.process.killed) {
          item.status = 'cancelled';
          item.process.kill('SIGTERM');
        }
      }
      cleanupDir(job.jobDir);
      notify(job);
    }

    return serializeJob(job);
  }

  function subscribe(id, listener) {
    if (typeof id !== 'string' || !UUID_REGEX.test(id)) return null;
    const job = jobs.get(id);
    if (!job) return null;

    job.subscribers.add(listener);
    listener(serializeJob(job));

    return () => {
      job.subscribers.delete(listener);
    };
  }

  return {
    createJob,
    getJob,
    getDownloadFile,
    cleanupJob,
    cancelJob,
    subscribe,
  };
}
