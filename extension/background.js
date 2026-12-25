import { JOB_KEY, api, getServer, readJob, sanitizeFilename, writeJob } from './lib.js';

let watching = null; // jobId currently being polled by this worker

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  if (color) chrome.action.setBadgeBackgroundColor({ color });
}

async function patchJob(jobId, patch) {
  const job = await readJob();
  if (!job || job.jobId !== jobId) return null;
  const next = { ...job, ...patch };
  await writeJob(next);
  return next;
}

/** Poll a StreamPull job until it finishes, then hand the file to the browser's downloader. */
async function watchJob(jobId) {
  if (watching === jobId) return;
  watching = jobId;
  setBadge('…', '#c1440e');

  try {
    for (;;) {
      const job = await readJob();
      if (!job || job.jobId !== jobId || job.status === 'saved' || job.status === 'failed') return;

      let progress;
      try {
        progress = await api(job.server, `/progress/${encodeURIComponent(jobId)}?mode=json`);
      } catch (err) {
        await patchJob(jobId, { status: 'failed', error: err.message });
        setBadge('!', '#a43c27');
        return;
      }

      if (progress.status === 'completed') {
        const filename = sanitizeFilename(progress.filename || job.title || 'download');
        await patchJob(jobId, { status: 'saving', percent: 100, filename });
        chrome.downloads.download(
          { url: `${job.server}/api/file/${encodeURIComponent(jobId)}`, filename, conflictAction: 'uniquify' },
          async () => {
            if (chrome.runtime.lastError) {
              await patchJob(jobId, { status: 'failed', error: chrome.runtime.lastError.message });
              setBadge('!', '#a43c27');
            } else {
              await patchJob(jobId, { status: 'saved' });
              setBadge('✓', '#09644f');
              setTimeout(() => setBadge(''), 6000);
            }
          }
        );
        return;
      }

      if (progress.status === 'error' || progress.status === 'cancelled') {
        await patchJob(jobId, {
          status: 'failed',
          error: progress.error || (progress.status === 'cancelled' ? 'Download cancelled.' : 'Download failed.'),
        });
        setBadge('!', '#a43c27');
        return;
      }

      await patchJob(jobId, {
        status: 'downloading',
        percent: progress.percent || 0,
        speed: progress.speed || null,
        eta: progress.eta || null,
        phase: progress.items?.[0]?.phase || null,
      });
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  } finally {
    watching = null;
  }
}

async function resume() {
  const job = await readJob();
  if (job && job.status === 'downloading') {
    void watchJob(job.jobId);
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'watch' && message.jobId) void watchJob(message.jobId);
  if (message?.type === 'resume') void resume();
});

chrome.runtime.onStartup.addListener(resume);

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'streampull-link',
    title: 'Open link in StreamPull',
    contexts: ['link'],
  });
  void resume();
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== 'streampull-link' || !info.linkUrl) return;
  const server = await getServer();
  chrome.tabs.create({ url: `${server}/?url=${encodeURIComponent(info.linkUrl)}` });
});

chrome.storage.onChanged.addListener((changes, area) => {
  // Clearing the finished-job card also clears the badge.
  if (area === 'local' && changes[JOB_KEY] && !changes[JOB_KEY].newValue) setBadge('');
});
