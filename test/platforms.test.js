import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { validateMediaUrl } from '../src/platforms/index.js';
import { createApp } from '../src/server.js';
import { createJobManager } from '../src/services/jobManager.js';
import { getSpotifyInfo, getTrackMeta, pickBestMatch, scoreCandidate } from '../src/services/spotify.js';
import { buildDownloadArgs, friendlyError, normalizeMetadata } from '../src/services/ytdlp.js';

const TRACK_ID = '4cOdK2wGLETKBW3PvgPWqT';
const ALBUM_ID = '4LH4d3cOWNNsVw41Gqt2kv';

function embedHtml(entity) {
  const data = { props: { pageProps: { state: { data: { entity } } } } };
  return `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></html>`;
}

function fakeSpotifyFetch(calls = []) {
  return async (url) => {
    calls.push(url);
    if (url.includes(`/track/${TRACK_ID}`)) {
      return new Response(
        embedHtml({
          type: 'track',
          id: TRACK_ID,
          uri: `spotify:track:${TRACK_ID}`,
          title: 'Never Gonna Give You Up',
          artists: [{ name: 'Rick Astley' }],
          duration: 213560,
          visualIdentity: { image: [{ url: 'https://img/small.jpg', maxWidth: 64 }, { url: 'https://img/big.jpg', maxWidth: 640 }] },
        })
      );
    }
    if (url.includes(`/album/${ALBUM_ID}`)) {
      return new Response(
        embedHtml({
          type: 'album',
          name: 'Test Album',
          subtitle: 'Test Artist',
          coverArt: { sources: [{ url: 'https://img/cover.jpg', width: 300 }] },
          trackList: [
            { uri: `spotify:track:${TRACK_ID}`, title: 'Song One', subtitle: 'Test Artist', duration: 200000 },
            { uri: 'spotify:track:AAAAAAAAAAAAAAAAAAAAAA', title: 'Song Two', subtitle: 'Test Artist', duration: 180000 },
            { uri: 'spotify:episode:ignored', title: 'Not a track', subtitle: 'x', duration: 1 },
          ],
        })
      );
    }
    return new Response('nope', { status: 404 });
  };
}

describe('Platform URL validation', () => {
  it('detects every supported platform and normalizes URLs', () => {
    const yt = validateMediaUrl('https://youtu.be/dQw4w9WgXcQ');
    assert.deepEqual([yt.valid, yt.platform, yt.kind], [true, 'youtube', 'video']);

    const track = validateMediaUrl(`https://open.spotify.com/track/${TRACK_ID}?si=abc123`);
    assert.deepEqual([track.valid, track.platform, track.kind], [true, 'spotify', 'track']);
    assert.equal(track.url, `https://open.spotify.com/track/${TRACK_ID}`);

    const album = validateMediaUrl(`https://open.spotify.com/intl-de/album/${ALBUM_ID}`);
    assert.deepEqual([album.valid, album.platform, album.kind], [true, 'spotify', 'album']);

    const song = validateMediaUrl('https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk');
    assert.deepEqual([song.valid, song.platform, song.kind], [true, 'jiosaavn', 'track']);
    assert.equal(validateMediaUrl('https://www.jiosaavn.com/album/x/y').kind, 'playlist');

    const reel = validateMediaUrl('https://www.instagram.com/reel/Chunk8-jurw/?igsh=tracking');
    assert.deepEqual([reel.valid, reel.platform, reel.kind], [true, 'instagram', 'reel']);
    assert.equal(reel.url, 'https://www.instagram.com/reel/Chunk8-jurw/');
  });

  it('rejects unsupported pages, hosts and schemes', () => {
    for (const bad of [
      'https://open.spotify.com/artist/0gxyHStUsqpMadRV0Di1Qt',
      'https://open.spotify.com/track/short',
      'https://www.instagram.com/someuser/',
      'https://www.jiosaavn.com/',
      'https://evil.example/reel/abc',
      'https://youtube.com.evil.example/watch?v=1',
      'ftp://youtube.com/watch?v=1',
      'https://user:pw@open.spotify.com/track/' + TRACK_ID,
      '',
      null,
    ]) {
      assert.equal(validateMediaUrl(bad).valid, false, `should reject ${bad}`);
    }
  });

  it('can require a specific platform (used for playlist items)', () => {
    assert.equal(validateMediaUrl('https://youtu.be/abc', { platform: 'spotify' }).valid, false);
    assert.equal(validateMediaUrl(`https://open.spotify.com/track/${TRACK_ID}`, { platform: 'spotify' }).valid, true);
  });
});

