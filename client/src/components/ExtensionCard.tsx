import { Puzzle } from "lucide-react";

export function ExtensionCard() {
  return (
    <section className="gd-panel flex flex-col gap-3" aria-label="Browser extension">
      <div className="flex items-center gap-2 text-xs font-bold tracking-wide uppercase opacity-80">
        <Puzzle size={14} />
        <span>One-click browser extension</span>
      </div>
      <p className="text-xs leading-relaxed text-[var(--gd-muted)]">
        Download whatever you are watching with a single click. Works in Chrome, Edge and Brave, and sends the page to
        this StreamPull app.
      </p>
      <ol className="flex list-decimal flex-col gap-1 pl-4 text-xs leading-relaxed">
        <li>
          Download and unzip the extension.
        </li>
        <li>
          Open <code className="sp-code">chrome://extensions</code> and turn on <b>Developer mode</b>.
        </li>
        <li>
          Click <b>Load unpacked</b> and choose the unzipped folder.
        </li>
      </ol>
      <a className="gd-secondary w-fit no-underline" href="/extension.zip" download="streampull-extension.zip">
        Download extension (.zip)
      </a>
    </section>
  );
}
