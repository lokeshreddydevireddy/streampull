import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZipArchive } from 'archiver';
import express from 'express';
import open from 'open';
import { DIST_DIR, DOWNLOAD_DIR, EXTENSION_DIR, HOST, PORT } from './config.js';
import { formatInstallInstructions, runPreflight } from './preflight.js';
import { createApiRouter } from './routes/api.js';
import { createJobManager } from './services/jobManager.js';
import { getMediaInfo } from './services/mediaInfo.js';
import { setJsRuntime, setYtDlpCommand } from './services/ytdlp.js';

/**
 * Create the configured Express application.
 */
export function createApp({ jobManager = createJobManager(), getInfoFn = getMediaInfo } = {}) {
  const app = express();
  app.use(express.json());
  app.use(express.static(DIST_DIR));
  app.use('/api', createApiRouter({ jobManager, getInfoFn }));

  // The browser extension, zipped on demand so users can "Load unpacked" it.
  app.get('/extension.zip', (_req, res) => {
    if (!fs.existsSync(EXTENSION_DIR)) {
      res.status(404).json({ error: 'Extension files are not available.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="streampull-extension.zip"');
    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', () => res.destroy());
    archive.pipe(res);
    archive.directory(EXTENSION_DIR, 'streampull-extension');
    archive.finalize();
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

export async function startServer() {
  if (process.env.SKIP_PREFLIGHT !== '1') {
    const preflight = await runPreflight();
    if (!preflight.ok) {
      console.error(formatInstallInstructions(preflight.missing));
      process.exit(1);
    }
    setYtDlpCommand(preflight.ytDlp);
    setJsRuntime(preflight.jsRuntime);
  }

  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
  const app = createApp();
  const url = `http://${HOST}:${PORT}`;

  return new Promise((resolve) => {
    const server = app.listen(PORT, HOST, async () => {
      console.log(`Server listening at ${url}`);
      const isDocker = process.env.DOCKER === '1' || fs.existsSync('/.dockerenv');
      if (process.env.NO_OPEN !== '1' && !process.argv.includes('--no-open') && !isDocker) {
        try {
          await open(url);
        } catch (err) {
          console.warn(`Could not open browser automatically: ${err.message}`);
        }
      }
      resolve(server);
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startServer();
}