describe('yt-dlp arguments per platform', () => {
  const base = { outputTemplate: '/tmp/%(title)s.%(ext)s', url: 'https://example.test/x' };

  it('only passes a JS runtime for YouTube', () => {
    assert.ok(buildDownloadArgs({ ...base, platform: 'youtube' }).includes('--js-runtimes'));
    assert.ok(!buildDownloadArgs({ ...base, platform: 'instagram' }).includes('--js-runtimes'));
    assert.ok(!buildDownloadArgs({ ...base, type: 'audio', platform: 'jiosaavn' }).includes('--js-runtimes'));
  });

  it('uses a generic selector for Instagram and always ends with -- url', () => {
    const args = buildDownloadArgs({ ...base, platform: 'instagram', format: 'best' });
    assert.equal(args[args.indexOf('-f') + 1], 'bv*+ba/b');
    assert.equal(args[args.indexOf('--merge-output-format') + 1], 'mp4');
    assert.deepEqual(args.slice(-2), ['--', base.url]);
  });

  it('extracts, tags and covers audio downloads', () => {
    const args = buildDownloadArgs({ ...base, type: 'audio', format: 'mp3', platform: 'jiosaavn' });
    assert.equal(args[args.indexOf('--audio-format') + 1], 'mp3');
    assert.ok(args.includes('--embed-metadata'));
    assert.ok(args.includes('--embed-thumbnail'));
  });
});

describe('Friendly yt-dlp errors', () => {
  it('explains Instagram login walls', () => {
    const msg = friendlyError('ERROR: [Instagram] abc: Requested content is not available, rate-limit reached or login required', 'instagram', 1);
    assert.match(msg, /cookies/i);
  });

  it('keeps the useful part of unknown errors', () => {
    assert.equal(friendlyError('WARNING: x\nERROR: [youtube] abc: Something odd happened', 'youtube', 1), 'Something odd happened');
    assert.match(friendlyError('', 'youtube', 7), /code 7/);
  });
});

describe('Metadata normalization', () => {
  it('names Instagram reels from the caption and flags carousels', () => {
    const single = normalizeMetadata(
      { id: 'a', title: 'Video by bob', description: 'Sunset at the beach\n#tags', uploader: 'bob', duration: 12, thumbnail: 't.jpg' },
      'https://www.instagram.com/reel/a/',
      'instagram'
    );
    assert.equal(single.title, 'Sunset at the beach');
    assert.equal(single.type, 'video');
    assert.equal(single.carousel, false);

    const carousel = normalizeMetadata(
      { _type: 'playlist', id: 'p', title: 'Post', uploader: 'bob', entries: [{ id: '1', thumbnail: 'x' }, { id: '2' }] },
      'https://www.instagram.com/p/p/',
      'instagram'
    );
    assert.equal(carousel.carousel, true);
    assert.equal(carousel.carouselCount, 2);
    assert.equal(carousel.items.length, 1);
  });

  it('maps JioSaavn albums to playlists with artists', () => {
    const info = normalizeMetadata(
      {
        _type: 'playlist',
        title: 'Album',
        entries: [{ id: '1', title: 'Song', url: 'https://www.jiosaavn.com/song/a/b', artists: ['A', 'B'] }],
      },
      'https://www.jiosaavn.com/album/a/b',
      'jiosaavn'
    );
    assert.equal(info.type, 'playlist');
    assert.equal(info.items[0].artist, 'A, B');
    assert.equal(info.items[0].url, 'https://www.jiosaavn.com/song/a/b');
  });
});

