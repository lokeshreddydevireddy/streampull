import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Download, Film, FolderDown, Loader2, Music, X } from "lucide-react";
import { gsap } from "gsap";
import GlassFolder, { type FolderFile } from "@/components/ui/glass-folder-cards";
import { GlassyShell } from "@/components/ui/glassy-dashboard";

type MediaType = "video" | "audio";

interface MediaItem {
  id: string | null;
  title: string;
  duration: number | null;
  url: string | null;
  thumbnail: string | null;
}

interface MediaInfo {
  type: "video" | "playlist";
  title: string;
  thumbnail: string | null;
  duration?: number | null;
  items: MediaItem[];
}

interface JobItemProgress {
  index: number;
  id: string | null;
  title: string;
  status: "queued" | "downloading" | "completed" | "error" | "cancelled";
  percent: number;
  speed: string | null;
  eta: string | null;
  filename: string | null;
  error: string | null;
}

interface JobFailure {
  index: number;
  title: string;
  error: string;
}

interface JobState {
  id: string;
  status: "queued" | "downloading" | "packaging" | "completed" | "cancelled" | "error";
  percent: number;
  speed: string | null;
  eta: string | null;
  filename: string | null;
  error: string | null;
  items: JobItemProgress[];
  failures: JobFailure[];
}

interface SavePickerHandle {
  name: string;
  createWritable: () => Promise<WritableStream>;
}

declare global {
  interface Window {
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<SavePickerHandle>;
  }
}

const QUALITY_OPTIONS: Record<MediaType, Array<{ value: string; label: string }>> = {
  video: [
    { value: "best", label: "Best available (MP4)" },
    { value: "1080p", label: "1080p (MP4)" },
    { value: "720p", label: "720p (MP4)" },
    { value: "480p", label: "480p (MP4)" },
  ],
  audio: [
    { value: "m4a", label: "M4A (default)" },
    { value: "mp3", label: "MP3" },
  ],
};

const FILE_PICKER_TYPES: Record<string, { description: string; accept: Record<string, string[]> }> = {
  mp4: { description: "MP4 Video", accept: { "video/mp4": [".mp4"] } },
  m4a: { description: "M4A Audio", accept: { "audio/mp4": [".m4a"] } },
  mp3: { description: "MP3 Audio", accept: { "audio/mpeg": [".mp3"] } },
  zip: { description: "ZIP Archive", accept: { "application/zip": [".zip"] } },
};

function sanitizeClientFilename(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return (clean || "download").slice(0, 120);
}

