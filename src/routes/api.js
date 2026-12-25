import express from 'express';
import { AUDIO_FORMATS, VIDEO_FORMATS } from '../config.js';
import { PLATFORMS } from '../platforms/index.js';
import { getMediaInfo } from '../services/mediaInfo.js';
import { validateMediaUrl } from '../utils/validateUrl.js';

const TERMINAL_STATES = new Set(['completed', 'error', 'cancelled']);

/**
 * Create the /api Express router.
 * @param {{ jobManager: ReturnType<import('../services/jobManager.js').createJobManager>, getInfoFn?: typeof getMediaInfo }} deps
 */
export function createApiRouter({ jobManager, getInfoFn = getMediaInfo }) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/platforms', (_req, res) => {
    res.json(
      Object.entries(PLATFORMS).map(([id, platform]) => ({
        id,
        label: platform.label,
        audioOnly: platform.audioOnly,
      }))
    );
  });

  router.post('/info', async (req, res) => {
    const validation = validateMediaUrl(req.body?.url);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    try {
      const info = await getInfoFn(validation.url, { platform: validation.platform, kind: validation.kind });
      res.json({ ...info, platform: validation.platform });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  router.post('/download', (req, res) => {
    const validation = validateMediaUrl(req.body?.url);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const { platform } = validation;
    const audioOnly = PLATFORMS[platform].audioOnly;

    const type = req.body?.type ?? (audioOnly ? 'audio' : 'video');
    if (type !== 'video' && type !== 'audio') {
      res.status(400).json({ error: 'Invalid type. Must be "video" or "audio".' });
      return;
    }

    if (audioOnly && type !== 'audio') {
      res.status(400).json({ error: `${PLATFORMS[platform].label} downloads are audio only.` });
      return;
    }

    const defaultFormat = type === 'audio' ? 'm4a' : 'best';
    const format = req.body?.format ?? defaultFormat;

    if (type === 'video' && !Object.hasOwn(VIDEO_FORMATS, format)) {
      res.status(400).json({
        error: `Invalid video format. Must be one of: ${Object.keys(VIDEO_FORMATS).join(', ')}.`,
      });
      return;
    }

    if (type === 'video' && platform === 'instagram' && format !== 'best') {
      res.status(400).json({ error: 'Instagram videos are downloaded in their original quality ("best").' });
      return;
    }

    if (type === 'audio' && !AUDIO_FORMATS.has(format)) {
      res.status(400).json({
        error: `Invalid audio format. Must be one of: ${Array.from(AUDIO_FORMATS).join(', ')}.`,
      });
      return;
    }

    // Spotify / JioSaavn collections are expanded client-side into items; a bare collection URL cannot be downloaded.
    if (req.body?.items === undefined && validation.kind !== 'video' && validation.kind !== 'track' && validation.kind !== 'reel') {
      res.status(400).json({ error: 'Fetch the playlist first, then choose the items to download.' });
      return;
    }

    let validatedItems;
    if (req.body?.items !== undefined) {
      if (!Array.isArray(req.body.items) || req.body.items.length === 0) {
        res.status(400).json({ error: 'Select at least one item to download.' });
        return;
      }

      validatedItems = [];
      for (const item of req.body.items) {
        const itemValidation = validateMediaUrl(item?.url, { platform });
        if (!itemValidation.valid) {
          res.status(400).json({ error: `Invalid item URL: ${itemValidation.error}` });
          return;
        }
        validatedItems.push({
          id: typeof item.id === 'string' ? item.id : null,
          title: typeof item.title === 'string' ? item.title : undefined,
          url: itemValidation.url,
        });
      }
    }

    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const job = jobManager.createJob({
      url: validation.url,
      title,
      type,
      format,
      platform,
      items: validatedItems,
    });
    res.status(202).json({ jobId: job.id, job });
  });

  router.get('/progress/:id', (req, res) => {
    const job = jobManager.getJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    if (req.query.mode === 'json') {
      res.json(job);
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let unsubscribe = null;
    unsubscribe = jobManager.subscribe(req.params.id, (payload) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (TERMINAL_STATES.has(payload.status)) {
        unsubscribe?.();
        res.end();
      }
    });

    req.on('close', () => {
      unsubscribe?.();
    });
  });

  router.post('/cancel/:id', (req, res) => {
    const job = jobManager.cancelJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    res.json({ job });
  });

  router.get('/file/:id', (req, res) => {
    const file = jobManager.getDownloadFile(req.params.id);
    if (!file) {
      res.status(404).json({ error: 'File not available.' });
      return;
    }

    res.on('finish', () => {
      jobManager.cleanupJob(req.params.id);
    });

    res.download(file.filePath, file.filename, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to send file.' });
      }
    });
  });

  return router;
}

