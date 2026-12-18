"use client";

import { useEffect, useState } from "react";
import { XIcon } from "@/components/ui";

export type Shortcut = { keys: string[]; label: string };

/** True when the key press belongs to a text field and page shortcuts must stay out of the way. */
export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
}

/**
 * "?" opens a sheet listing this screen's shortcuts. Render it once per page;
 * the small "?" button bottom-left makes the sheet discoverable without a keyboard.
 */
export function ShortcutSheet({ title, items }: { title: string; items: Shortcut[] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "?" && !isTyping(e)) { e.preventDefault(); setOpen((o) => !o); }
      else if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-30 w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-gray-700 hover:border-gray-300 text-sm font-semibold shadow-sm"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
      >?</button>
      {open && (
        <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-gray-900">{title} shortcuts</h2>
              <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-700 p-1 rounded-lg hover:bg-gray-100" aria-label="Close"><XIcon /></button>
            </div>
            <ul className="space-y-2">
              {[...items, { keys: ["?"], label: "Show or hide this list" }].map((s) => (
                <li key={s.label} className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-gray-600">{s.label}</span>
                  <span className="flex gap-1 shrink-0">
                    {s.keys.map((k) => (
                      <kbd key={k} className="min-w-[1.75rem] text-center px-1.5 py-0.5 rounded-md border border-gray-200 border-b-2 bg-gray-50 text-xs font-mono text-gray-700">{k}</kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
