"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";

/*
 * The pieces a teacher uses to get students to a test, shown right on the
 * test's Share with students and Practice app tabs: the code + QR (with a full-screen view for
 * a projector), access codes, and the practice-app QR.
 */

export const LS_BASE_URL_KEY = "qb_base_url";

/** The address students reach this server at (Settings), else this browser's. */
export function useBaseUrl() {
  const [baseUrl, setBaseUrl] = useState("");
  useEffect(() => { setBaseUrl((localStorage.getItem(LS_BASE_URL_KEY) || window.location.origin).replace(/\/$/, "")); }, []);
  return baseUrl;
}

function useQr(url: string, width = 220) {
  const [dataUrl, setDataUrl] = useState("");
  useEffect(() => {
    if (!url) { setDataUrl(""); return; }
    QRCode.toDataURL(url, { width, margin: 1, color: { dark: "#111827", light: "#ffffff" } }).then(setDataUrl);
  }, [url, width]);
  return dataUrl;
}

export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); }}
      className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition shrink-0 ${copied ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-700 hover:bg-gray-200"} ${className}`}
    >
      {copied ? "✓ Copied" : label}
    </button>
  );
}

function LocalhostNote({ baseUrl }: { baseUrl: string }) {
  if (!/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseUrl)) return null;
  return (
    <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
      These links point at <span className="font-mono">localhost</span>, which only works on this computer.
      Set the address students use in <Link href="/settings" className="underline font-semibold">Settings</Link>.
    </p>
  );
}

