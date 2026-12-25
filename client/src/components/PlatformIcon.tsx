import { useId } from "react";
import type { PlatformId } from "@/lib/platforms";

/** Small, original glyphs that hint at each service (not official logos). */
export function PlatformIcon({ id, size = 20 }: { id: PlatformId; size?: number }) {
  const gradId = useId();
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true } as const;

  if (id === "youtube") {
    return (
      <svg {...common}>
        <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#E5322D" />
        <path d="M10 8.8v6.4l5.4-3.2L10 8.8Z" fill="#fff" />
      </svg>
    );
  }

  if (id === "spotify") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="10.5" fill="#1DB954" />
        <path d="M6.3 9.1c3.8-1.1 8-.8 11.5 1.2" stroke="#10331c" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M7 12.4c3.2-.9 6.6-.6 9.4 1" stroke="#10331c" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M7.7 15.4c2.5-.7 5-.4 7.2.8" stroke="#10331c" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === "jiosaavn") {
    return (
      <svg {...common}>
        <rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="#1FB5A9" />
        <path d="M6.5 10v4M9.5 7.5v9M12.5 5.5v13M15.5 8.5v7M18.5 10.5v3" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <defs>
        <linearGradient id={gradId} x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FEDA77" />
          <stop offset=".35" stopColor="#F58529" />
          <stop offset=".6" stopColor="#DD2A7B" />
          <stop offset="1" stopColor="#515BD4" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill={`url(#${gradId})`} />
      <circle cx="12" cy="12" r="4.4" stroke="#fff" strokeWidth="1.8" />
      <circle cx="17.4" cy="6.6" r="1.2" fill="#fff" />
    </svg>
  );
}
