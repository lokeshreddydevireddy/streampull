import { spawn } from 'node:child_process';

const REQUIRED_TOOLS = [
  { name: 'yt-dlp', bin: 'yt-dlp', args: ['--version'] },
  { name: 'ffmpeg', bin: 'ffmpeg', args: ['-version'] },
];

// Ways to launch yt-dlp, in order. pip installs on Windows often leave yt-dlp off PATH,
// but "python -m yt_dlp" still works.
const YTDLP_CANDIDATES = [
  ...(process.env.YTDLP_BIN ? [{ bin: process.env.YTDLP_BIN, prefix: [] }] : []),
  { bin: 'yt-dlp', prefix: [] },
  { bin: 'python', prefix: ['-m', 'yt_dlp'] },
  { bin: 'python3', prefix: ['-m', 'yt_dlp'] },
  { bin: 'py', prefix: ['-m', 'yt_dlp'] },
];

/**
 * Check whether a CLI binary is executable on PATH without using a shell.
 * @param {string} bin
 * @param {string[]} args
 * @returns {Promise<boolean>}
 */
function checkBinary(bin, args) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      shell: false,
      stdio: 'ignore',
    });

    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

/**
 * Find a working way to launch yt-dlp.
 * @returns {Promise<{ bin: string, prefix: string[] } | null>}
 */
export async function detectYtDlpCommand(candidates = YTDLP_CANDIDATES) {
  for (const candidate of candidates) {
    if (await checkBinary(candidate.bin, [...candidate.prefix, '--version'])) return candidate;
  }
  return null;
}

/**
 * Pick the JavaScript runtime yt-dlp uses for YouTube: Deno if installed,
 * otherwise the Node.js that is already running this server (no extra install).
 */
export async function detectJsRuntime() {
  if (process.env.JS_RUNTIME) return process.env.JS_RUNTIME;
  if (await checkBinary('deno', ['--version'])) return 'deno';
  return `node:${process.execPath}`;
}

/**
 * Run all startup checks.
 * @returns {Promise<{ ok: boolean, missing: string[], ytDlp: object | null, jsRuntime: string }>}
 */
export async function runPreflight() {
  const [ytDlp, ffmpegOk, jsRuntime] = await Promise.all([
    detectYtDlpCommand(),
    checkBinary('ffmpeg', ['-version']),
    detectJsRuntime(),
  ]);
  const missing = [];
  if (!ytDlp) missing.push('yt-dlp');
  if (!ffmpegOk) missing.push('ffmpeg');
  return { ok: missing.length === 0, missing, ytDlp, jsRuntime };
}

/**
 * Build OS-specific installation instructions for missing tools.
 * @param {string[]} missing
 * @param {NodeJS.Platform} platform
 * @returns {string}
 */
export function formatInstallInstructions(missing, platform = process.platform) {
  const lines = [
    `Missing required tool(s): ${missing.join(', ')}`,
    'Please install the missing dependencies and restart:',
    '',
  ];

  const instructionsByPlatform = {
    win32: {
      'yt-dlp': '  - yt-dlp (with yt-dlp-ejs): winget install yt-dlp.yt-dlp  (or: pip install -U "yt-dlp[default]")',
      ffmpeg: '  - ffmpeg: winget install Gyan.FFmpeg',
      deno: '  - deno: winget install DenoLand.Deno',
    },
    darwin: {
      'yt-dlp': '  - yt-dlp (with yt-dlp-ejs): brew install yt-dlp  (or: pip install -U "yt-dlp[default]")',
      ffmpeg: '  - ffmpeg: brew install ffmpeg',
      deno: '  - deno: brew install deno',
    },
    linux: {
      'yt-dlp': '  - yt-dlp (with yt-dlp-ejs): pip install -U "yt-dlp[default]"  (or your distro package manager)',
      ffmpeg: '  - ffmpeg: sudo apt install ffmpeg  (or dnf/pacman equivalent)',
      deno: '  - deno: curl -fsSL https://deno.land/install.sh | sh',
    },
  };

  const osMap = instructionsByPlatform[platform] || instructionsByPlatform.linux;
  for (const tool of missing) {
    lines.push(osMap[tool] || `  - ${tool}`);
  }

  lines.push('');
  lines.push('Note: Deno is optional. Without it StreamPull uses its own Node.js as the JavaScript runtime for YouTube.');
  return lines.join('\n');
}

/**
 * Verify all required external tools are installed.
 * @param {typeof REQUIRED_TOOLS} tools
 * @returns {Promise<{ ok: boolean, missing: string[] }>}
 */
export async function checkRequiredTools(tools = REQUIRED_TOOLS) {
  const results = await Promise.all(
    tools.map(async (tool) => ({
      name: tool.name,
      available: await checkBinary(tool.bin, tool.args),
    }))
  );

  const missing = results.filter((r) => !r.available).map((r) => r.name);
  return { ok: missing.length === 0, missing };
}

