const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Sanitize a filename for safe cross-platform filesystem and ZIP usage.
 * @param {string} name
 * @param {string} [fallback='download']
 * @returns {string}
 */
export function sanitizeFilename(name, fallback = 'download') {
  if (typeof name !== 'string') return fallback;

  // Strip path separators, control chars, and Windows-illegal characters
  let clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');

  if (!clean || clean === '.' || clean === '..') {
    clean = fallback;
  }

  if (WINDOWS_RESERVED.test(clean)) {
    clean = `_${clean}`;
  }

  if (clean.length > 150) {
    const extIdx = clean.lastIndexOf('.');
    if (extIdx > 0 && clean.length - extIdx <= 10) {
      const ext = clean.slice(extIdx);
      clean = clean.slice(0, 150 - ext.length).trimEnd() + ext;
    } else {
      clean = clean.slice(0, 150).trimEnd();
    }
  }

  return clean;
}

