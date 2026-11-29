import { RadioTower } from "lucide-react";

export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <RadioTower className="h-5 w-5" />
      </div>
      <div className="leading-tight">
        <div
          className={`text-base font-extrabold tracking-tight ${inverted ? "text-sidebar-foreground" : "text-foreground"}`}
        >
          CarBlock
        </div>
        <div
          className={`text-[11px] font-medium uppercase tracking-wider ${inverted ? "text-sidebar-foreground/70" : "text-muted-foreground"}`}
        >
          Chips M2M
        </div>
      </div>
    </div>
  );
}
