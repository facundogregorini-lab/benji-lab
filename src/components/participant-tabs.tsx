import Link from "next/link";
import { cn } from "@/components/ui";
import { colorFor } from "@/lib/dashboard/competition";
import type { Participant } from "@/lib/data/repo";

/** Selector de participante por query string (?p=slug). */
export function ParticipantTabs({ parts, current, base }: { parts: Participant[]; current: string; base: string }) {
  return (
    <div className="mb-5 flex flex-wrap gap-1.5" role="tablist">
      {parts.map((p) => (
        <Link
          key={p.id}
          href={`${base}?p=${p.slug}`}
          role="tab"
          aria-selected={p.slug === current}
          className={cn(
            "flex items-center gap-2 rounded-md border px-3 py-1.5 text-[13px]",
            p.slug === current ? "border-border-strong bg-border text-fg" : "border-border text-muted hover:text-fg",
          )}
        >
          {p.kind !== "passive_benchmark" && <span className="h-2 w-2 rounded-full" style={{ background: colorFor(p.color_slot) }} />}
          {p.display_name}
        </Link>
      ))}
    </div>
  );
}
