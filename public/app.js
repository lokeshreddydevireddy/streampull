const QUALITY_OPTIONS = {
  video: [
    { value: 'best', label: 'Best available' },
    { value: '1080p', label: '1080p' },
    { value: '720p', label: '720p' },
    { value: '480p', label: '480p' },
  ],
  audio: [
    { value: 'm4a', label: 'M4A (default)' },
    { value: 'mp3', label: 'MP3' },
  ],
};

const FILE_PICKER_TYPES = {
  mp4: { description: 'MP4 Video', accept: { 'video/mp4': ['.mp4'] } },
  m4a: { description: 'M4A Audio', accept: { 'audio/mp4': ['.m4a'] } },
  mp3: { description: 'MP3 Audio', accept: { 'audio/mpeg': ['.mp3'] } },
  zip: { description: 'ZIP Archive', accept: { 'application/zip': ['.zip'] } },
};

const fetchForm = document.getElementById('fetch-form');
const urlInput = document.getElementById('url-input');
const fetchBtn = document.getElementById('fetch-btn');
const loadingBox = document.getElementById('loading-box');
const errorBox = document.getElementById('error-box');

const previewSection = document.getElementById('preview-section');
const previewThumb = document.getElementById('preview-thumb');
const previewTitle = document.getElementById('preview-title');
const previewDuration = document.getElementById('preview-duration');
const playlistPanel = document.getElementById('playlist-panel');
const selectAllCheckbox = document.getElementById('select-all-checkbox');
const selectedCountEl = document.getElementById('selected-count');
const playlistItems = document.getElementById('playlist-items');

const downloadControls = document.getElementById('download-controls');
const typeRadios = document.querySelectorAll('input[name="media-type"]');
const qualitySelect = document.getElementById('quality-select');

const downloadBtn = document.getElementById('download-btn');
const cancelBtn = document.getElementById('cancel-btn');

const progressSection = document.getElementById('progress-section');
const progressStatus = document.getElementById('progress-status');
const progressPercent = document.getElementById('progress-percent');
const progressTrack = document.getElementById('progress-track');
const progressFill = document.getElementById('progress-fill');
const progressSpeed = document.getElementById('progress-speed');
const progressEta = document.getElementById('progress-eta');
const itemProgressList = document.getElementById('item-progress-list');
const failuresBox = document.getElementById('failures-box');
const saveStatus = document.getElementById('save-status');
const retrySaveRow = document.getElementById('retry-save-row');
const retrySaveBtn = document.getElementById('retry-save-btn');

let fetchedInfo = null;
let activeJobId = null;
let activeEventSource = null;
let pendingFileHandle = null;
let retryJobId = null;

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function clearError() {
  errorBox.textContent = '';
  errorBox.hidden = true;
}

function showSaveStatus(message, isSuccess = false) {
  saveStatus.textContent = message;
  saveStatus.classList.toggle('is-success', isSuccess);
  saveStatus.hidden = false;
}

function clearSaveStatus() {
  saveStatus.textContent = '';
  saveStatus.classList.remove('is-success');
  saveStatus.hidden = true;
  retrySaveRow.hidden = true;
}

function sanitizeClientFilename(name) {
  if (typeof name !== 'string') return 'download';
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return (clean || 'download').slice(0, 120);
}

