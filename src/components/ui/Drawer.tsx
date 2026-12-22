"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string | undefined;
  children: ReactNode;
}) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-on-surface/20"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-outline bg-surface shadow-xl transition-transform duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
        onClick={(e) => { e.stopPropagation(); }}
      >
        <div className="flex items-start justify-between border-b border-outline bg-nav-surface px-6 py-4">
          <div>
            <h2 className="text-[18px] font-semibold leading-6 text-on-surface">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-surface-secondary">{subtitle}</p>}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-[6px] border border-outline bg-surface p-1.5 text-surface-secondary transition-colors duration-150 hover:bg-surface-raised hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}
