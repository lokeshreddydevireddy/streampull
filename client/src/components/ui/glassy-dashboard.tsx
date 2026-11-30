"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import "@fontsource-variable/manrope";

gsap.registerPlugin(useGSAP);

export interface GlassyShellProps {
  workspaceName?: string;
  subtitle?: string;
  panelFrost?: number;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  children: ReactNode;
}

const shellStyles = `
.gd-app {
  --gd-ink: #25201e;
  --gd-muted: #423731;
  --gd-line: rgb(74 49 33 / 15%);
  --gd-rim: rgb(255 253 246 / 51%);
  --gd-edge-light: rgb(255 254 247 / 84%);
  --gd-edge-shade: rgb(57 40 28 / 19%);
  --gd-gloss: rgb(255 251 242 / 45%);
  --gd-frame: rgb(247 234 219 / 30%);
  --gd-rail: rgb(241 222 206 / 54%);
  --gd-card: rgb(250 242 232 / 56%);
  --gd-card-light: rgb(255 251 245 / 40%);
  --gd-raised: rgb(255 249 243 / 85%);
  --gd-inner: rgb(255 250 245 / 44%);
  --gd-surface: #f6ece2;
  --gd-track: rgb(81 49 32 / 14%);
  --gd-primary: #261e1b;
  --gd-primary-ink: #fffaf5;
  --gd-pick: #fff9f3;
  --gd-pick-ink: #241b17;
  --gd-coral: #a43c27;
  --gd-teal: #09644f;
  --gd-ochre: #996300;
  --gd-focus: #194b48;
  --gd-dark-shadow: 35 21 14;
  /* Body background fallback + Vanta canvas z-index are set in index.html */
  inline-size: 100%;
  min-inline-size: 0;
  position: relative;
  z-index: 1;        /* sits above the Vanta canvas (z-index: 0) */
  isolation: isolate;
  min-block-size: 100svh;
  background: transparent;
  color: var(--gd-ink);
  color-scheme: light;
  font-family: "Manrope Variable", Manrope, system-ui, sans-serif;
  font-size: 13px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.gd-app[data-theme="dark"] {
  --gd-ink: #fff6e9;
  --gd-muted: #e5d5c7;
  --gd-line: rgb(243 221 198 / 19%);
  --gd-rim: rgb(255 236 212 / 31%);
  --gd-edge-light: rgb(255 242 225 / 49%);
  --gd-edge-shade: rgb(11 6 5 / 30%);
  --gd-gloss: rgb(255 237 213 / 13%);
  --gd-frame: rgb(42 31 29 / 58%);
  --gd-rail: rgb(45 32 30 / 64%);
  --gd-card: rgb(47 36 34 / 58%);
  --gd-card-light: rgb(106 88 81 / 30%);
  --gd-raised: rgb(80 67 61 / 85%);
  --gd-inner: rgb(78 61 56 / 52%);
  --gd-surface: #3b302c;
  --gd-track: rgb(245 226 212 / 16%);
  --gd-primary: #f3ddca;
  --gd-primary-ink: #231a16;
  --gd-pick: #f9eee0;
  --gd-pick-ink: #241b17;
  --gd-coral: #ff9177;
  --gd-teal: #75dac0;
  --gd-ochre: #f1be58;
  --gd-focus: #f9bf9b;
  --gd-dark-shadow: 10 4 3;
  background: transparent; /* Vanta canvas shows through */
  color-scheme: dark;
}

.gd-app *, .gd-app *::before, .gd-app *::after { box-sizing: border-box; }
.gd-app :where(button, input, select):focus-visible { outline: 2px solid var(--gd-focus); outline-offset: 2px; }

.gd-app::before {
  content: "";
  position: fixed;
  z-index: -1;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  pointer-events: none;
  /* Subtle dark vignette so the fog doesn't wash out the glass panels */
  background:
    radial-gradient(ellipse at 50% 0%, rgb(0 0 0 / 18%), transparent 70%),
    linear-gradient(0deg, rgb(0 0 0 / 28%), transparent 55%);
}

.gd-surround {
  inline-size: min(calc(100% - 32px), 1000px);
  margin-inline: auto;
  padding-block: 24px 40px;
}

.gd-top {
  border: 1px solid var(--gd-rim);
  background: linear-gradient(165deg, var(--gd-gloss), transparent 32% 73%, var(--gd-gloss)), var(--gd-rail);
  box-shadow:
    inset 1px 1px 1px var(--gd-edge-light),
    inset -1px -1px 1px var(--gd-edge-shade),
    inset 0 -2px 5px var(--gd-gloss),
    0 7px 20px rgb(var(--gd-dark-shadow) / 17%);
  backdrop-filter: blur(15px) saturate(1.35);
  -webkit-backdrop-filter: blur(15px) saturate(1.35);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-block-size: 58px;
  border-radius: 999px;
  padding: 6px 10px 6px 14px;
}

.gd-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-inline-size: 0;
}

.gd-logo {
  inline-size: 34px;
  block-size: 34px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--gd-pick);
  color: var(--gd-pick-ink);
  box-shadow: inset 0 0 0 1px var(--gd-gloss), 0 2px 7px rgb(var(--gd-dark-shadow) / 12%);
  flex: none;
}

.gd-brand strong {
  display: block;
  font-size: 12px;
  letter-spacing: .16em;
  line-height: 1.1;
  font-weight: 850;
}

.gd-brand small {
  display: block;
  margin-block-start: 2px;
  font-size: 11px;
  color: var(--gd-muted);
}

.gd-icon-button {
  position: relative;
  min-inline-size: 40px;
  min-block-size: 40px;
  display: inline-grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--gd-line);
  padding: 0;
  background: var(--gd-inner);
  color: var(--gd-ink);
  cursor: pointer;
}

.gd-icon-button:hover {
  background: var(--gd-raised);
}

.gd-stage {
  margin-block-start: 14px;
  color: var(--gd-ink);
  border: 1px solid var(--gd-rim);
  border-radius: 28px;
  background:
    linear-gradient(148deg, var(--gd-gloss), transparent 19% 77%, color-mix(in srgb, var(--gd-gloss) 48%, transparent)),
    var(--gd-frame);
  box-shadow:
    inset 1px 1px 1px var(--gd-edge-light),
    inset -1px -1px 1px var(--gd-edge-shade),
    inset 0 0 7px var(--gd-gloss),
    0 1px 3px rgb(var(--gd-dark-shadow) / 17%),
    0 22px 72px rgb(var(--gd-dark-shadow) / 22%);
  backdrop-filter: blur(var(--gd-panel-frost, 14px)) saturate(1.24);
  -webkit-backdrop-filter: blur(var(--gd-panel-frost, 14px)) saturate(1.24);
  padding: clamp(18px, 2.5vw, 28px);
  transform: perspective(1600px) rotateX(calc(var(--gd-tilt-y, 0) * -1.4deg)) rotateY(calc(var(--gd-tilt-x, 0) * 1.4deg));
  transition: transform .45s cubic-bezier(.2, .8, .2, 1);
  will-change: transform;
}

.gd-panel {
  min-inline-size: 0;
  border: 1px solid var(--gd-rim);
  border-radius: 20px;
  background: linear-gradient(144deg, var(--gd-card-light), transparent 66%), var(--gd-card);
  box-shadow:
    inset 0 1px 1px var(--gd-edge-light),
    inset 0 -1px 1px var(--gd-edge-shade),
    0 6px 18px rgb(var(--gd-dark-shadow) / 9%);
  padding: 18px;
}

.gd-primary, .gd-secondary {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 7px;
  min-block-size: 38px;
  padding: 8px 14px;
  font-size: 12.5px;
  font-weight: 760;
  line-height: 1.2;
  border-radius: 999px;
  border: 1px solid transparent;
  cursor: pointer;
  white-space: nowrap;
}

.gd-primary {
  background: var(--gd-primary);
  color: var(--gd-primary-ink);
}

.gd-primary:hover:not(:disabled) {
  filter: brightness(1.12);
}

.gd-secondary {
  background: var(--gd-raised);
  border-color: var(--gd-rim);
  color: var(--gd-ink);
}

.gd-secondary:hover:not(:disabled) {
  background: var(--gd-surface);
}

.gd-primary:disabled, .gd-secondary:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.gd-input {
  width: 100%;
  min-width: 0;
  height: 38px;
  padding: 6px 12px;
  border: 1px solid var(--gd-line);
  border-radius: 12px;
  background: var(--gd-inner);
  color: var(--gd-ink);
  font-size: 13px;
}

.gd-input::placeholder {
  color: var(--gd-muted);
  opacity: 0.85;
}

.gd-select option {
  color: var(--gd-ink);
  background: var(--gd-surface);
}

@media (max-width: 640px) {
  .gd-surround {
    inline-size: calc(100% - 20px);
    padding-block: 12px 28px;
  }

  .gd-stage {
    border-radius: 22px;
    padding: 14px;
  }

  .gd-panel {
    border-radius: 16px;
    padding: 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .gd-app *, .gd-app *::before, .gd-app *::after {
    animation-duration: .01ms !important;
    transition-duration: .01ms !important;
  }
  .gd-stage {
    transform: none !important;
  }
}
`;

