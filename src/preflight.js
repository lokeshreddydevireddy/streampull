import { spawn } from 'node:child_process';

const REQUIRED_TOOLS = [
  { name: 'yt-dlp', bin: 'yt-dlp', args: ['--version'] },
  { name: 'ffmpeg', bin: 'ffmpeg', args: ['-version'] },
  { name: 'deno', bin: 'deno', args: ['--version'] },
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
  lines.push('Note: yt-dlp uses yt-dlp-ejs and Deno as its JavaScript runtime for YouTube extraction.');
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

