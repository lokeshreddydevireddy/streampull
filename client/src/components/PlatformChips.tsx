import { PLATFORM_LIST, type PlatformId } from "@/lib/platforms";
import { PlatformIcon } from "./PlatformIcon";

interface Props {
  active: PlatformId | null;
  onPick: (id: PlatformId) => void;
  disabled?: boolean;
}

export function PlatformChips({ active, onPick, disabled }: Props) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Supported sites">
      {PLATFORM_LIST.map((p) => (
        <button
          key={p.id}
          type="button"
          className="sp-chip"
          data-active={active === p.id}
          onClick={() => onPick(p.id)}
          disabled={disabled}
          title={p.tagline}
        >
          <PlatformIcon id={p.id} size={20} />
          <span>{p.label}</span>
        </button>
      ))}
    </div>
  );
}