describe('Spotify service', () => {
  it('reads a track from the embed page', async () => {
    const info = await getSpotifyInfo(`https://open.spotify.com/track/${TRACK_ID}`, { fetchFn: fakeSpotifyFetch() });
    assert.equal(info.type, 'video');
    assert.equal(info.title, 'Never Gonna Give You Up');
    assert.equal(info.artist, 'Rick Astley');
    assert.equal(info.duration, 214);
    assert.equal(info.thumbnail, 'https://img/big.jpg');
    assert.equal(info.items[0].title, 'Rick Astley - Never Gonna Give You Up');
  });

  it('expands albums into tracks and skips non-track entries', async () => {
    const info = await getSpotifyInfo(`https://open.spotify.com/album/${ALBUM_ID}`, { fetchFn: fakeSpotifyFetch() });
    assert.equal(info.type, 'playlist');
    assert.equal(info.title, 'Test Album');
    assert.deepEqual(
      info.items.map((i) => i.title),
      ['Test Artist - Song One', 'Test Artist - Song Two']
    );
    assert.equal(info.items[1].url, 'https://open.spotify.com/track/AAAAAAAAAAAAAAAAAAAAAA');
  });

  it('caches track metadata so downloads do not refetch', async () => {
    const calls = [];
    const fetchFn = fakeSpotifyFetch(calls);
    await getSpotifyInfo(`https://open.spotify.com/album/${ALBUM_ID}`, { fetchFn });
    const before = calls.length;
    const meta = await getTrackMeta('https://open.spotify.com/track/AAAAAAAAAAAAAAAAAAAAAA', { fetchFn });
    assert.equal(meta.title, 'Song Two');
    assert.equal(calls.length, before);
  });

  it('reports missing or private pages clearly', async () => {
    await assert.rejects(
      getSpotifyInfo('https://open.spotify.com/playlist/BBBBBBBBBBBBBBBBBBBBBB', { fetchFn: fakeSpotifyFetch() }),
      /not found/i
    );
  });

  it('prefers the official audio with a matching duration over covers and live versions', () => {
    const meta = { title: 'Tum Hi Ho', artist: 'Arijit Singh', durationSec: 262 };
    const entries = [
      { id: 'live', title: 'Tum Hi Ho (Live at Concert)', channel: 'Fan Channel', duration: 340, view_count: 9e6 },
      { id: 'cover', title: 'Tum Hi Ho - Cover by Someone', channel: 'Someone', duration: 255, view_count: 1e5 },
      { id: 'topic', title: 'Tum Hi Ho', channel: 'Arijit Singh - Topic', duration: 262, view_count: 5e5 },
      { id: 'long', title: 'Tum Hi Ho Arijit Singh 1 hour', channel: 'Loops', duration: 3600, view_count: 1e7 },
    ];
    assert.equal(pickBestMatch(meta, entries).id, 'topic');
    assert.ok(scoreCandidate(meta, entries[2]) > scoreCandidate(meta, entries[0]));
    assert.equal(pickBestMatch(meta, []), null);
  });
});

