import { useState } from "react";
import { Check, Copy, Puzzle } from "lucide-react";

const isEdge = typeof navigator !== "undefined" && /Edg\//.test(navigator.userAgent);
const EXTENSIONS_URL = isEdge ? "edge://extensions" : "chrome://extensions";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold"
        style={{ background: "var(--gd-teal)", color: "var(--gd-primary-ink)" }}
      >
        {n}
      </span>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold leading-snug">{title}</div>
        <div className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--gd-muted)]">{children}</div>
      </div>
    </li>
  );
}

export function ExtensionCard() {
  const [copied, setCopied] = useState(false);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(EXTENSIONS_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked: the address is shown on screen to type by hand
    }
  };

  return (
    <section className="gd-panel flex flex-col gap-3.5" aria-label="Browser extension">
      <div className="flex items-center gap-2 text-xs font-bold tracking-wide uppercase opacity-80">
        <Puzzle size={14} />
        <span>One-click browser extension</span>
      </div>

      <p className="text-xs leading-relaxed text-[var(--gd-muted)]">
        Download whatever you are watching with one click. Works in Chrome, Edge and Brave. Setup takes about a minute
        and you only do it once.
      </p>

      <a className="gd-primary w-fit no-underline" href="/extension.zip" download="streampull-extension.zip">
        Download extension (.zip)
      </a>

      <ol className="flex flex-col gap-3">
        <Step n={1} title="Download the zip">
          Click the button above. The file <b>streampull-extension.zip</b> is saved in your <b>Downloads</b> folder.
        </Step>
        <Step n={2} title="Extract the zip">
          Open your Downloads folder. On Windows, right-click the zip and choose <b>Extract All</b>, then{" "}
          <b>Extract</b>. On Mac, double-click it. You get a normal folder named <b>streampull-extension</b>. Do not
          select the zip itself, Chrome needs the extracted folder.
        </Step>
        <Step n={3} title="Open the extensions page">
          Open a new tab and go to{" "}
          <button type="button" onClick={copyAddress} className="sp-code inline-flex items-center gap-1 align-middle" title="Copy address">
            {EXTENSIONS_URL}
            {copied ? <Check size={11} /> : <Copy size={11} />}
          </button>{" "}
          {copied ? "(copied, paste it in the address bar)" : "(click to copy, then paste it in the address bar)"}. Browsers do not
          allow websites to open this page for you.
        </Step>
        <Step n={4} title="Turn on Developer mode">
          Use the <b>Developer mode</b> switch at the top right of that page.
        </Step>
        <Step n={5} title="Load the folder">
          Click <b>Load unpacked</b>, pick the extracted <b>streampull-extension</b> folder (the one that contains{" "}
          <code className="sp-code">manifest.json</code>) and press <b>Select Folder</b>.
        </Step>
        <Step n={6} title="Pin it and use it">
          Click the puzzle icon in the toolbar and pin <b>StreamPull</b>. Now open any YouTube, Spotify, JioSaavn or
          Instagram page, click the StreamPull icon and press <b>Download</b>.
        </Step>
      </ol>

      <p className="rounded-xl border border-[var(--gd-line)] bg-[var(--gd-inner)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--gd-muted)]">
        StreamPull must be running on your computer while you use the extension. Do not delete the extracted folder
        afterwards, the browser loads the extension from it.
      </p>
    </section>
  );
}