/** Code, link and QR for students taking the test on their own. */
export function StudentLink({ title, token }: { title: string; token: string }) {
  const baseUrl = useBaseUrl();
  const [big, setBig] = useState(false);
  const link = `${baseUrl}/take/${token}`;
  const joinUrl = `${baseUrl}/join`;
  const qr = useQr(baseUrl ? link : "", 640);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setBig(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [big]);

  return (
    <>
      <div className="flex gap-6">
        <div className="flex-1 min-w-0 space-y-4">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Test code</p>
            <div className="flex items-center gap-3">
              <span className="font-mono text-3xl font-black tracking-[0.15em] text-amber-500 select-all">{token}</span>
              <CopyButton text={token} />
            </div>
            <p className="text-xs text-gray-400 mt-1">Students open <span className="font-mono text-gray-600">{joinUrl.replace(/^https?:\/\//, "")}</span> and type it in.</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Direct link</p>
            <div className="flex items-center gap-2">
              <span className="flex-1 min-w-0 truncate font-mono text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5">{link}</span>
              <CopyButton text={link} />
            </div>
            <p className="text-xs text-gray-400 mt-1">Paste it in your class chat, LMS or email.</p>
          </div>
          <LocalhostNote baseUrl={baseUrl} />
        </div>
        <div className="w-40 shrink-0 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr ? <img src={qr} alt="QR code for the test" className="w-40 h-40 rounded-lg border border-gray-100" />
            : <div className="w-40 h-40 bg-gray-100 rounded-lg animate-pulse" />}
          <button onClick={() => setBig(true)} className="btn-outline w-full justify-center mt-2">⛶ Show big</button>
          <p className="text-[11px] text-gray-400 mt-1">For a projector or TV</p>
        </div>
      </div>

      {big && (
        <div className="fixed inset-0 z-[60] bg-white flex flex-col items-center justify-center gap-6 p-8" onClick={() => setBig(false)}>
          <p className="text-2xl font-semibold text-gray-500">{title}</p>
          <div className="flex items-center gap-16">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {qr && <img src={qr} alt="QR code for the test" className="w-[min(60vh,520px)] h-[min(60vh,520px)]" />}
            <div className="text-center">
              <p className="text-xl text-gray-500">Go to</p>
              <p className="text-3xl font-semibold text-gray-900 font-mono">{joinUrl.replace(/^https?:\/\//, "")}</p>
              <p className="text-xl text-gray-500 mt-6">and enter</p>
              <p className="text-8xl font-black tracking-[0.15em] text-amber-500 font-mono">{token}</p>
            </div>
          </div>
          <p className="text-sm text-gray-400">Click anywhere or press Esc to close</p>
        </div>
      )}
    </>
  );
}

/** QR + link the QuizBuilder app scans to download the test for offline study. */
export function PracticeQr({ testId }: { testId: string }) {
  const baseUrl = useBaseUrl();
  const url = `${baseUrl}/api/v1/tests/${testId}/practice-bundle`;
  const qr = useQr(baseUrl ? url : "", 440);
  return (
    <div className="flex gap-6 items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr ? <img src={qr} alt="QR code for the practice app" className="w-40 h-40 rounded-lg border border-gray-100 shrink-0" />
        : <div className="w-40 h-40 bg-gray-100 rounded-lg animate-pulse shrink-0" />}
      <div className="flex-1 min-w-0 text-sm text-gray-600 space-y-2">
        <ol className="list-decimal ml-4 space-y-1">
          <li>Students install the QuizBuilder app on their phone.</li>
          <li>In the app they tap <strong>Scan QR</strong> on the <strong>Bundles</strong> tab and point it at this code.</li>
          <li>The test downloads with its pictures and sounds, and works without internet.</li>
        </ol>
        <div className="flex items-center gap-2 pt-1">
          <span className="flex-1 min-w-0 truncate font-mono text-xs text-gray-500">{url}</span>
          <CopyButton text={url} />
        </div>
        <LocalhostNote baseUrl={baseUrl} />
      </div>
    </div>
  );
}

// ── Access codes ────────────────────────────────────────────────────────────

type AccessCode = {
  id: string; code: string; max_uses: number | null;
  use_count: number; remaining: number | null; revoked: boolean; created_at: string;
};

export function AccessCodes({ testId }: { testId: string }) {
  const toast = useToast();
  const [codes, setCodes] = useState<AccessCode[] | null>(null);
  const [count, setCount] = useState(25);
  const [maxUses, setMaxUses] = useState("1");
  const [prefix, setPrefix] = useState("");
  const [generating, setGenerating] = useState(false);

  async function load() {
    try { setCodes((await api.get(`/tests/${testId}/access-codes`)).data); }
    catch { toast("Could not load access codes", "error"); }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function generate() {
    setGenerating(true);
    try {
      await api.post(`/tests/${testId}/access-codes`, {
        count,
        prefix: prefix.trim() || null,
        max_uses: maxUses.trim() === "" ? null : Math.max(1, parseInt(maxUses, 10) || 1),
      });
      toast(`Made ${count} code${count === 1 ? "" : "s"}`);
      await load();
    } catch (e: any) {
      toast(e?.response?.data?.detail ?? "Could not make codes", "error");
    } finally { setGenerating(false); }
  }

  async function revoke(id: string) {
    try { await api.delete(`/tests/${testId}/access-codes/${id}`); await load(); toast("Code revoked"); }
    catch (e: any) { toast(e?.response?.data?.detail ?? "Revoke failed", "error"); }
  }

  const active = (codes ?? []).filter((c) => !c.revoked);

  return (
    <div className="space-y-4">
      <div className="flex gap-3 flex-wrap items-end">
        <label className="text-xs text-gray-500">How many
          <input type="number" min={1} max={500} value={count}
            onChange={(e) => setCount(Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 1)))}
            className="input w-20 mt-1 block" />
        </label>
        <label className="text-xs text-gray-500">Uses each
          <input type="number" min={1} value={maxUses} placeholder="∞" onChange={(e) => setMaxUses(e.target.value)}
            className="input w-20 mt-1 block" />
        </label>
        <label className="text-xs text-gray-500">Prefix
          <input type="text" value={prefix} maxLength={16} onChange={(e) => setPrefix(e.target.value)}
            placeholder="optional" className="input w-28 mt-1 block uppercase" />
        </label>
        <button onClick={generate} disabled={generating} className="btn-primary">{generating ? "Making…" : "Make codes"}</button>
      </div>
      <p className="text-xs text-gray-400 -mt-2">One code per student, used once, is the usual setup. Leave “Uses each” blank for unlimited.</p>

      {codes === null ? <p className="text-sm text-gray-400">Loading…</p>
        : codes.length === 0 ? <p className="text-sm text-gray-400">No codes yet.</p>
        : (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400">{active.length} active · {codes.length} total</span>
              {active.length > 0 && <CopyButton text={active.map((c) => c.code).join("\n")} label="Copy active codes" />}
            </div>
            <div className="grid grid-cols-3 gap-1.5 max-h-64 overflow-y-auto">
              {codes.map((c) => (
                <div key={c.id} className={`group flex items-center justify-between rounded-lg border px-3 py-1.5 ${c.revoked ? "border-gray-100 bg-gray-50 opacity-60" : "border-gray-200"}`}>
                  <span className={`font-mono text-sm tracking-widest ${c.revoked ? "line-through text-gray-400" : "text-gray-800 select-all"}`}>{c.code}</span>
                  <span className="flex items-center gap-2 text-xs text-gray-400">
                    {c.max_uses === null ? `${c.use_count} used` : `${c.use_count}/${c.max_uses}`}
                    {!c.revoked && <button onClick={() => revoke(c.id)} className="text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:underline">Revoke</button>}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
    </div>
  );
}
