"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

const LINKS = [
  { href: "/", label: "Competencia" },
  { href: "/portfolio", label: "Carteras" },
  { href: "/intelligence", label: "Inteligencia IA" },
  { href: "/transactions", label: "Transacciones" },
  { href: "/journal", label: "Diario de investigación" },
  { href: "/experiment", label: "Experimento" },
  { href: "/settings", label: "Configuración" },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="flex flex-row gap-1 overflow-x-auto md:flex-col" aria-label="Secciones">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-[13px]", active ? "bg-border text-fg" : "text-muted hover:text-fg")}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
