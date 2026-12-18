"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type ToastType = "success" | "error" | "info";
export type ToastAction = { label: string; run: () => void };
type ToastOpts = { action?: ToastAction; ms?: number };
type Toast = { id: number; message: string; type: ToastType; action?: ToastAction };
type ToastFn = (msg: string, type?: ToastType, opts?: ToastOpts) => void;

const Ctx = createContext<ToastFn>(() => {});
let _id = 0;

const STYLES: Record<ToastType, string> = {
  success: "bg-gray-900 text-white",
  error:   "bg-red-600 text-white",
  info:    "bg-gray-900 text-white",
};

const ICONS: Record<ToastType, string> = {
  success: "✓",
  error:   "!",
  info:    "i",
};

/**
 * Bottom-right toasts. Pass `{ action: { label: "Undo", run } }` to give the
 * toast a button; toasts with an action stay up longer (7 s) so it can be used.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setList((p) => p.filter((t) => t.id !== id)), []);

  const add = useCallback<ToastFn>((message, type = "success", opts) => {
    const id = ++_id;
    setList((p) => [...p.slice(-3), { id, message, type, action: opts?.action }]);
    const ms = opts?.ms ?? (opts?.action ? 7000 : type === "error" ? 5000 : 3500);
    setTimeout(() => dismiss(id), ms);
  }, [dismiss]);

  return (
    <Ctx.Provider value={add}>
      {children}
      <div
        className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[200] flex flex-col gap-2 items-center pointer-events-none"
        role="status"
        aria-live="polite"
      >
        {list.map((t) => (
          <div
            key={t.id}
            className={`${STYLES[t.type]} flex items-center gap-3 pl-4 pr-2 py-2 rounded-xl shadow-lg text-sm font-medium max-w-sm toast-enter pointer-events-auto`}
          >
            <span className={`text-xs font-bold ${t.type === "success" ? "text-amber-400" : "opacity-80"}`}>{ICONS[t.type]}</span>
            <span className="py-0.5">{t.message}</span>
            {t.action ? (
              <button
                className="ml-1 px-2.5 py-1 rounded-lg text-amber-300 hover:bg-white/10 font-semibold"
                onClick={() => { t.action!.run(); dismiss(t.id); }}
              >
                {t.action.label}
              </button>
            ) : (
              <button className="px-1.5 py-1 opacity-50 hover:opacity-100" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
