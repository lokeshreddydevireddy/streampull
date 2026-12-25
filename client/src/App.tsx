import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Film,
  FolderDown,
  Headphones,
  Link2,
  Loader2,
  Music,
  X,
} from "lucide-react";
import { gsap } from "gsap";
import GlassFolder, { type FolderFile } from "@/components/ui/glass-folder-cards";
import { GlassyShell } from "@/components/ui/glassy-dashboard";
import { ExtensionCard } from "@/components/ExtensionCard";
import { PlatformChips } from "@/components/PlatformChips";
import { PlatformIcon } from "@/components/PlatformIcon";
import { RecentList } from "@/components/RecentList";
import {
  clearRecent,
  formatDuration,
  loadRecent,
  qualityOptions,
  sanitizeClientFilename,
  saveRecent,
  type JobItemProgress,
  type JobState,
  type MediaInfo,
  type MediaItem,
  type MediaType,
  type RecentEntry,
} from "@/lib/media";
import { PLATFORMS, detectPlatform, validateUrl, type PlatformId } from "@/lib/platforms";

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

const FILE_PICKER_TYPES: Record<string, { description: string; accept: Record<string, string[]> }> = {
  mp4: { description: "MP4 Video", accept: { "video/mp4": [".mp4"] } },
  m4a: { description: "M4A Audio", accept: { "audio/mp4": [".m4a"] } },
  mp3: { description: "MP3 Audio", accept: { "audio/mpeg": [".mp3"] } },
  zip: { description: "ZIP Archive", accept: { "application/zip": [".zip"] } },
};

const THEME_KEY = "streampull.theme";

