import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { checkRequiredTools, formatInstallInstructions } from '../src/preflight.js';
import { createApp } from '../src/server.js';
import { createJobManager } from '../src/services/jobManager.js';
import { buildDownloadArgs } from '../src/services/ytdlp.js';
import { sanitizeFilename } from '../src/utils/sanitizeFilename.js';
import { validateYouTubeUrl } from '../src/utils/validateUrl.js';

function createMockSpawn(state) {
  return (bin, args, options) => {
    assert.equal(bin, 'yt-dlp');
    assert.equal(options.shell, false);
    const dashDashIdx = args.indexOf('--');
    assert.notEqual(dashDashIdx, -1);
    assert.equal(dashDashIdx, args.length - 2);

    const url = args[args.length - 1];
    const outIdx = args.indexOf('-o');
    const outputTemplate = args[outIdx + 1];
    const outputDir = path.dirname(outputTemplate);

    state.active += 1;
    if (state.active > state.maxActive) {
      state.maxActive = state.active;
    }

    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killed = false;
    child.kill = () => {
      if (!child.killed) {
        child.killed = true;
        state.killed += 1;
        state.active = Math.max(0, state.active - 1);
        queueMicrotask(() => child.emit('close', null));
      }
      return true;
    };

    if (state.mode === 'complete') {
      setTimeout(() => {
        child.stdout.write('[download]  50.0% of   10.00MiB at    2.00MiB/s ETA 00:02\n');
      }, 10);

      setTimeout(() => {
        state.active = Math.max(0, state.active - 1);
        if (url.includes('fail-item')) {
          child.stderr.write('ERROR: Video unavailable\n');
          child.stdout.end();
          child.stderr.end();
          child.emit('close', 1);
          return;
        }

        const ext = args.includes('--audio-format')
          ? args[args.indexOf('--audio-format') + 1]
          : 'mp4';
        const slug = url.split('v=')[1] || 'sample-video';
        fs.writeFileSync(path.join(outputDir, `${slug}.${ext}`), `dummy-${ext}-${slug}`);
        child.stdout.write('[download] 100.0% of   10.00MiB at    2.50MiB/s ETA 00:00\n');
        child.stdout.end();
        child.stderr.end();
        child.emit('close', 0);
      }, 30);
    } else if (state.mode === 'hang') {
      setTimeout(() => {
        child.stdout.write('[download]  10.0% of   10.00MiB at    1.00MiB/s ETA 00:09\n');
      }, 10);
    }

    return child;
  };
}

