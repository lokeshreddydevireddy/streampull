import { ZipArchive } from 'archiver';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DOWNLOAD_DIR } from '../config.js';
import { sanitizeFilename } from '../utils/sanitizeFilename.js';
import { parseProgressLine, spawnDownload } from './ytdlp.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CONCURRENT_DOWNLOADS = 3;

export function createJobManager({
  downloadDir = DOWNLOAD_DIR,
  spawnFn = spawn,
  maxConcurrency = MAX_CONCURRENT_DOWNLOADS,
} = {}) {
  const resolvedBaseDir = path.resolve(downloadDir);
  const jobs = new Map();

  function serializeItem(item) {
    return {
      index: item.index,
      id: item.id,
      title: item.title,
      status: item.status,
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

  function findDownloadedFile(itemDir) {
    if (!fs.existsSync(itemDir)) return null;
    const entries = fs.readdirSync(itemDir, { withFileTypes: true });
    const fileEntry = entries.find(
      (entry) =>
        entry.isFile() &&
        !entry.name.endsWith('.part') &&
        !entry.name.endsWith('.ytdl')
    );
    if (!fileEntry) return null;

    const fullPath = path.join(itemDir, fileEntry.name);
    if (!isInsideBaseDir(fullPath)) return null;

    return {
      filename: sanitizeFilename(fileEntry.name),
      filePath: fullPath,
    };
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

  function runItem(job, item) {
    return new Promise((resolve) => {
      if (job.status === 'cancelled') {
        item.status = 'cancelled';
        resolve();
        return;
      }

      const itemDir = path.join(job.jobDir, 'items', String(item.index));
      fs.mkdirSync(itemDir, { recursive: true });

      item.status = 'downloading';
      notify(job);

      const child = spawnDownload({
        type: job.type,
        format: job.format,
        outputDir: itemDir,
        url: item.url,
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

      child.on('close', (code) => {
        item.process = null;

        if (job.status === 'cancelled' || item.status === 'cancelled') {
          item.status = 'cancelled';
          resolve();
          return;
        }

        if (code === 0) {
          const found = findDownloadedFile(itemDir);
          if (found) {
            item.status = 'completed';
            item.percent = 100;
            item.filename = found.filename;
            item.filePath = found.filePath;
          } else {
            item.status = 'error';
            item.error = 'Download finished, but output file was not found.';
            cleanupDir(itemDir);
          }
        } else {
          item.status = 'error';
          item.error = stderrText.trim() || `yt-dlp exited with code ${code}`;
          cleanupDir(itemDir);
        }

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

  function createJob({ url, title, type = 'video', format = 'best', items }) {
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