function initialTheme(): "light" | "dark" {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // storage blocked — fall through to the system preference
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function phaseLabel(item: JobItemProgress): string {
  if (item.status === "completed") return "Done";
  if (item.status === "error") return "Failed";
  if (item.status === "cancelled") return "Cancelled";
  if (item.status === "downloading") {
    if (item.phase === "matching") return "Matching…";
    if (item.phase === "tagging") return "Tagging…";
    return `${Math.round(item.percent)}%`;
  }
  return "Queued";
}

function jobStatusText(job: JobState): string {
  if (job.status === "packaging") return "Creating ZIP…";
  if (job.status === "completed") return "Completed";
  if (job.status === "cancelled") return "Cancelled";
  if (job.status === "error") return "Failed";
  if (job.items.length === 1) {
    const phase = job.items[0].phase;
    if (phase === "matching") return "Finding the best match…";
    if (phase === "tagging") return "Adding tags & cover art…";
  }
  return "Downloading…";
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(initialTheme);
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
  const [recent, setRecent] = useState<RecentEntry[]>(loadRecent);
  const [urlValidationError, setUrlValidationError] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const pendingFileHandleRef = useRef<SavePickerHandle | null>(null);
  const retryJobIdRef = useRef<string | null>(null);
  const progressRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<HTMLElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isDownloading = job?.status === "downloading" || job?.status === "queued" || job?.status === "packaging";
  const detected = useMemo(() => detectPlatform(url), [url]);
  const platform: PlatformId = info?.platform ?? "youtube";
  const audioOnly = info ? PLATFORMS[info.platform].audioOnly : false;
  const qualities = useMemo(() => qualityOptions(platform, mediaType), [platform, mediaType]);

  const triggerTransition = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.style.opacity = "0.85";
    setTimeout(() => {
      el.style.opacity = "1";
    }, 150);
  }, []);

  const handleUrlChange = useCallback((raw: string) => {
    setUrl(raw);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      setUrlValidationError(raw.trim() ? validateUrl(raw).error : null);
    }, 350);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (audioOnly) setMediaType("audio");
  }, [audioOnly, info]);

  useEffect(() => {
    setQuality(qualities[0].value);
  }, [qualities]);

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
    setSaveMessage({ text: "Saving file…", success: false });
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

  const startFetch = async (raw: string) => {
    setError(null);
    setSaveMessage(null);
    setCanRetrySave(false);
    setFolderOpen(false);

    const trimmed = raw.trim();
    const validation = validateUrl(trimmed);
    if (validation.error) {
      setUrlValidationError(validation.error);
      return;
    }
    setUrlValidationError(null);

    triggerTransition();
    setFetching(true);
    setInfo(null);
    setJob(null);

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
      triggerTransition();
      setInfo(mediaInfo);
      setUrl(trimmed);
      setSelectedIndices(
        mediaInfo.type === "playlist" ? new Set(mediaInfo.items.map((_, idx) => idx)) : new Set([0])
      );
    } catch (err) {
      setInfo(null);
      setError(err instanceof Error ? err.message : "Failed to fetch media info.");
    } finally {
      setFetching(false);
    }
  };

  const handleFetch = (e: FormEvent) => {
    e.preventDefault();
    void startFetch(url);
  };

  // Open a link handed over by the browser extension: /?url=<media link>
  useEffect(() => {
    const incoming = new URLSearchParams(window.location.search).get("url");
    if (!incoming) return;
    window.history.replaceState({}, "", window.location.pathname);
    setUrl(incoming);
    void startFetch(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text").trim();
    if (text && !validateUrl(text).error) {
      e.preventDefault();
      setUrl(text);
      setUrlValidationError(null);
      void startFetch(text);
    }
  };

  const handlePasteButton = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      setUrl(text);
      if (validateUrl(text).error) {
        setUrlValidationError(validateUrl(text).error);
      } else {
        setUrlValidationError(null);
        void startFetch(text);
      }
    } catch {
      setUrlValidationError("Clipboard access was blocked. Press Ctrl+V in the box instead.");
      inputRef.current?.focus();
    }
  };

  const handleClear = () => {
    setUrl("");
    setUrlValidationError(null);
    setError(null);
    inputRef.current?.focus();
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
      setError("Fetch a link first.");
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
    const ext = isMultiZip || info.carousel ? "zip" : mediaType === "audio" ? (quality === "mp3" ? "mp3" : "m4a") : "mp4";
    const baseTitle =
      selectedItems && selectedItems.length === 1
        ? selectedItems[0].title
        : info.type === "video"
          ? info.items[0]?.title || info.title
          : info.title || "download";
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
          title: info.type === "video" ? info.items[0]?.title || info.title : info.title,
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
          setRecent(saveRecent({ url: trimmed, title: info.title, platform: info.platform, at: Date.now() }));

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

  const handlePickChip = (id: PlatformId) => {
    setUrlValidationError(null);
    setError(null);
    inputRef.current?.focus();
    // Show the shape of link this platform expects without overwriting anything the user typed.
    if (!url.trim()) inputRef.current?.setAttribute("placeholder", PLATFORMS[id].example);
  };

  const handlePickRecent = (entry: RecentEntry) => {
    setUrl(entry.url);
    void startFetch(entry.url);
  };

  const folderFiles: FolderFile[] = useMemo(() => {
    if (!info) return [];
    const extLabel = info.carousel ? "ZIP" : mediaType === "audio" ? quality.toUpperCase() : "MP4";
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
        name: info.items[0]?.title || info.title,
        meta: info.duration != null ? `${extLabel} · ${formatDuration(info.duration)}` : extLabel,
        image: info.thumbnail || undefined,
      },
    ];
  }, [info, selectedIndices, mediaType, quality]);

  const folderKey = useMemo(
    () => `${info?.title ?? "empty"}-${folderFiles.map((f) => f.name).join("|")}-${job?.status ?? "idle"}`,
    [info?.title, folderFiles, job?.status]
  );

  const thumbShape =
    info?.platform === "spotify" || info?.platform === "jiosaavn"
      ? "aspect-square w-28 sm:w-32"
      : info?.platform === "instagram"
        ? "aspect-[9/16] w-24 sm:w-28"
        : "aspect-video w-full sm:w-44";

  const showLanding = !info && !fetching;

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
        {/* Left column: link input, preview, track list */}
        <div className="flex min-w-0 flex-col gap-4">
          {showLanding && (
            <div className="sp-hero px-1 pt-1">
              <h1>Download from anywhere. Keep it forever.</h1>
              <p>
                Paste a link from YouTube, Spotify, JioSaavn or Instagram. StreamPull runs on your own computer — no
                ads, no waiting, and the file is saved straight to your disk.
              </p>
            </div>
          )}

          <section className="gd-panel flex flex-col gap-3">
            <form onSubmit={handleFetch} className="flex flex-col gap-2" noValidate>
              <label htmlFor="url-input" className="text-xs font-bold tracking-wide uppercase opacity-80">
                Link
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="sp-input-wrap">
                  <span className="sp-input-icon">
                    {detected ? <PlatformIcon id={detected} size={20} /> : <Link2 size={17} />}
                  </span>
                  <input
                    id="url-input"
                    ref={inputRef}
                    type="url"
                    className={`gd-input${urlValidationError ? " border-[var(--gd-coral)]" : ""}`}
                    placeholder="Paste a YouTube, Spotify, JioSaavn or Instagram link"
                    value={url}
                    onChange={(e) => handleUrlChange(e.target.value)}
                    onPaste={handlePaste}
                    disabled={fetching || isDownloading}
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby={urlValidationError ? "url-error" : undefined}
                    aria-invalid={!!urlValidationError}
                    required
                  />
                  {url && !fetching && !isDownloading && (
                    <button type="button" className="sp-input-clear" onClick={handleClear} aria-label="Clear link">
                      <X size={15} />
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="gd-secondary"
                    onClick={handlePasteButton}
                    disabled={fetching || isDownloading}
                    title="Paste from clipboard and fetch"
                  >
                    <ClipboardPaste size={15} />
                    <span>Paste</span>
                  </button>
                  <button
                    type="submit"
                    className="gd-primary flex-1 sm:flex-none"
                    disabled={fetching || isDownloading || !url.trim()}
                  >
                    {fetching ? <Loader2 size={15} className="animate-spin" /> : null}
                    {fetching ? "Fetching…" : "Fetch"}
                  </button>
                </div>
              </div>
              {urlValidationError && !fetching && (
                <p id="url-error" role="alert" className="flex items-center gap-1.5 text-xs text-[var(--gd-coral)]">
                  <AlertCircle size={12} className="shrink-0" />
                  {urlValidationError}
                </p>
              )}
            </form>

            {showLanding && <PlatformChips active={detected} onPick={handlePickChip} />}

            {error && (
              <div
                role="alert"
                aria-live="polite"
                className="flex items-start gap-2 rounded-xl border border-[var(--gd-coral)]/35 bg-[var(--gd-coral)]/10 px-3 py-2.5 text-xs font-semibold text-[var(--gd-coral)]"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </section>

          {showLanding && (
            <section className="gd-panel grid gap-4 sm:grid-cols-3" aria-label="How it works">
              {[
                { step: "1", label: "Paste a link", detail: "Video, song, album, playlist or reel" },
                { step: "2", label: "Fetch & choose", detail: "Audio or video, quality, tracks" },
                { step: "3", label: "Download", detail: "Saved straight to your disk" },
              ].map(({ step, label, detail }) => (
                <div key={step} className="flex items-start gap-2.5">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                    style={{ background: "var(--gd-teal)", color: "var(--gd-primary-ink)" }}
                  >
                    {step}
                  </span>
                  <div>
                    <div className="text-[13px] font-semibold leading-tight">{label}</div>
                    <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--gd-muted)]">{detail}</div>
                  </div>
                </div>
              ))}
            </section>
          )}

          {fetching && (
            <section className="gd-panel flex flex-col gap-3" role="status" aria-live="polite" aria-label="Loading">
              <div className="flex items-center gap-3">
                <div className="sp-skeleton h-20 w-32 shrink-0" />
                <div className="flex flex-1 flex-col gap-2">
                  <div className="sp-skeleton h-4 w-4/5" />
                  <div className="sp-skeleton h-3 w-2/5" />
                </div>
              </div>
              <p className="flex items-center gap-2 text-xs text-[var(--gd-muted)]">
                <Loader2 size={13} className="animate-spin" />
                <span>Reading the link and loading details…</span>
              </p>
            </section>
          )}

          {showLanding && <RecentList items={recent} onPick={handlePickRecent} onClear={() => setRecent(clearRecent())} />}

          {info && (
            <section className="gd-panel flex flex-col gap-3" aria-label="Media preview">
              <div className="flex gap-3">
                {info.thumbnail && (
                  <img
                    src={info.thumbnail}
                    alt={`Cover for ${info.title}`}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                    className={`${thumbShape} shrink-0 self-start rounded-xl border border-[var(--gd-line)] object-cover`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase text-[var(--gd-muted)]">
                    <PlatformIcon id={info.platform} size={16} />
                    <span>{PLATFORMS[info.platform].label}</span>
                  </div>
                  <h2 className="text-base font-bold leading-snug break-words">{info.title}</h2>
                  {info.artist && <p className="mt-0.5 text-xs font-semibold text-[var(--gd-muted)]">{info.artist}</p>}
                  <p className="mt-1 text-xs text-[var(--gd-muted)]">
                    {info.type === "playlist"
                      ? `${info.items.length} ${info.platform === "youtube" ? "video" : "track"}${info.items.length === 1 ? "" : "s"}`
                      : info.carousel
                        ? `Post with ${info.carouselCount ?? "several"} videos · saved as ZIP`
                        : `Duration · ${formatDuration(info.duration)}`}
                  </p>
                  {info.platform === "spotify" && (
                    <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-[var(--gd-line)] bg-[var(--gd-inner)] px-2.5 py-1.5 text-[11px] leading-snug text-[var(--gd-muted)]">
                      <Headphones size={12} className="mt-0.5 shrink-0" />
                      <span>
                        Spotify audio is protected, so each track is matched to the same song on YouTube and tagged
                        with Spotify's title, artist and cover.
                      </span>
                    </p>
                  )}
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

                  <ul className="max-h-72 divide-y divide-[var(--gd-line)] overflow-y-auto">
                    {info.items.map((item, idx) => (
                      <li key={`${item.id ?? idx}-${idx}`}>
                        <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-[var(--gd-raised)]">
                          <span className="flex min-w-0 flex-1 items-center gap-2.5">
                            <input
                              type="checkbox"
                              className="shrink-0 accent-[var(--gd-teal)]"
                              checked={selectedIndices.has(idx)}
                              onChange={() => handleToggleItem(idx)}
                              disabled={isDownloading}
                            />
                            <span className="w-5 shrink-0 text-right text-[11px] text-[var(--gd-muted)]">{idx + 1}</span>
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

        {/* Right column: how it works / extension, options, progress, results */}
        <div className="flex min-w-0 flex-col gap-4">
          {showLanding && (
            <>
              <ExtensionCard />
              <p className="px-2 text-[11px] leading-relaxed text-[var(--gd-muted)]">
                Playlists and albums download 3 items at a time and are saved as a ZIP. Download only content you own
                or have permission to save.
              </p>
            </>
          )}

          {info && (
            <section ref={controlsRef} className="gd-panel flex flex-col gap-4" aria-label="Download options">
              <div className="flex flex-col gap-3">
                {audioOnly ? (
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)] px-3 py-2 text-xs font-semibold">
                    <Music size={14} />
                    <span>{PLATFORMS[info.platform].label} downloads are audio only</span>
                  </div>
                ) : (
                  <fieldset className="border-0 p-0">
                    <legend className="mb-1.5 text-xs font-bold tracking-wide uppercase opacity-80">Type</legend>
                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Media type">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mediaType === "video"}
                        disabled={isDownloading}
                        onClick={() => setMediaType("video")}
                        className={mediaType === "video" ? "gd-primary w-full" : "gd-secondary w-full"}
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
                        className={mediaType === "audio" ? "gd-primary w-full" : "gd-secondary w-full"}
                      >
                        <Music size={14} />
                        <span>Audio</span>
                      </button>
                    </div>
                  </fieldset>
                )}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="quality-select" className="text-xs font-bold tracking-wide uppercase opacity-80">
                    {mediaType === "audio" ? "Format" : "Quality"}
                  </label>
                  <select
                    id="quality-select"
                    className="gd-input gd-select"
                    value={quality}
                    onChange={(e) => setQuality(e.target.value)}
                    disabled={isDownloading || qualities.length === 1}
                  >
                    {qualities.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className="gd-primary flex-1" onClick={handleDownload} disabled={isDownloading}>
                  {isDownloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                  <span>
                    {isDownloading
                      ? "Downloading…"
                      : info.type === "playlist"
                        ? `Download ${selectedIndices.size} item${selectedIndices.size === 1 ? "" : "s"}`
                        : "Download"}
                  </span>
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
                  className={`flex items-center gap-1.5 ${
                    job.status === "completed"
                      ? "text-[var(--gd-teal)]"
                      : job.status === "error"
                        ? "text-[var(--gd-coral)]"
                        : "text-[var(--gd-ink)]"
                  }`}
                >
                  {job.status === "completed" && <CheckCircle2 size={14} />}
                  {job.status === "error" && <AlertCircle size={14} />}
                  <span className={isDownloading && job.items.some((i) => i.phase && i.phase !== "downloading") ? "sp-pulse" : ""}>
                    {jobStatusText(job)}
                  </span>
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
                  className="sp-bar"
                  data-active={isDownloading}
                  style={{
                    width: `${Math.max(2, Math.min(100, Number(job.percent) || 0))}%`,
                    backgroundColor: job.status === "error" ? "var(--gd-coral)" : "var(--gd-teal)",
                  }}
                />
              </div>

              <div className="flex justify-between text-[11px] text-[var(--gd-muted)]">
                <span>Speed: {job.speed || "--"}</span>
                <span>ETA: {job.eta || "--"}</span>
              </div>

              {job.items.length > 1 && (
                <ul className="max-h-44 divide-y divide-[var(--gd-line)] overflow-y-auto rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)]">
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
                        {phaseLabel(item)}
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
