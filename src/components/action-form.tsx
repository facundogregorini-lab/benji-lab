"use client";

import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import type { ActionState } from "@/app/(dashboard)/settings/actions";

/** Formulario para una Server Action con estado pendiente y mensaje de resultado. */
export function ActionForm({
  action,
  submit,
  children,
  variant = "secondary",
  className,
  confirm,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  submit: string;
  children?: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  className?: string;
  confirm?: string;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: true, message: "" });
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="submit" variant={variant} disabled={pending}>
          {pending ? "Procesando…" : submit}
        </Button>
        {state.message && (
          <span role="status" className={`text-xs ${state.ok ? "text-muted" : "text-neg"}`}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}