describe('Multi-platform download API', () => {
  let tempDir;
  let server;
  let baseUrl;
  const spawned = [];
  const tagged = [];

  function spawnFn(bin, args) {
    const url = args[args.length - 1];
    const outputTemplate = args[args.indexOf('-o') + 1];
    spawned.push({ url, args });
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => true;
    setTimeout(() => {
      const ext = args.includes('--audio-format') ? args[args.indexOf('--audio-format') + 1] : 'mp4';
      const name = path.basename(outputTemplate).replace('.%(ext)s', '').replace('%(title).150B', 'generic').replace(/%%/g, '%');
      fs.writeFileSync(path.join(path.dirname(outputTemplate), `${name}.${ext}`), 'data');
      child.stdout.end();
      child.stderr.end();
      child.emit('close', 0);
    }, 10);
    return child;
  }

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampull-platforms-'));
    const jobManager = createJobManager({
      downloadDir: tempDir,
      spawnFn,
      resolveSpotify: async (trackUrl) => ({
        meta: { title: 'Song One', artist: 'Test Artist', durationSec: 200, thumbnail: 'https://img/cover.jpg', url: trackUrl },
        match: { url: 'https://www.youtube.com/watch?v=MATCHED1', title: 'Song One' },
      }),
      tagFn: async (filePath, tags) => {
        tagged.push({ filePath, tags });
        return true;
      },
    });
    const app = createApp({
      jobManager,
      getInfoFn: async (url, opts) => ({ type: 'video', title: 'T', thumbnail: null, duration: 1, items: [{ url }], seenPlatform: opts.platform }),
    });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const post = (route, body) =>
    fetch(`${baseUrl}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  async function waitForJob(jobId) {
    for (let i = 0; i < 100; i++) {
      const job = await (await fetch(`${baseUrl}/api/progress/${jobId}?mode=json`)).json();
      if (['completed', 'error', 'cancelled'].includes(job.status)) return job;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('job did not finish');
  }

  it('GET /extension.zip serves the browser extension as a zip with a valid manifest', async () => {
    const res = await fetch(`${baseUrl}/extension.zip`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.subarray(0, 2).toString(), 'PK');
    const text = bytes.toString('latin1');
    for (const name of ['manifest.json', 'popup.html', 'popup.js', 'background.js', 'lib.js']) {
      assert.ok(text.includes(`streampull-extension/${name}`), `${name} missing from zip`);
    }
    const manifest = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.permissions.includes('downloads'));
  });

  it('POST /api/info accepts every platform and reports which one it detected', async () => {
    for (const [url, platform] of [
      ['https://www.youtube.com/watch?v=abc', 'youtube'],
      [`https://open.spotify.com/track/${TRACK_ID}`, 'spotify'],
      ['https://www.jiosaavn.com/song/a/b', 'jiosaavn'],
      ['https://www.instagram.com/reel/abc/', 'instagram'],
    ]) {
      const res = await post('/api/info', { url });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.platform, platform);
      assert.equal(data.seenPlatform, platform);
    }
    assert.equal((await post('/api/info', { url: 'https://evil.example/x' })).status, 400);
  });

  it('forces audio for Spotify and JioSaavn and rejects video requests', async () => {
    const res = await post('/api/download', { url: `https://open.spotify.com/track/${TRACK_ID}`, type: 'video' });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /audio only/i);

    const ok = await post('/api/download', { url: 'https://www.jiosaavn.com/song/a/b' });
    assert.equal(ok.status, 202);
    assert.equal((await ok.json()).job.type, 'audio');
  });

  it('rejects Instagram quality presets and unfetched collections', async () => {
    const q = await post('/api/download', { url: 'https://www.instagram.com/reel/abc/', type: 'video', format: '720p' });
    assert.equal(q.status, 400);

    const album = await post('/api/download', { url: `https://open.spotify.com/album/${ALBUM_ID}` });
    assert.equal(album.status, 400);
    assert.match((await album.json()).error, /fetch the playlist first/i);
  });

  it('rejects playlist items from another platform', async () => {
    const res = await post('/api/download', {
      url: `https://open.spotify.com/album/${ALBUM_ID}`,
      items: [{ id: '1', title: 'x', url: 'https://www.youtube.com/watch?v=abc' }],
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /Spotify/);
  });

  it('downloads a Spotify track by matching it to YouTube, then tags the file', async () => {
    spawned.length = 0;
    tagged.length = 0;
    const res = await post('/api/download', { url: `https://open.spotify.com/track/${TRACK_ID}`, type: 'audio', format: 'mp3' });
    assert.equal(res.status, 202);
    const job = await waitForJob((await res.json()).jobId);

    assert.equal(job.status, 'completed');
    assert.equal(job.filename, 'Test Artist - Song One.mp3');
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].url, 'https://www.youtube.com/watch?v=MATCHED1');
    assert.ok(spawned[0].args.includes('--js-runtimes'), 'matched downloads run as YouTube');
    assert.equal(tagged.length, 1);
    assert.deepEqual(
      { title: tagged[0].tags.title, artist: tagged[0].tags.artist, coverUrl: tagged[0].tags.coverUrl },
      { title: 'Song One', artist: 'Test Artist', coverUrl: 'https://img/cover.jpg' }
    );
  });

  it('names Instagram downloads after the caption', async () => {
    const res = await post('/api/download', { url: 'https://www.instagram.com/reel/abc/', title: 'Sunset at the beach', type: 'video', format: 'best' });
    assert.equal(res.status, 202);
    const job = await waitForJob((await res.json()).jobId);
    assert.equal(job.status, 'completed');
    assert.equal(job.filename, 'Sunset at the beach.mp4');
    assert.ok(!spawned.at(-1).args.includes('--js-runtimes'));
  });

  it('reports a Spotify matching failure per item without crashing the job', async () => {
    const failing = createJobManager({
      downloadDir: tempDir,
      spawnFn,
      resolveSpotify: async () => {
        throw new Error('No YouTube match found.');
      },
    });
    const job = failing.createJob({
      url: `https://open.spotify.com/track/${TRACK_ID}`,
      type: 'audio',
      format: 'm4a',
      platform: 'spotify',
    });
    for (let i = 0; i < 100 && failing.getJob(job.id).status === 'downloading'; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const done = failing.getJob(job.id);
    assert.equal(done.status, 'error');
    assert.match(done.error, /No YouTube match/);
  });
});
