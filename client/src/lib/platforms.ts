export type PlatformId = "youtube" | "spotify" | "jiosaavn" | "instagram";

export interface PlatformInfo {
  id: PlatformId;
  label: string;
  tagline: string;
  example: string;
  audioOnly: boolean;
}

// Keep in sync with src/platforms/index.js - validated client-side so errors are instant.
export const PLATFORM_LIST: PlatformInfo[] = [
  {
    id: "youtube",
    label: "YouTube",
    tagline: "Videos, shorts & playlists",
    example: "https://www.youtube.com/watch?v=…",
    audioOnly: false,
  },
  {
    id: "spotify",
    label: "Spotify",
    tagline: "Tracks, albums & playlists",
    example: "https://open.spotify.com/track/…",
    audioOnly: true,
  },
  {
    id: "jiosaavn",
    label: "JioSaavn",
    tagline: "Songs, albums & playlists",
    example: "https://www.jiosaavn.com/song/…",
    audioOnly: true,
  },
  {
    id: "instagram",
    label: "Instagram",
    tagline: "Reels & video posts",
    example: "https://www.instagram.com/reel/…",
    audioOnly: false,
  },
];

export const PLATFORMS = Object.fromEntries(PLATFORM_LIST.map((p) => [p.id, p])) as Record<PlatformId, PlatformInfo>;

const HOSTS: Record<PlatformId, string[]> = {
  youtube: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"],
  spotify: ["open.spotify.com"],
  jiosaavn: ["jiosaavn.com", "www.jiosaavn.com", "saavn.com", "www.saavn.com"],
  instagram: ["instagram.com", "www.instagram.com", "instagr.am"],
};

const PATHS: Partial<Record<PlatformId, { re: RegExp; error: string }>> = {
  spotify: {
    re: /^\/(?:intl-[a-z-]+\/)?(track|playlist|album)\/[A-Za-z0-9]{22}\/?$/,
    error: "Paste a Spotify track, album or playlist link.",
  },
  jiosaavn: {
    re: /^\/(song|album|featured|s\/playlist|artist)\/[^/]+/,
    error: "Paste a JioSaavn song, album or playlist link.",
  },
  instagram: {
    re: /^\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+/,
    error: "Paste a link to a specific Instagram reel or video post.",
  },
};

export function hostPlatform(hostname: string): PlatformId | null {
  const host = hostname.toLowerCase();
  for (const p of PLATFORM_LIST) {
    if (HOSTS[p.id].includes(host)) return p.id;
  }
  return null;
}

/** Cheap detection used while typing (host only, no path rules). */
export function detectPlatform(raw: string): PlatformId | null {
  try {
    return hostPlatform(new URL(raw.trim()).hostname);
  } catch {
    return null;
  }
}

export function validateUrl(raw: string): { platform: PlatformId | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { platform: null, error: "Paste a YouTube, Spotify, JioSaavn or Instagram link." };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { platform: null, error: "That doesn't look like a link. Paste the full URL, starting with https://" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { platform: null, error: "Only http and https links are supported." };
  }

  const platform = hostPlatform(url.hostname);
  if (!platform) {
    return { platform: null, error: "Unsupported site. Use YouTube, Spotify, JioSaavn or Instagram." };
  }

  const rule = PATHS[platform];
  if (rule && !rule.re.test(url.pathname)) return { platform, error: rule.error };
  return { platform, error: null };
}