function formatDuration(seconds) {
  if (typeof seconds !== 'number' || Number.isNaN(seconds) || seconds < 0) {
    return 'Duration unknown';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

function getSelectedType() {
  const checked = document.querySelector('input[name="media-type"]:checked');
  return checked ? checked.value : 'video';
}

function updateQualityOptions() {
  const type = getSelectedType();
  const options = QUALITY_OPTIONS[type] || QUALITY_OPTIONS.video;
  qualitySelect.innerHTML = '';
  for (const opt of options) {
    const el = document.createElement('option');
    el.value = opt.value;
    el.textContent = opt.label;
    qualitySelect.appendChild(el);
  }
}

function updatePlaylistSelectionState() {
  const checkboxes = Array.from(playlistItems.querySelectorAll('input[type="checkbox"]'));
  const total = checkboxes.length;
  const checkedCount = checkboxes.filter((cb) => cb.checked).length;

  selectedCountEl.textContent = `${checkedCount} of ${total} selected`;
  selectAllCheckbox.checked = total > 0 && checkedCount === total;
  selectAllCheckbox.indeterminate = checkedCount > 0 && checkedCount < total;
}

function renderPreview(info) {
  fetchedInfo = info;
  previewTitle.textContent = info.title || 'Untitled';

  if (info.thumbnail) {
    previewThumb.src = info.thumbnail;
    previewThumb.alt = info.title ? `Thumbnail for ${info.title}` : 'Video thumbnail';
    previewThumb.hidden = false;
  } else {
    previewThumb.removeAttribute('src');
    previewThumb.hidden = true;
  }

  playlistItems.innerHTML = '';
  if (info.type === 'playlist') {
    const items = Array.isArray(info.items) ? info.items : [];
    previewDuration.textContent = `Playlist (${items.length} item${items.length === 1 ? '' : 's'})`;

    if (items.length > 0) {
      items.forEach((item, index) => {
        const li = document.createElement('li');
        const label = document.createElement('label');
        label.className = 'playlist-item-row';

        const left = document.createElement('span');
        left.className = 'playlist-item-left';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = true;
        checkbox.dataset.index = String(index);
        checkbox.addEventListener('change', updatePlaylistSelectionState);

        const titleSpan = document.createElement('span');
        titleSpan.className = 'playlist-item-title';
        titleSpan.textContent = item.title || `Item ${index + 1}`;

        left.append(checkbox, titleSpan);

        const durSpan = document.createElement('span');
        durSpan.className = 'playlist-item-dur';
        durSpan.textContent = item.duration != null ? formatDuration(item.duration) : '';

        label.append(left, durSpan);
        li.appendChild(label);
        playlistItems.appendChild(li);
      });

      updatePlaylistSelectionState();
      playlistPanel.hidden = false;
    } else {
      playlistPanel.hidden = true;
    }
  } else {
    previewDuration.textContent = `Duration: ${formatDuration(info.duration)}`;
    playlistPanel.hidden = true;
  }

  previewSection.hidden = false;
  downloadControls.hidden = false;
}

function setDownloadingState(isDownloading) {
  downloadBtn.disabled = isDownloading;
  fetchBtn.disabled = isDownloading;
  cancelBtn.hidden = !isDownloading;
  cancelBtn.disabled = !isDownloading;
}

function renderItemProgress(items) {
  if (!Array.isArray(items) || items.length <= 1) {
    itemProgressList.hidden = true;
    itemProgressList.innerHTML = '';
    return;
  }

  itemProgressList.innerHTML = '';
  for (const item of items) {
    const li = document.createElement('li');

    const titleSpan = document.createElement('span');
    titleSpan.className = 'item-progress-title';
    titleSpan.textContent = item.title || 'Item';

    const metaSpan = document.createElement('span');
    metaSpan.className = 'item-progress-meta';
    if (item.status === 'completed') {
      metaSpan.textContent = 'Done';
    } else if (item.status === 'error') {
      metaSpan.classList.add('is-error');
      metaSpan.textContent = 'Failed';
    } else if (item.status === 'cancelled') {
      metaSpan.textContent = 'Cancelled';
    } else if (item.status === 'downloading') {
      const pct = Math.round(Number(item.percent) || 0);
      metaSpan.textContent = `${pct}%`;
    } else {
      metaSpan.textContent = 'Queued';
    }

    li.append(titleSpan, metaSpan);
    itemProgressList.appendChild(li);
  }
  itemProgressList.hidden = false;
}

function renderFailures(failures) {
  if (!Array.isArray(failures) || failures.length === 0) {
    failuresBox.hidden = true;
    failuresBox.innerHTML = '';
    return;
  }

  failuresBox.innerHTML = '';
  const heading = document.createElement('div');
  heading.textContent = `Failed items (${failures.length}):`;
  const ul = document.createElement('ul');

  for (const fail of failures) {
    const li = document.createElement('li');
    li.textContent = `${fail.title}: ${fail.error}`;
    ul.appendChild(li);
  }

  failuresBox.append(heading, ul);
  failuresBox.hidden = false;
}

function triggerFallbackDownload(jobId, filename) {
  const link = document.createElement('a');
  link.href = `/api/file/${encodeURIComponent(jobId)}`;
  link.download = filename || '';
  document.body.appendChild(link);
  link.click();
  link.remove();
  showSaveStatus(
    `Download started (${filename || 'file'}). It will be saved to your Downloads folder.`,
    true
  );
}

async function saveWithFileHandle(jobId, fileHandle) {
  retryJobId = jobId;
  showSaveStatus('Saving file...');
  retrySaveRow.hidden = true;

  try {
    const response = await fetch(`/api/file/${encodeURIComponent(jobId)}`);
    if (!response.ok || !response.body) {
      throw new Error(`Failed to fetch file (HTTP ${response.status}).`);
    }
    const writable = await fileHandle.createWritable();
    await response.body.pipeTo(writable);
    showSaveStatus(`Saved as ${fileHandle.name}`, true);
    retrySaveRow.hidden = true;
    pendingFileHandle = null;
    retryJobId = null;
  } catch (err) {
    showError(`Could not save file: ${err.message}`);
    showSaveStatus('Save failed. You can retry saving the file.');
    retrySaveRow.hidden = false;
  }
}

async function handleJobCompleted(job) {
  setDownloadingState(false);
  renderFailures(job.failures);

  if (pendingFileHandle) {
    await saveWithFileHandle(job.id, pendingFileHandle);
  } else {
    triggerFallbackDownload(job.id, job.filename);
  }
}

function updateProgressUI(job) {
  const pct = Math.max(0, Math.min(100, Number(job.percent) || 0));
  progressSection.hidden = false;
  progressFill.style.width = `${pct}%`;
  progressTrack.setAttribute('aria-valuenow', String(Math.round(pct)));
  progressPercent.textContent = `${pct.toFixed(1)}%`;
  progressSpeed.textContent = `Speed: ${job.speed || '--'}`;
  progressEta.textContent = `ETA: ${job.eta || '--'}`;

  renderItemProgress(job.items);

  if (job.status === 'downloading' || job.status === 'queued') {
    progressStatus.dataset.state = 'downloading';
    progressStatus.textContent = 'Downloading...';
    failuresBox.hidden = true;
  } else if (job.status === 'packaging') {
    progressStatus.dataset.state = 'packaging';
    progressStatus.textContent = 'Creating ZIP...';
  } else if (job.status === 'completed') {
    progressStatus.dataset.state = 'completed';
    progressStatus.textContent = 'Completed';
    handleJobCompleted(job);
  } else if (job.status === 'cancelled') {
    progressStatus.dataset.state = 'cancelled';
    progressStatus.textContent = 'Cancelled';
    setDownloadingState(false);
    failuresBox.hidden = true;
  } else if (job.status === 'error') {
    progressStatus.dataset.state = 'error';
    progressStatus.textContent = 'Failed';
    setDownloadingState(false);
    renderFailures(job.failures);
    showError(job.error || 'Download failed.');
  }
}

function closeEventSource() {
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
}

selectAllCheckbox.addEventListener('change', () => {
  const checked = selectAllCheckbox.checked;
  const checkboxes = playlistItems.querySelectorAll('input[type="checkbox"]');
  for (const cb of checkboxes) {
    cb.checked = checked;
  }
  updatePlaylistSelectionState();
});

fetchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  clearSaveStatus();

  const url = urlInput.value.trim();
  if (!url) {
    showError('Enter a YouTube URL.');
    urlInput.focus();
    return;
  }

  fetchBtn.disabled = true;
  fetchBtn.textContent = 'Fetching...';
  loadingBox.hidden = false;
  previewSection.hidden = true;
  downloadControls.hidden = true;

  try {
    const res = await fetch('/api/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to fetch video info.');
    }
    renderPreview(data);
  } catch (err) {
    fetchedInfo = null;
    previewSection.hidden = true;
    downloadControls.hidden = true;
    showError(err.message);
  } finally {
    loadingBox.hidden = true;
    fetchBtn.disabled = false;
    fetchBtn.textContent = 'Fetch';
  }
});

