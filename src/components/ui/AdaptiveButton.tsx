"use client";

import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from "react";

export function AdaptiveButton({
  children,
  className = "",
  onPointerMove,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
    onPointerMove?.(e);
  };

  return (
    <button
      {...rest}
      onPointerMove={handlePointerMove}
      className={`ps-btn-primary inline-flex items-center justify-center gap-2 rounded-[6px] px-4 py-2 text-[13px] font-medium disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}
