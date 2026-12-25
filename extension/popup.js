import {
  AUDIO_ONLY,
  PLATFORM_LABELS,
  api,
  classify,
  getServer,
  isServerUp,
  normalizeServer,
  readJob,
  sanitizeFilename,
  writeJob,
  DEFAULT_SERVER,
  JOB_KEY,
} from './lib.js';

const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);

let server = DEFAULT_SERVER;
let tab = null;
let platform = null;
let mediaType = 'video';

function showMessage(text, isError = false) {
  const el = $('message');
  el.textContent = text;
  el.classList.toggle('error', isError);
  show('message', Boolean(text));
}

function setType(type) {
  mediaType = type;
  for (const btn of document.querySelectorAll('#type-row button')) {
    btn.setAttribute('aria-checked', String(btn.dataset.type === type));
  }
}

function renderJob(job) {
  show('progress', Boolean(job));
  if (!job) return;

  const failed = job.status === 'failed';
  $('progress').classList.toggle('failed', failed);
  $('progress-percent').textContent = `${Math.round(job.percent || 0)}%`;
  $('progress-bar').style.width = `${Math.max(2, Math.min(100, job.percent || 0))}%`;
  $('progress-meta').textContent =
    job.status === 'saved'
      ? `Saved to your Downloads folder as ${job.filename}`
      : failed
        ? job.error || 'Download failed.'
        : [job.speed, job.eta ? `ETA ${job.eta}` : null].filter(Boolean).join(' · ');

  let label = 'Downloading…';
  if (job.phase === 'matching') label = 'Finding the best match…';
  if (job.phase === 'tagging') label = 'Adding tags & cover art…';
  if (job.status === 'saving') label = 'Saving…';
  if (job.status === 'saved') label = 'Done';
  if (failed) label = 'Failed';
  $('progress-label').textContent = label;

  const finished = job.status === 'saved' || failed;
  show('done-btn', finished);
}

async function refresh() {
  show('offline', false);
  show('options', false);
  show('page', false);
  showMessage('');

  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  tab = active || null;
  server = await getServer();

  const job = await readJob();
  renderJob(job);
  const busy = job && (job.status === 'downloading' || job.status === 'saving');
  if (busy) {
    chrome.runtime.sendMessage({ type: 'resume' });
    return;
  }

  if (!(await isServerUp(server))) {
    show('offline', true);
    return;
  }

  const result = classify(tab?.url || '');
  platform = result.platform;
  if (!result.platform || result.error) {
    showMessage(result.error || 'This page cannot be downloaded.');
    return;
  }

  $('platform-badge').textContent = PLATFORM_LABELS[platform];
  $('page-title').textContent = tab.title || tab.url;
  show('page', true);
  show('options', true);

  const audioOnly = AUDIO_ONLY.has(platform);
  for (const btn of document.querySelectorAll('#type-row button')) {
    btn.disabled = audioOnly && btn.dataset.type === 'video';
  }
  setType(audioOnly ? 'audio' : mediaType);
}

async function startDownload() {
  const button = $('download-btn');
  button.disabled = true;
  showMessage('');

  try {
    const info = await api(server, '/info', { url: tab.url });
    if (info.type === 'playlist') {
      showMessage(`This is a collection of ${info.items.length} items. Opening StreamPull so you can choose.`);
      await openInApp();
      return;
    }

    const title = info.type === 'video' ? info.items?.[0]?.title || info.title : info.title;
    const format = mediaType === 'audio' ? 'm4a' : 'best';
    const { jobId } = await api(server, '/download', { url: tab.url, title, type: mediaType, format });

    await writeJob({
      jobId,
      server,
      title: sanitizeFilename(title),
      platform,
      status: 'downloading',
      percent: 0,
    });
    show('options', false);
    chrome.runtime.sendMessage({ type: 'watch', jobId });
  } catch (err) {
    showMessage(err.message, true);
  } finally {
    button.disabled = false;
  }
}

async function openInApp() {
  await chrome.tabs.create({ url: `${server}/?url=${encodeURIComponent(tab.url)}` });
  window.close();
}

for (const btn of document.querySelectorAll('#type-row button')) {
  btn.addEventListener('click', () => !btn.disabled && setType(btn.dataset.type));
}
$('download-btn').addEventListener('click', startDownload);
$('open-btn').addEventListener('click', openInApp);
$('retry-btn').addEventListener('click', refresh);
$('done-btn').addEventListener('click', async () => {
  await writeJob(null);
  refresh();
});

$('settings-btn').addEventListener('click', () => {
  $('server-input').value = server;
  show('settings', $('settings').hidden);
});
$('cancel-server').addEventListener('click', () => show('settings', false));
$('save-server').addEventListener('click', async () => {
  const normalized = normalizeServer($('server-input').value.trim());
  if (!normalized) {
    $('server-error').textContent = 'Use a local address like http://127.0.0.1:3000';
    show('server-error', true);
    return;
  }
  show('server-error', false);
  await chrome.storage.local.set({ server: normalized });
  show('settings', false);
  refresh();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[JOB_KEY]) renderJob(changes[JOB_KEY].newValue || null);
});

refresh();