describe('URL validation & yt-dlp args', () => {
  it('accepts youtube.com and youtu.be URLs and rejects others', () => {
    assert.equal(validateYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').valid, true);
    assert.equal(validateYouTubeUrl('https://youtu.be/dQw4w9WgXcQ').valid, true);
    assert.equal(validateYouTubeUrl('https://music.youtube.com/watch?v=123').valid, true);

    assert.equal(validateYouTubeUrl('https://example.com/watch?v=123').valid, false);
    assert.equal(validateYouTubeUrl('file:///etc/passwd').valid, false);
    assert.equal(validateYouTubeUrl('javascript:alert(1)').valid, false);
    assert.equal(validateYouTubeUrl('https://user:pass@youtube.com/watch?v=1').valid, false);
    assert.equal(validateYouTubeUrl('').valid, false);
  });

  it('builds safe yt-dlp args with deno runtime and -- before URL', () => {
    const videoArgs = buildDownloadArgs({
      type: 'video',
      format: '720p',
      outputTemplate: '/tmp/%(title)s.%(ext)s',
      url: 'https://youtu.be/abc',
    });
    assert.ok(videoArgs.includes('--js-runtimes'));
    assert.ok(videoArgs.includes('deno'));
    assert.ok(videoArgs.includes('mp4'));
    assert.equal(videoArgs[videoArgs.length - 2], '--');
    assert.equal(videoArgs[videoArgs.length - 1], 'https://youtu.be/abc');

    const audioArgs = buildDownloadArgs({
      type: 'audio',
      outputTemplate: '/tmp/%(title)s.%(ext)s',
      url: 'https://youtu.be/abc',
    });
    assert.equal(audioArgs[audioArgs.indexOf('--audio-format') + 1], 'm4a');
    assert.equal(audioArgs[audioArgs.length - 2], '--');
  });
  it('sanitizes filenames safely across OSes', () => {
    assert.equal(sanitizeFilename('My: Video <Test>?.mp4'), 'My_ Video _Test__.mp4');
    assert.equal(sanitizeFilename('CON.mp4'), '_CON.mp4');
    assert.equal(sanitizeFilename('...   '), 'download');
  });
});

describe('Preflight checks', () => {
  it('reports missing tools and formats OS-specific install steps', async () => {
    const res = await checkRequiredTools([
      { name: 'yt-dlp', bin: 'nonexistent-binary-xyz-123', args: ['--version'] },
    ]);
    assert.equal(res.ok, false);
    assert.deepEqual(res.missing, ['yt-dlp']);

    assert.match(formatInstallInstructions(['yt-dlp', 'ffmpeg', 'deno'], 'win32'), /winget/);
    assert.match(formatInstallInstructions(['yt-dlp', 'ffmpeg', 'deno'], 'darwin'), /brew/);
    assert.match(formatInstallInstructions(['yt-dlp', 'ffmpeg', 'deno'], 'linux'), /deno\.land/);
  });
});

describe('Backend API endpoints', () => {
  let tempDir;
  let server;
  let baseUrl;
  const spawnState = { mode: 'complete', active: 0, maxActive: 0, killed: 0 };

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dl-test-'));
    const jobManager = createJobManager({
      downloadDir: tempDir,
      spawnFn: (...args) => createMockSpawn(spawnState)(...args),
    });

    const getInfoFn = async (url) => {
      if (url.includes('playlist')) {
        return {
          type: 'playlist',
          title: 'Test Playlist',
          thumbnail: 'https://i.ytimg.com/vi/1/hqdefault.jpg',
          items: [{ id: '1', title: 'Track 1', duration: 120, url, thumbnail: null }],
        };
      }
      return {
        type: 'video',
        title: 'Test Video',
        thumbnail: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
        duration: 60,
        items: [{ id: 'abc', title: 'Test Video', duration: 60, url, thumbnail: null }],
      };
    };

    const app = createApp({ jobManager, getInfoFn });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('GET / serves the frontend index.html', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const html = await res.text();
    assert.match(html, /YouTube Downloader/);
  });

  it('GET /api/health returns ok', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('POST /api/info validates URL and returns metadata', async () => {
    const bad = await fetch(`${baseUrl}/api/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://evil.example/video' }),
    });
    assert.equal(bad.status, 400);

    const good = await fetch(`${baseUrl}/api/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=abc' }),
    });
    assert.equal(good.status, 200);
    const data = await good.json();
    assert.equal(data.type, 'video');
    assert.equal(data.title, 'Test Video');
  });

  it('POST /api/download -> GET /api/progress/:id (SSE) -> GET /api/file/:id', async () => {
    spawnState.mode = 'complete';
    const invalidFormat = await fetch(`${baseUrl}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://youtu.be/abc', type: 'video', format: '8k' }),
    });
    assert.equal(invalidFormat.status, 400);

    const startRes = await fetch(`${baseUrl}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=abc', type: 'audio', format: 'mp3' }),
    });
    assert.equal(startRes.status, 202);
    const { jobId } = await startRes.json();
    assert.ok(jobId);

    const sseRes = await fetch(`${baseUrl}/api/progress/${jobId}`);
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type'), /text\/event-stream/);
    const sseText = await sseRes.text();
    assert.match(sseText, /"status":"completed"/);
    assert.match(sseText, /"filename":"abc\.mp3"/);

    const fileRes = await fetch(`${baseUrl}/api/file/${jobId}`);
    assert.equal(fileRes.status, 200);
    assert.match(fileRes.headers.get('content-disposition'), /attachment/);
    assert.equal(await fileRes.text(), 'dummy-mp3-abc');

    // Temp directory should be cleaned up after download completes
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fs.existsSync(path.join(tempDir, jobId)), false);
  });

  it('downloads playlist items with max 3 parallel, continues on failure, and zips successes', async () => {
    spawnState.mode = 'complete';
    spawnState.active = 0;
    spawnState.maxActive = 0;

    const items = [
      { id: '1', title: 'Track 1', url: 'https://www.youtube.com/watch?v=v1' },
      { id: '2', title: 'Track 2', url: 'https://www.youtube.com/watch?v=fail-item' },
      { id: '3', title: 'Track 3', url: 'https://www.youtube.com/watch?v=v3' },
      { id: '4', title: 'Track 4', url: 'https://www.youtube.com/watch?v=v4' },
      { id: '5', title: 'Track 5', url: 'https://www.youtube.com/watch?v=v5' },
    ];

    const startRes = await fetch(`${baseUrl}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.youtube.com/playlist?list=PL123',
        title: 'My: Playlist',
        type: 'video',
        format: '720p',
        items,
      }),
    });
    assert.equal(startRes.status, 202);
    const { jobId } = await startRes.json();

    const sseRes = await fetch(`${baseUrl}/api/progress/${jobId}`);
    const sseText = await sseRes.text();
    assert.match(sseText, /"status":"completed"/);
    assert.ok(spawnState.maxActive <= 3, `Expected max 3 concurrent, got ${spawnState.maxActive}`);

    const statusRes = await fetch(`${baseUrl}/api/progress/${jobId}?mode=json`);
    const statusData = await statusRes.json();
    assert.equal(statusData.failures.length, 1);
    assert.equal(statusData.failures[0].title, 'Track 2');
    assert.equal(statusData.filename, 'My_ Playlist.zip');

    const fileRes = await fetch(`${baseUrl}/api/file/${jobId}`);
    assert.equal(fileRes.status, 200);
    const zipBytes = Buffer.from(await fileRes.arrayBuffer());
    assert.equal(zipBytes.subarray(0, 2).toString(), 'PK');

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fs.existsSync(path.join(tempDir, jobId)), false);
  });

  it('produces a ZIP when 2+ playlist items are selected even if only 1 succeeds', async () => {
    spawnState.mode = 'complete';
    const items = [
      { id: '1', title: 'Track 1', url: 'https://www.youtube.com/watch?v=only-ok' },
      { id: '2', title: 'Track 2', url: 'https://www.youtube.com/watch?v=fail-item' },
    ];

    const startRes = await fetch(`${baseUrl}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.youtube.com/playlist?list=PLtwo',
        title: 'Two Items',
        type: 'video',
        format: '720p',
        items,
      }),
    });
    assert.equal(startRes.status, 202);
    const { jobId } = await startRes.json();

    const sseRes = await fetch(`${baseUrl}/api/progress/${jobId}`);
    await sseRes.text();

    const statusRes = await fetch(`${baseUrl}/api/progress/${jobId}?mode=json`);
    const statusData = await statusRes.json();
    assert.equal(statusData.status, 'completed');
    assert.equal(statusData.filename, 'Two Items.zip');
    assert.equal(statusData.failures.length, 1);

    const fileRes = await fetch(`${baseUrl}/api/file/${jobId}`);
    assert.equal(fileRes.status, 200);
    const zipBytes = Buffer.from(await fileRes.arrayBuffer());
    assert.equal(zipBytes.subarray(0, 2).toString(), 'PK');
  });

  it('preserves temp file if transfer aborts so retry succeeds', async () => {
    spawnState.mode = 'complete';
    const startRes = await fetch(`${baseUrl}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=retry1', type: 'audio', format: 'm4a' }),
    });
    const { jobId } = await startRes.json();
    await (await fetch(`${baseUrl}/api/progress/${jobId}`)).text();

    // Abort mid-request using AbortController
    const ac = new AbortController();
    const abortedPromise = fetch(`${baseUrl}/api/file/${jobId}`, { signal: ac.signal }).catch(() => {});
    ac.abort();
    await abortedPromise;
    await new Promise((r) => setTimeout(r, 30));

    // Retry should still succeed because temp file was not deleted on failed transfer
    const retryRes = await fetch(`${baseUrl}/api/file/${jobId}`);
    assert.equal(retryRes.status, 200);
    assert.equal(await retryRes.text(), 'dummy-m4a-retry1');

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fs.existsSync(path.join(tempDir, jobId)), false);
  });

  it('GET /api/progress/:id and GET /api/file/:id block invalid/traversal IDs', async () => {
    const pRes = await fetch(`${baseUrl}/api/progress/..%2F..%2Fetc%2Fpasswd`);
    assert.equal(pRes.status, 404);

    const fRes = await fetch(`${baseUrl}/api/file/not-a-uuid`);
    assert.equal(fRes.status, 404);
  });

  it('POST /api/cancel/:id cancels all active playlist processes', async () => {
    spawnState.mode = 'hang';
    spawnState.killed = 0;

    const items = [
      { id: '1', title: 'T1', url: 'https://www.youtube.com/watch?v=1' },
      { id: '2', title: 'T2', url: 'https://www.youtube.com/watch?v=2' },
      { id: '3', title: 'T3', url: 'https://www.youtube.com/watch?v=3' },
      { id: '4', title: 'T4', url: 'https://www.youtube.com/watch?v=4' },
    ];

    const startRes = await fetch(`${baseUrl}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://www.youtube.com/playlist?list=PLcancel',
        type: 'video',
        format: '1080p',
        items,
      }),
    });
    assert.equal(startRes.status, 202);
    const { jobId } = await startRes.json();

    await new Promise((r) => setTimeout(r, 25));

    const cancelRes = await fetch(`${baseUrl}/api/cancel/${jobId}`, { method: 'POST' });
    assert.equal(cancelRes.status, 200);
    const { job } = await cancelRes.json();
    assert.equal(job.status, 'cancelled');
    assert.equal(spawnState.killed, 3);

    const statusRes = await fetch(`${baseUrl}/api/progress/${jobId}?mode=json`);
    const statusData = await statusRes.json();
    assert.equal(statusData.status, 'cancelled');
    assert.equal(fs.existsSync(path.join(tempDir, jobId)), false);
  });
});