for (const radio of typeRadios) {
  radio.addEventListener('change', updateQualityOptions);
}

downloadBtn.addEventListener('click', async () => {
  clearError();
  clearSaveStatus();
  closeEventSource();
  pendingFileHandle = null;
  retryJobId = null;

  const url = urlInput.value.trim();
  if (!url) {
    showError('Enter a YouTube URL.');
    urlInput.focus();
    return;
  }

  let selectedItems;
  if (fetchedInfo?.type === 'playlist' && Array.isArray(fetchedInfo.items)) {
    const checkedBoxes = Array.from(
      playlistItems.querySelectorAll('input[type="checkbox"]:checked')
    );
    selectedItems = checkedBoxes
      .map((cb) => fetchedInfo.items[Number(cb.dataset.index)])
      .filter((item) => item && item.url)
      .map((item) => ({ id: item.id, title: item.title, url: item.url }));

    if (selectedItems.length === 0) {
      showError('Select at least one item to download.');
      return;
    }
  }

  const type = getSelectedType();
  const format = qualitySelect.value;
  const isMultiZip = Array.isArray(selectedItems) && selectedItems.length >= 2;
  const ext = isMultiZip ? 'zip' : type === 'audio' ? (format === 'mp3' ? 'mp3' : 'm4a') : 'mp4';

  const baseTitle =
    selectedItems && selectedItems.length === 1
      ? selectedItems[0].title
      : fetchedInfo?.title || 'download';
  const suggestedName = `${sanitizeClientFilename(baseTitle)}.${ext}`;

  // Call window.showSaveFilePicker synchronously in the click handler before any await
  if (typeof window.showSaveFilePicker === 'function') {
    const pickerPromise = window.showSaveFilePicker({
      suggestedName,
      types: [FILE_PICKER_TYPES[ext]],
    });
    try {
      pendingFileHandle = await pickerPromise;
    } catch (err) {
      if (err?.name === 'AbortError') {
        return;
      }
      pendingFileHandle = null;
    }
  }

  setDownloadingState(true);
  updateProgressUI({ status: 'downloading', percent: 0, speed: null, eta: null, items: [] });
  progressSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  try {
    const res = await fetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        title: fetchedInfo?.title,
        type,
        format,
        items: selectedItems,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to start download.');
    }

    activeJobId = data.jobId;
    activeEventSource = new EventSource(`/api/progress/${encodeURIComponent(activeJobId)}`);

    activeEventSource.onmessage = (msg) => {
      const job = JSON.parse(msg.data);
      updateProgressUI(job);
      if (job.status === 'completed' || job.status === 'cancelled' || job.status === 'error') {
        closeEventSource();
        activeJobId = null;
      }
    };

    activeEventSource.onerror = () => {
      closeEventSource();
      if (activeJobId) {
        setDownloadingState(false);
        showError('Lost connection to progress stream.');
        activeJobId = null;
      }
    };
  } catch (err) {
    setDownloadingState(false);
    progressSection.hidden = true;
    pendingFileHandle = null;
    showError(err.message);
  }
});

cancelBtn.addEventListener('click', async () => {
  if (!activeJobId) return;
  cancelBtn.disabled = true;

  try {
    const res = await fetch(`/api/cancel/${encodeURIComponent(activeJobId)}`, {
      method: 'POST',
    });
    const data = await res.json();
    if (res.ok && data.job) {
      updateProgressUI(data.job);
    }
  } catch (err) {
    showError(err.message || 'Failed to cancel download.');
  } finally {
    closeEventSource();
    activeJobId = null;
    pendingFileHandle = null;
    setDownloadingState(false);
  }
});

retrySaveBtn.addEventListener('click', async () => {
  if (!retryJobId) return;
  clearError();
  if (pendingFileHandle) {
    await saveWithFileHandle(retryJobId, pendingFileHandle);
  } else {
    triggerFallbackDownload(retryJobId, '');
  }
});

updateQualityOptions();
