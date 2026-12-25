import type { PlatformId } from "./platforms";

export type MediaType = "video" | "audio";

export interface MediaItem {
  id: string | null;
  title: string;
  artist?: string | null;
  duration: number | null;
  url: string | null;
  thumbnail: string | null;
}

export interface MediaInfo {
  type: "video" | "playlist";
  platform: PlatformId;
  title: string;
  artist?: string | null;
  thumbnail: string | null;
  duration?: number | null;
  carousel?: boolean;
  carouselCount?: number;
  items: MediaItem[];
}

export type ItemStatus = "queued" | "downloading" | "completed" | "error" | "cancelled";

export interface JobItemProgress {
  index: number;
  id: string | null;
  title: string;
  status: ItemStatus;
  phase: "matching" | "downloading" | "tagging" | null;
  percent: number;
  speed: string | null;
  eta: string | null;
  filename: string | null;
  error: string | null;
}

export interface JobFailure {
  index: number;
  title: string;
  error: string;
}

export interface JobState {
  id: string;
  status: "queued" | "downloading" | "packaging" | "completed" | "cancelled" | "error";
  platform?: PlatformId;
  percent: number;
  speed: string | null;
  eta: string | null;
  filename: string | null;
  error: string | null;
  items: JobItemProgress[];
  failures: JobFailure[];
}

export interface QualityOption {
  value: string;
  label: string;
}

export function qualityOptions(platform: PlatformId, type: MediaType): QualityOption[] {
  if (type === "audio") {
    return [
      { value: "m4a", label: "M4A (AAC, default)" },
      { value: "mp3", label: "MP3 (most compatible)" },
    ];
  }
  if (platform === "instagram") return [{ value: "best", label: "Original quality (MP4)" }];
  return [
    { value: "best", label: "Best available (MP4)" },
    { value: "1080p", label: "1080p (MP4)" },
    { value: "720p", label: "720p (MP4)" },
    { value: "480p", label: "480p (MP4)" },
  ];
}

export function sanitizeClientFilename(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return (clean || "download").slice(0, 120);
}

export function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || Number.isNaN(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

export interface RecentEntry {
  url: string;
  title: string;
  platform: PlatformId;
  at: number;
}

const RECENT_KEY = "streampull.recent";

export function loadRecent(): RecentEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.url === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function saveRecent(entry: RecentEntry): RecentEntry[] {
  const next = [entry, ...loadRecent().filter((r) => r.url !== entry.url)].slice(0, 6);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable (private mode) - history is a nicety, not a requirement
  }
  return next;
}

export function clearRecent(): RecentEntry[] {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // ignore
  }
  return [];
}
