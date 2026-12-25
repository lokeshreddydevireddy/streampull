import { History, Trash2 } from "lucide-react";
import type { RecentEntry } from "@/lib/media";
import { PlatformIcon } from "./PlatformIcon";

interface Props {
  items: RecentEntry[];
  onPick: (entry: RecentEntry) => void;
  onClear: () => void;
  disabled?: boolean;
}

export function RecentList({ items, onPick, onClear, disabled }: Props) {
  if (items.length === 0) return null;
  return (
    <section className="gd-panel flex flex-col gap-2" aria-label="Recent downloads">
      <div className="flex items-center justify-between text-xs font-bold tracking-wide uppercase opacity-80">
        <span className="flex items-center gap-1.5">
          <History size={14} />
          <span>Recent</span>
        </span>
        <button type="button" className="sp-link" onClick={onClear}>
          <Trash2 size={12} />
          <span>Clear</span>
        </button>
      </div>
      <ul className="flex flex-col">
        {items.map((entry) => (
          <li key={entry.url}>
            <button type="button" className="sp-row" onClick={() => onPick(entry)} disabled={disabled}>
              <PlatformIcon id={entry.platform} size={18} />
              <span className="min-w-0 flex-1 truncate text-left">{entry.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
