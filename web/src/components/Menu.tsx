"use client";

import { useEffect, useRef, useState } from "react";

/* A small ⋮ menu and the shared file helpers used by the tests list and a test's page. */

export function slug(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30);
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export function Menu({ button, children, width = "w-56" }: { button: (open: boolean) => React.ReactNode; children: React.ReactNode; width?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handle(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    function key(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    document.addEventListener("mousedown", handle);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", handle); document.removeEventListener("keydown", key); };
  }, []);
  return (
    <div className="relative" ref={ref}>
      <div onClick={() => setOpen((o) => !o)}>{button(open)}</div>
      {open && (
        <div className={`absolute right-0 top-10 z-20 ${width} bg-white border border-gray-200 rounded-xl shadow-lg py-1`} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ onClick, href, target, label, hint, danger, disabled }: {
  onClick?: () => void; href?: string; target?: string;
  label: string; hint?: string; danger?: boolean; disabled?: boolean;
}) {
  const cls = `flex w-full items-center justify-between gap-3 px-4 py-2 text-sm text-left transition-colors ${
    danger ? "text-red-600 hover:bg-red-50" : disabled ? "text-gray-300 cursor-not-allowed" : "text-gray-700 hover:bg-gray-50"
  }`;
  const body = <><span>{label}</span>{hint && <span className="text-xs text-gray-400">{hint}</span>}</>;
  if (href) return <a href={href} target={target} rel="noopener noreferrer" className={cls}>{body}</a>;
  return <button onClick={disabled ? undefined : onClick} className={cls} disabled={disabled}>{body}</button>;
}

export function DotsButton() {
  return (
    <button className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors" aria-label="More actions">
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
        <circle cx="10" cy="4" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="10" cy="16" r="1.5" />
      </svg>
    </button>
  );
}
