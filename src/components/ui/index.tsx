import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ComponentProps, ReactNode } from "react";

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("rounded-xl border border-border bg-panel", className)} {...p} />;
}

export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4", className)}>
      <div>
        <h2 className="text-base font-semibold text-fg">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...p} />;
}

const badge = cva("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium leading-none whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "border-border-strong bg-panel-2 text-muted",
      pos: "border-pos/30 bg-pos/10 text-pos",
      neg: "border-neg/30 bg-neg/10 text-neg",
      warn: "border-warn/30 bg-warn/10 text-warn",
      accent: "border-accent/30 bg-accent/10 text-accent",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ tone, className, ...p }: ComponentProps<"span"> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...p} />;
}

const button = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent",
  {
    variants: {
      variant: {
        primary: "bg-fg text-bg hover:bg-fg/90",
        secondary: "border border-border-strong bg-panel-2 text-fg hover:bg-border",
        danger: "border border-neg/40 bg-neg/10 text-neg hover:bg-neg/20",
        ghost: "text-muted hover:bg-panel-2 hover:text-fg",
      },
      size: { sm: "min-h-10 px-3", md: "min-h-11 px-4" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export function Button({ variant, size, className, ...p }: ComponentProps<"button"> & VariantProps<typeof button>) {
  return <button className={cn(button({ variant, size }), className)} {...p} />;
}

export function Input({ className, ...p }: ComponentProps<"input">) {
  return (
    <input
      className={cn("min-h-11 w-full rounded-lg border border-border-strong bg-bg px-3 text-base md:text-sm text-fg placeholder:text-subtle focus:border-accent focus:outline-none", className)}
      {...p}
    />
  );
}

export function Select({ className, ...p }: ComponentProps<"select">) {
  return (
    <select
      className={cn("min-h-11 w-full rounded-lg border border-border-strong bg-bg px-3 text-base md:text-sm text-fg focus:border-accent focus:outline-none", className)}
      {...p}
    />
  );
}

export function Label({ className, ...p }: ComponentProps<"label">) {
  return <label className={cn("mb-1 block text-xs text-muted", className)} {...p} />;
}

export function Table({ className, ...p }: ComponentProps<"table">) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", className)} {...p} />
    </div>
  );
}
export function Th({ className, ...p }: ComponentProps<"th">) {
  return <th className={cn("border-b border-border px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-subtle whitespace-nowrap", className)} {...p} />;
}
export function Td({ className, ...p }: ComponentProps<"td">) {
  return <td className={cn("border-b border-border/60 px-3 py-2.5 align-top", className)} {...p} />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <div className="mt-1 max-w-md text-xs text-muted">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone, hint }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "pos" | "neg" | null; hint?: ReactNode }) {
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        {label}
        {hint}
      </div>
      <div className={cn("tabular mt-1.5 text-2xl font-medium tracking-tight", tone === "pos" && "text-pos", tone === "neg" && "text-neg")}>{value}</div>
      {sub && <div className="tabular mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function PageHeader({ title, description, right }: { title: string; description?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {right}
    </div>
  );
}