function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || Number.isNaN(seconds) || seconds < 0) {
    return "Duration unknown";
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

// Mirrors the ALLOWED_HOSTS set in src/config.js — no server round-trip needed
const ALLOWED_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

function validateYouTubeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Enter a YouTube URL.";
  try {
    const { hostname } = new URL(trimmed);
    if (!ALLOWED_HOSTS.has(hostname)) {
      return "Only YouTube URLs are supported (youtube.com, youtu.be).";
    }
    return null; // valid
  } catch {
    return "Enter a valid URL (e.g. https://www.youtube.com/watch?v=…).";
  }
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [url, setUrl] = useState("");
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());

  const [mediaType, setMediaType] = useState<MediaType>("video");
  const [quality, setQuality] = useState("best");

  const [job, setJob] = useState<JobState | null>(null);
  const [saveMessage, setSaveMessage] = useState<{ text: string; success: boolean } | null>(null);
  const [canRetrySave, setCanRetrySave] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const pendingFileHandleRef = useRef<SavePickerHandle | null>(null);
  const retryJobIdRef = useRef<string | null>(null);
  const progressRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<HTMLElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fix 3: inline validation error shown without hitting the server
  const [urlValidationError, setUrlValidationError] = useState<string | null>(null);

  const isDownloading = job?.status === "downloading" || job?.status === "queued" || job?.status === "packaging";

  // Fix 2: brief opacity fade when major state changes (fetch result or download start)
  const triggerTransition = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.style.opacity = "0.85";
    setTimeout(() => { el.style.opacity = "1"; }, 150);
  }, []);

  // Fix 3: 300ms debounce URL validation — shows error without server round-trip
  const handleUrlChange = useCallback((raw: string) => {
    setUrl(raw);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      if (!raw.trim()) {
        setUrlValidationError(null);
        return;
      }
      const err = validateYouTubeUrl(raw);
      setUrlValidationError(err);
    }, 300);
  }, []);

  useEffect(() => {
    setQuality(QUALITY_OPTIONS[mediaType][0].value);
  }, [mediaType]);

  useEffect(() => {
    if (!info || info.type !== "playlist" || !selectAllRef.current) return;
    const total = info.items.length;
    const count = selectedIndices.size;
    selectAllRef.current.checked = total > 0 && count === total;
    selectAllRef.current.indeterminate = count > 0 && count < total;
  }, [info, selectedIndices]);

  useEffect(() => {
    if (!info || !controlsRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.fromTo(
      controlsRef.current,
      { y: 12, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.35, ease: "power2.out", clearProps: "transform,opacity" }
    );
  }, [info]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const closeEventSource = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  };

  const triggerFallbackDownload = (jobId: string, filename: string | null) => {
    const link = document.createElement("a");
    link.href = `/api/file/${encodeURIComponent(jobId)}`;
    link.download = filename || "";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setSaveMessage({
      text: `Download started (${filename || "file"}). Check your browser's Downloads folder.`,
      success: true,
    });
  };

  const saveWithFileHandle = async (jobId: string, handle: SavePickerHandle) => {
    retryJobIdRef.current = jobId;
    setSaveMessage({ text: "Saving file...", success: false });
    setCanRetrySave(false);

    try {
      const response = await fetch(`/api/file/${encodeURIComponent(jobId)}`);
      if (!response.ok || !response.body) {
        throw new Error(`Failed to fetch file (HTTP ${response.status}).`);
      }
      const writable = await handle.createWritable();
      await response.body.pipeTo(writable);
      setSaveMessage({ text: `Saved as ${handle.name}`, success: true });
      setCanRetrySave(false);
      pendingFileHandleRef.current = null;
      retryJobIdRef.current = null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Save failed.";
      setError(`Could not save file: ${msg}`);
      setSaveMessage({ text: "Save failed. You can retry saving the file.", success: false });
      setCanRetrySave(true);
    }
  };

  const handleFetch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaveMessage(null);
    setCanRetrySave(false);
    setFolderOpen(false);

    // Fix 3: validate client-side before hitting the server
    const trimmed = url.trim();
    const validationErr = validateYouTubeUrl(trimmed);
    if (validationErr) {
      setError(validationErr);
      setUrlValidationError(validationErr);
      return;
    }
    setUrlValidationError(null);

    // Fix 2: trigger fade as fetch begins
    triggerTransition();
    setFetching(true);
    setInfo(null);

    try {
      const res = await fetch("/api/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to fetch media info.");
      }

      const mediaInfo = data as MediaInfo;
      triggerTransition(); // fade as results arrive
      setInfo(mediaInfo);
      if (mediaInfo.type === "playlist") {
        setSelectedIndices(new Set(mediaInfo.items.map((_, idx) => idx)));
      } else {
        setSelectedIndices(new Set([0]));
      }
    } catch (err) {
      setInfo(null);
      setError(err instanceof Error ? err.message : "Failed to fetch media info.");
    } finally {
      setFetching(false);
    }
  };

  const handleToggleAll = (checked: boolean) => {
    if (!info || info.type !== "playlist") return;
    setSelectedIndices(checked ? new Set(info.items.map((_, idx) => idx)) : new Set());
  };

  const handleToggleItem = (index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleDownload = async () => {
    setError(null);
    setSaveMessage(null);
    setCanRetrySave(false);
    setFolderOpen(false);
    closeEventSource();
    pendingFileHandleRef.current = null;
    retryJobIdRef.current = null;

    const trimmed = url.trim();
    if (!trimmed || !info) {
      setError("Fetch a YouTube URL first.");
      return;
    }

    let selectedItems: Array<{ id: string | null; title: string; url: string }> | undefined;
    if (info.type === "playlist") {
      selectedItems = info.items
        .filter((_, idx) => selectedIndices.has(idx))
        .filter((item): item is MediaItem & { url: string } => Boolean(item.url))
        .map((item) => ({ id: item.id, title: item.title, url: item.url }));

      if (selectedItems.length === 0) {
        setError("Select at least one item to download.");
        return;
      }
    }

    const isMultiZip = Array.isArray(selectedItems) && selectedItems.length >= 2;
    const ext = isMultiZip ? "zip" : mediaType === "audio" ? (quality === "mp3" ? "mp3" : "m4a") : "mp4";
    const baseTitle =
      selectedItems && selectedItems.length === 1 ? selectedItems[0].title : info.title || "download";
    const suggestedName = `${sanitizeClientFilename(baseTitle)}.${ext}`;

    // Call showSaveFilePicker synchronously from the click handler before any await
    if (typeof window.showSaveFilePicker === "function") {
      const pickerPromise = window.showSaveFilePicker({
        suggestedName,
        types: [FILE_PICKER_TYPES[ext]],
      });
      try {
        pendingFileHandleRef.current = await pickerPromise;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        pendingFileHandleRef.current = null;
      }
    }

    setJob({
      id: "pending",
      status: "downloading",
      percent: 0,
      speed: null,
      eta: null,
      filename: null,
      error: null,
      items: [],
      failures: [],
    });

    requestAnimationFrame(() => {
      progressRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    try {
      const res = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmed,
          title: info.title,
          type: mediaType,
          format: quality,
          items: selectedItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to start download.");
      }

      const jobId = data.jobId as string;
      activeJobIdRef.current = jobId;
      const es = new EventSource(`/api/progress/${encodeURIComponent(jobId)}`);
      eventSourceRef.current = es;

      es.onmessage = (msg) => {
        const nextJob = JSON.parse(msg.data) as JobState;
        setJob(nextJob);

        if (nextJob.status === "completed") {
          closeEventSource();
          activeJobIdRef.current = null;
          setFolderOpen(true);

          if (pendingFileHandleRef.current) {
            void saveWithFileHandle(nextJob.id, pendingFileHandleRef.current);
          } else {
            triggerFallbackDownload(nextJob.id, nextJob.filename);
          }
        } else if (nextJob.status === "cancelled" || nextJob.status === "error") {
          closeEventSource();
          activeJobIdRef.current = null;
          if (nextJob.status === "error") {
            setError(nextJob.error || "Download failed.");
          }
        }
      };

      es.onerror = () => {
        closeEventSource();
        if (activeJobIdRef.current) {
          activeJobIdRef.current = null;
          setError("Lost connection to progress stream.");
        }
      };
    } catch (err) {
      setJob(null);
      pendingFileHandleRef.current = null;
      setError(err instanceof Error ? err.message : "Failed to start download.");
    }
  };

  const handleCancel = async () => {
    const jobId = activeJobIdRef.current;
    if (!jobId) return;

    try {
      const res = await fetch(`/api/cancel/${encodeURIComponent(jobId)}`, { method: "POST" });
      const data = await res.json();
      if (res.ok && data.job) {
        setJob(data.job as JobState);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel download.");
    } finally {
      closeEventSource();
      activeJobIdRef.current = null;
      pendingFileHandleRef.current = null;
    }
  };

  const handleRetrySave = async () => {
    const jobId = retryJobIdRef.current;
    if (!jobId) return;
    setError(null);
    if (pendingFileHandleRef.current) {
      await saveWithFileHandle(jobId, pendingFileHandleRef.current);
    } else {
      triggerFallbackDownload(jobId, job?.filename ?? null);
    }
  };

  const folderFiles: FolderFile[] = useMemo(() => {
    if (!info) return [];
    const extLabel = mediaType === "audio" ? quality.toUpperCase() : "MP4";
    if (info.type === "playlist") {
      return info.items
        .filter((_, idx) => selectedIndices.has(idx))
        .map((item) => ({
          name: item.title,
          meta: item.duration != null ? `${extLabel} · ${formatDuration(item.duration)}` : extLabel,
        }));
    }
    return [
      {
        name: info.title,
        meta: info.duration != null ? `${extLabel} · ${formatDuration(info.duration)}` : extLabel,
        image: info.thumbnail || undefined,
      },
    ];
  }, [info, selectedIndices, mediaType, quality]);

  const folderKey = useMemo(
    () => `${info?.title ?? "empty"}-${folderFiles.map((f) => f.name).join("|")}-${job?.status ?? "idle"}`,
    [info?.title, folderFiles, job?.status]
  );

  return (
    <GlassyShell
      theme={theme}
      onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
    >
      <div
        ref={stageRef}
        className="grid grid-cols-1 gap-4 md:grid-cols-[1.15fr_0.85fr] md:items-start"
        style={{ transition: "opacity 0.15s ease" }}
      >
        {/* Left column: URL input, Fetch, Preview & Playlist selection */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="gd-panel">
            <form onSubmit={handleFetch} className="flex flex-col gap-2" noValidate>
              <label htmlFor="url-input" className="text-xs font-bold tracking-wide uppercase opacity-80">
                YouTube URL
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="url-input"
                  type="url"
                  className={`gd-input flex-1${urlValidationError ? " border-[var(--gd-coral)]" : ""}`}
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={url}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  disabled={fetching || isDownloading}
                  autoComplete="off"
                  aria-describedby={urlValidationError ? "url-error" : undefined}
                  aria-invalid={!!urlValidationError}
                  required
                />
                <button
                  type="submit"
                  className="gd-primary sm:w-auto"
                  disabled={fetching || isDownloading}
                >
                  {fetching ? <Loader2 size={15} className="animate-spin" /> : null}
                  {fetching ? "Fetching..." : "Fetch"}
                </button>
              </div>
              {/* Fix 3: instant client-side validation message, no server needed */}
              {urlValidationError && !fetching && (
                <p id="url-error" role="alert" className="flex items-center gap-1.5 text-xs text-[var(--gd-coral)]">
                  <AlertCircle size={12} className="shrink-0" />
                  {urlValidationError}
                </p>
              )}
            </form>

            {fetching && (
              <div
                role="status"
                aria-live="polite"
                className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)] px-3 py-2 text-xs text-[var(--gd-muted)]"
              >
                <Loader2 size={14} className="animate-spin" />
                <span>Fetching video or playlist metadata...</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                aria-live="polite"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--gd-coral)]/35 bg-[var(--gd-coral)]/10 px-3 py-2.5 text-xs font-semibold text-[var(--gd-coral)]"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </section>

          {info && (
            <section className="gd-panel flex flex-col gap-3" aria-label="Media preview">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                {info.thumbnail && (
                  <img
                    src={info.thumbnail}
                    alt={`Thumbnail for ${info.title}`}
                    className="aspect-video w-full shrink-0 rounded-xl border border-[var(--gd-line)] object-cover sm:w-44"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <h1 className="text-base font-bold leading-snug break-words">{info.title}</h1>
                  <p className="mt-1 text-xs text-[var(--gd-muted)]">
                    {info.type === "playlist"
                      ? `Playlist · ${info.items.length} item${info.items.length === 1 ? "" : "s"}`
                      : `Duration · ${formatDuration(info.duration)}`}
                  </p>
                </div>
              </div>

              {info.type === "playlist" && info.items.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)]">
                  <div className="flex items-center justify-between border-b border-[var(--gd-line)] bg-[var(--gd-card)] px-3 py-2 text-xs">
                    <label className="flex cursor-pointer items-center gap-2 font-semibold">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        className="accent-[var(--gd-teal)]"
                        onChange={(e) => handleToggleAll(e.target.checked)}
                        disabled={isDownloading}
                      />
                      <span>Select all</span>
                    </label>
                    <span className="text-[var(--gd-muted)]">
                      {selectedIndices.size} of {info.items.length} selected
                    </span>
                  </div>

                  <ul className="max-h-60 divide-y divide-[var(--gd-line)] overflow-y-auto">
                    {info.items.map((item, idx) => (
                      <li key={`${item.id ?? idx}-${idx}`}>
                        <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-[var(--gd-raised)]">
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <input
                              type="checkbox"
                              className="shrink-0 accent-[var(--gd-teal)]"
                              checked={selectedIndices.has(idx)}
                              onChange={() => handleToggleItem(idx)}
                              disabled={isDownloading}
                            />
                            <span className="truncate">{item.title}</span>
                          </span>
                          {item.duration != null && (
                            <span className="shrink-0 text-[11px] text-[var(--gd-muted)]">
                              {formatDuration(item.duration)}
                            </span>
                          )}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right column: Options, Download/Cancel, Progress, and GlassFolder results */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Pre-fetch placeholder — only on desktop (hidden on mobile where it stacks below the form) */}
          {!info && !fetching && (
            <section className="gd-panel hidden md:flex flex-col justify-center gap-5 py-10" aria-hidden="true">
              <p className="text-xs font-bold tracking-wide uppercase opacity-60 mb-1">How it works</p>
              {[
                { step: "1", label: "Paste a URL", detail: "YouTube video or playlist link" },
                { step: "2", label: "Fetch & choose", detail: "Select type, quality, and items" },
                { step: "3", label: "Download", detail: "Saved directly to your disk" },
              ].map(({ step, label, detail }) => (
                <div key={step} className="flex items-start gap-3">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                    style={{ background: "var(--gd-teal)", color: "#fff" }}
                  >
                    {step}
                  </span>
                  <div>
                    <div className="text-sm font-semibold leading-tight">{label}</div>
                    <div className="text-xs text-[var(--gd-muted)] mt-0.5">{detail}</div>
                  </div>
                </div>
              ))}
              <div
                className="mt-2 rounded-xl border border-[var(--gd-line)] px-3 py-2.5 text-xs text-[var(--gd-muted)]"
                style={{ background: "var(--gd-inner)" }}
              >
                Supports single videos, shorts, and full playlists.
                <br />
                Playlists download up to 3 items in parallel and are saved as a ZIP.
              </div>
            </section>
          )}

          {info && (
            <section ref={controlsRef} className="gd-panel flex flex-col gap-4" aria-label="Download options">
              <div className="flex flex-col gap-3">
                <fieldset className="border-0 p-0">
                  <legend className="mb-1.5 text-xs font-bold tracking-wide uppercase opacity-80">
                    Type
                  </legend>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Media type">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mediaType === "video"}
                      disabled={isDownloading}
                      onClick={() => setMediaType("video")}
                      className={
                        mediaType === "video"
                          ? "gd-primary w-full"
                          : "gd-secondary w-full"
                      }
                    >
                      <Film size={14} />
                      <span>Video (MP4)</span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mediaType === "audio"}
                      disabled={isDownloading}
                      onClick={() => setMediaType("audio")}
                      className={
                        mediaType === "audio"
                          ? "gd-primary w-full"
                          : "gd-secondary w-full"
                      }
                    >
                      <Music size={14} />
                      <span>Audio</span>
                    </button>
                  </div>
                </fieldset>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="quality-select" className="text-xs font-bold tracking-wide uppercase opacity-80">
                    Quality
                  </label>
                  <select
                    id="quality-select"
                    className="gd-input gd-select"
                    value={quality}
                    onChange={(e) => setQuality(e.target.value)}
                    disabled={isDownloading}
                  >
                    {QUALITY_OPTIONS[mediaType].map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="gd-primary flex-1"
                  onClick={handleDownload}
                  disabled={isDownloading}
                >
                  <Download size={15} />
                  <span>{isDownloading ? "Downloading..." : "Download"}</span>
                </button>

                {isDownloading && (
                  <button type="button" className="gd-secondary" onClick={handleCancel}>
                    <X size={15} />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </section>
          )}

          {job && (
            <section ref={progressRef} className="gd-panel flex flex-col gap-3" aria-label="Download progress">
              <div className="flex items-center justify-between text-xs font-bold">
                <span
                  className={
                    job.status === "completed"
                      ? "text-[var(--gd-teal)]"
                      : job.status === "error"
                      ? "text-[var(--gd-coral)]"
                      : "text-[var(--gd-ink)]"
                  }
                >
                  {job.status === "packaging"
                    ? "Creating ZIP..."
                    : job.status === "completed"
                    ? "Completed"
                    : job.status === "cancelled"
                    ? "Cancelled"
                    : job.status === "error"
                    ? "Failed"
                    : "Downloading..."}
                </span>
                <span>{(Number(job.percent) || 0).toFixed(1)}%</span>
              </div>

              <div
                className="h-2 w-full overflow-hidden rounded-full bg-[var(--gd-track)]"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Number(job.percent) || 0)}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${Math.max(0, Math.min(100, Number(job.percent) || 0))}%`,
                    backgroundColor:
                      job.status === "error" ? "var(--gd-coral)" : "var(--gd-teal)",
                  }}
                />
              </div>

              <div className="flex justify-between text-[11px] text-[var(--gd-muted)]">
                <span>Speed: {job.speed || "--"}</span>
                <span>ETA: {job.eta || "--"}</span>
              </div>

              {job.items.length > 1 && (
                <ul className="max-h-40 divide-y divide-[var(--gd-line)] overflow-y-auto rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)]">
                  {job.items.map((item) => (
                    <li key={item.index} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
                      <span className="truncate">{item.title}</span>
                      <span
                        className={
                          item.status === "error"
                            ? "shrink-0 font-semibold text-[var(--gd-coral)]"
                            : item.status === "completed"
                            ? "shrink-0 font-semibold text-[var(--gd-teal)]"
                            : "shrink-0 text-[var(--gd-muted)]"
                        }
                      >
                        {item.status === "completed"
                          ? "Done"
                          : item.status === "error"
                          ? "Failed"
                          : item.status === "cancelled"
                          ? "Cancelled"
                          : item.status === "downloading"
                          ? `${Math.round(item.percent)}%`
                          : "Queued"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {job.failures.length > 0 && (
                <div className="rounded-xl border border-[var(--gd-coral)]/35 bg-[var(--gd-coral)]/10 px-3 py-2 text-xs text-[var(--gd-coral)]">
                  <div className="font-semibold">Failed items ({job.failures.length}):</div>
                  <ul className="mt-1 list-disc pl-4">
                    {job.failures.map((f) => (
                      <li key={f.index}>
                        {f.title}: {f.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {saveMessage && (
                <div
                  role="status"
                  aria-live="polite"
                  className={
                    saveMessage.success
                      ? "flex items-center gap-2 rounded-xl border border-[var(--gd-teal)]/35 bg-[var(--gd-teal)]/10 px-3 py-2 text-xs font-semibold text-[var(--gd-teal)]"
                      : "rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)] px-3 py-2 text-xs text-[var(--gd-muted)]"
                  }
                >
                  {saveMessage.success ? <CheckCircle2 size={14} className="shrink-0" /> : null}
                  <span>{saveMessage.text}</span>
                </div>
              )}

              {canRetrySave && (
                <button type="button" className="gd-secondary" onClick={handleRetrySave}>
                  Retry save
                </button>
              )}
            </section>
          )}

          {info && folderFiles.length > 0 && (
            <section className="gd-panel flex flex-col items-center gap-3 overflow-hidden" aria-label="Results folder">
              <div className="flex w-full items-center justify-between text-xs font-bold tracking-wide uppercase opacity-80">
                <span className="flex items-center gap-1.5">
                  <FolderDown size={14} />
                  <span>Results</span>
                </span>
                <span className="font-normal normal-case text-[var(--gd-muted)]">
                  {job?.status === "completed" ? "Ready" : "Selected"}
                </span>
              </div>

              <GlassFolder
                key={folderKey}
                label={info.type === "playlist" ? info.title : "Download"}
                meta={
                  job?.status === "completed" && job.filename
                    ? job.filename
                    : `${folderFiles.length} file${folderFiles.length === 1 ? "" : "s"}`
                }
                tone={theme}
                art="ember"
                action="none"
                files={folderFiles}
                open={folderOpen}
                onOpenChange={setFolderOpen}
                width={264}
              />
            </section>
          )}
        </div>
      </div>
    </GlassyShell>
  );
}