export function GlassyShell({
  workspaceName = "StreamPull",
  subtitle = "Local Media Downloader",
  panelFrost = 14,
  theme,
  onToggleTheme,
  children,
}: GlassyShellProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced || !stageRef.current) return;

      gsap.from(stageRef.current, {
        y: 16,
        opacity: 0,
        duration: 0.45,
        ease: "power3.out",
        clearProps: "transform,opacity",
      });
    },
    { scope: rootRef }
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let tx = 0;
    let ty = 0;

    const apply = () => {
      raf = 0;
      stage.style.setProperty("--gd-tilt-x", tx.toFixed(3));
      stage.style.setProperty("--gd-tilt-y", ty.toFixed(3));
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = stage.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width) * 2 - 1;
      ty = ((e.clientY - r.top) / r.height) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(apply);
    };

    const onLeave = () => {
      tx = 0;
      ty = 0;
      if (!raf) raf = requestAnimationFrame(apply);
    };

    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerleave", onLeave);
    return () => {
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="gd-app"
      data-theme={theme}
      style={{ "--gd-panel-frost": `${Math.max(0, Math.min(36, panelFrost))}px` } as CSSProperties}
    >
      <style>{shellStyles}</style>
      <div className="gd-surround">
        <header className="gd-top">
          {/* StreamPull logo */}
          <div className="gd-brand" style={{ gap: 10 }}>
            {/* Icon: downward arrow merging into a waveform */}
            <svg
              width="32"
              height="32"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            >
              {/* Arrow shaft */}
              <line x1="16" y1="2" x2="16" y2="20" stroke="white" strokeWidth="2" strokeLinecap="round" />
              {/* Arrow head */}
              <polyline points="10,15 16,22 22,15" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              {/* Waveform line 1 — full opacity */}
              <path d="M4 26 Q8 22 12 26 Q16 30 20 26 Q24 22 28 26" stroke="white" strokeWidth="2" strokeLinecap="round" fill="none" opacity="1" />
              {/* Waveform line 2 — medium opacity, tighter */}
              <path d="M6 29 Q10 26 14 29 Q18 32 22 29 Q25 26 28 29" stroke="white" strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.5" />
            </svg>

            {/* Text: "Stream" light + "Pull" bold */}
            <span
              style={{
                color: "white",
                fontSize: "1.4rem",
                letterSpacing: "0.5px",
                lineHeight: 1,
                whiteSpace: "nowrap",
              }}
            >
              <span style={{ fontWeight: 300 }}>Stream</span>
              <span style={{ fontWeight: 700 }}>Pull</span>
            </span>
          </div>

          <button
            type="button"
            className="gd-icon-button"
            title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            onClick={onToggleTheme}
          >
            {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
          </button>
        </header>

        <main ref={stageRef} className="gd-stage">
          {children}
        </main>
      </div>
    </div>
  );
}

