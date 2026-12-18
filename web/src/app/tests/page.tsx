"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { UploadIcon, SkeletonCard, XIcon } from "@/components/ui";
import TestPreview from "@/components/TestPreview";
import { ShareDialog } from "@/components/ShareDialog";
import { ShortcutSheet, isTyping } from "@/components/Shortcuts";
import { plural, timeAgo } from "@/lib/questionTypes";

type Test = {
  id: string; title: string; description: string | null; access: string;
  published_at: string | null; link_token: string | null;
  draw_count: number | null; practice_enabled: boolean; time_limit_minutes: number | null;
  blocks: { questions: any[] }[];
  submitted_count: number; in_progress_count: number; awaiting_review_count: number;
  avg_score_pct: number | null; last_submitted_at: string | null;
};

type Filter = "all" | "published" | "draft";

function questionCount(test: Test) {
  return test.blocks.reduce((n, b) => n + b.questions.length, 0);
}

function accessLabel(access: string) {
  return access === "open" ? "Anyone with the link" : access === "registered" ? "Signed-in users" : access === "code" ? "Access code" : access;
}

function slug(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30);
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ── Menus ─────────────────────────────────────────────────────────────────────

function Menu({ button, children, width = "w-56" }: { button: (open: boolean) => React.ReactNode; children: React.ReactNode; width?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handle(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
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

function MenuItem({ onClick, href, target, label, hint, danger, disabled }: {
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

function DotsButton() {
  return (
    <button className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors" aria-label="More actions">
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
        <circle cx="10" cy="4" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="10" cy="16" r="1.5" />
      </svg>
    </button>
  );
}

// ── Live game launcher ────────────────────────────────────────────────────────

function LiveDialog({ test, onClose }: { test: Test; onClose: () => void }) {
  const toast = useToast();
  const [seconds, setSeconds] = useState(20);
  const [busy, setBusy] = useState(false);
  async function launch() {
    setBusy(true);
    // Open the tab synchronously so the popup blocker allows it, then point it at the game.
    const tab = window.open("about:blank", "_blank");
    try {
      const res = await api.post("/live/games", { test_id: test.id, time_limit_seconds: seconds });
      const url = `/live/${res.data.game_id}/host`;
      if (tab) tab.location.href = url; else window.location.href = url;
      onClose();
    } catch (e: any) {
      tab?.close();
      toast(e?.response?.data?.detail ?? "Could not start the live game", "error");
      setBusy(false);
    }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Play live in class</h2>
            <p className="text-sm text-gray-500">{test.title}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100" aria-label="Close"><XIcon /></button>
        </div>
        <p className="text-sm text-gray-600">
          You show the questions on the big screen; students answer on their phones and race for points.
          Only multiple-choice and true/false questions are played.
        </p>
        <div>
          <p className="label">Time per question</p>
          <div className="grid grid-cols-4 gap-2">
            {[10, 20, 30, 60].map((s) => (
              <button key={s} onClick={() => setSeconds(s)}
                className={`py-2 rounded-lg border-2 text-sm font-semibold transition ${seconds === s ? "border-amber-500 bg-amber-50 text-amber-700" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}>
                {s} s
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-3">
          <button onClick={onClose} className="btn-ghost">Cancel</button>
          <button onClick={launch} disabled={busy} className="btn-primary">{busy ? "Starting…" : "Open the lobby"}</button>
        </div>
      </div>
    </div>
  );
}

// ── Row ───────────────────────────────────────────────────────────────────────

function TestRow({ t, onPublish, onShare, onPreview, onLive, onClone, onExport, onAppBundle, onDelete, busy }: {
  t: Test; busy: boolean;
  onPublish: () => void; onShare: () => void; onPreview: () => void; onLive: () => void;
  onClone: () => void; onExport: () => void; onAppBundle: () => void; onDelete: () => void;
}) {
  const qCount = questionCount(t);
  const published = !!t.published_at;

  return (
    <div className="card flex items-center gap-4 hover:border-gray-300 transition-colors">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <Link href={`/tests/${t.id}`} className="font-semibold text-gray-900 hover:text-amber-600 truncate">{t.title}</Link>
          {published
            ? <span className="text-[11px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-semibold">Published</span>
            : <span className="text-[11px] bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full font-semibold">Draft</span>}
          {published && t.link_token && (
            <button onClick={onShare} title="Share this test" className="font-mono text-xs font-bold tracking-wider text-amber-600 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded-md">
              {t.link_token}
            </button>
          )}
          {t.practice_enabled && <span className="text-[11px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full font-medium">📱 Practice app</span>}
        </div>
        <p className="text-xs text-gray-400 mt-1 flex items-center gap-1.5 flex-wrap">
          <span>
            {t.draw_count
              ? `${t.draw_count} random section${t.draw_count === 1 ? "" : "s"} from ${plural(t.blocks.length, "section")}`
              : plural(qCount, "question")}
          </span>
          <span>·</span><span>{accessLabel(t.access)}</span>
          {t.time_limit_minutes ? <><span>·</span><span>{t.time_limit_minutes} min</span></> : null}
        </p>
        {(t.submitted_count > 0 || t.in_progress_count > 0 || t.awaiting_review_count > 0) && (
          <p className="text-xs mt-1.5 flex items-center gap-3 flex-wrap">
            {t.submitted_count > 0 && (
              <Link href={`/results?test_id=${t.id}`} className="text-gray-600 hover:text-gray-900">
                <strong className="font-semibold">{t.submitted_count}</strong> submitted
                {t.avg_score_pct !== null && <> · avg <strong className="font-semibold">{t.avg_score_pct}%</strong></>}
                {t.last_submitted_at && <span className="text-gray-400"> · last {timeAgo(t.last_submitted_at)}</span>}
              </Link>
            )}
            {t.in_progress_count > 0 && (
              <span className="text-blue-600 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />{t.in_progress_count} taking it now
              </span>
            )}
            {t.awaiting_review_count > 0 && (
              <Link href={`/results?test_id=${t.id}&grade=1`} className="text-amber-700 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded-full font-semibold">
                ✎ {t.awaiting_review_count} to grade
              </Link>
            )}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {/* One main action per state: empty → add questions, draft → publish, published → share */}
        {qCount === 0 ? (
          <Link href={`/tests/${t.id}`} className="btn-primary">Add questions</Link>
        ) : !published ? (
          <>
            <Link href={`/tests/${t.id}`} className="btn-outline">Edit</Link>
            <button onClick={onPublish} disabled={busy} className="btn-primary">{busy ? "Publishing…" : "Publish"}</button>
          </>
        ) : (
          <>
            <Link href={`/tests/${t.id}`} className="btn-outline">Edit</Link>
            <Link href={`/results?test_id=${t.id}`} className="btn-outline">Results</Link>
            <button onClick={onShare} className="btn-primary">Share</button>
          </>
        )}
        <Menu button={() => <DotsButton />}>
          <MenuItem onClick={onPreview} label="Preview" hint="see it as a student" />
          {published && <MenuItem onClick={onLive} label="Play live in class" />}
          {published && t.link_token && <MenuItem href={`/take/${t.link_token}`} target="_blank" label="Open the student page" />}
          {!published && qCount > 0 && <MenuItem href={`/results?test_id=${t.id}`} label="Results" />}
          <div className="border-t border-gray-100 my-1" />
          <MenuItem onClick={onClone} label="Duplicate" />
          <MenuItem onClick={onExport} label="Download a backup" hint=".json / .zip" />
          {t.practice_enabled && <MenuItem onClick={onAppBundle} label="Download for the app" />}
          <div className="border-t border-gray-100 my-1" />
          <MenuItem onClick={onDelete} label="Delete" danger />
        </Menu>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function TestsPage() {
  const toast = useToast();
  const router = useRouter();
  const [tests, setTests] = useState<Test[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [shareTest, setShareTest] = useState<Test | null>(null);
  const [liveTest, setLiveTest] = useState<Test | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try { setTests((await api.get("/tests")).data); setLoadError(""); }
    catch { setLoadError("Could not load your tests. Check that the server is running, then try again."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Keyboard: N new test, / search
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n" || e.key === "N") { e.preventDefault(); router.push("/tests/new"); }
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  async function handlePublish(t: Test) {
    setBusyId(t.id);
    try {
      await api.post(`/tests/${t.id}/publish`);
      const fresh: Test[] = (await api.get("/tests")).data;
      setTests(fresh);
      const pub = fresh.find((x) => x.id === t.id);
      toast("Published — students can take it now", "success", pub ? { action: { label: "Share", run: () => setShareTest(pub) } } : undefined);
    } catch (e: any) { toast(e?.response?.data?.detail ?? "Could not publish", "error"); }
    finally { setBusyId(null); }
  }

  async function handleDelete(t: Test) {
    setTests((list) => list.filter((x) => x.id !== t.id));
    try {
      await api.delete(`/tests/${t.id}`);
      toast(`Deleted “${t.title}”`, "success", {
        action: {
          label: "Undo",
          run: async () => {
            try { await api.post(`/tests/${t.id}/restore`); await load(true); toast("Test restored"); }
            catch { toast("Could not restore the test", "error"); }
          },
        },
      });
    } catch (e: any) {
      toast(e?.response?.data?.detail ?? "Could not delete", "error");
      load(true);
    }
  }

  async function handleClone(t: Test) {
    try { await api.post(`/tests/${t.id}/clone`); toast(`Made a copy of “${t.title}”`); load(true); }
    catch (e: any) { toast(e?.response?.data?.detail ?? "Could not duplicate", "error"); }
  }

  async function handleExport(t: Test, what: "backup" | "app") {
    try {
      const res = await api.get(`/tests/${t.id}/export`, { responseType: "blob" });
      const isZip = res.headers["content-type"]?.includes("zip");
      download(res.data, `quizbuilder_${slug(t.title)}.${isZip ? "zip" : "json"}`);
      toast(what === "app" ? "Downloaded — open it in the app to study offline" : "Backup downloaded");
    } catch { toast("Download failed", "error"); }
  }

  async function importFile(file: File) {
    setImporting(true); setImportError("");
    const name = file.name.toLowerCase();
    try {
      let res;
      if (name.endsWith(".csv")) {
        const form = new FormData(); form.append("file", file);
        res = await api.post("/tests/import-csv", form, { headers: { "Content-Type": "multipart/form-data" } });
      } else if (name.endsWith(".zip")) {
        const form = new FormData(); form.append("file", file);
        res = await api.post("/tests/import-bundle", form, { headers: { "Content-Type": "multipart/form-data" } });
      } else if (name.endsWith(".json")) {
        let body;
        try { body = JSON.parse(await file.text()); }
        catch { throw { response: { data: { detail: `${file.name} isn't valid JSON.` } } }; }
        res = await api.post("/tests/import", body);
      } else {
        throw { response: { data: { detail: `${file.name}: QuizBuilder imports .json, .zip and .csv files.` } } };
      }
      toast(`Imported “${res.data.title}”`, "success", { action: { label: "Open", run: () => router.push(`/tests/${res.data.id}`) } });
      load(true);
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setImportError(typeof d === "string" ? d : `Could not import ${file.name} — check the file format.`);
    } finally { setImporting(false); }
  }

  // Drop a file anywhere on the page to import it
  function onDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes("Files")) return;
    dragDepth.current++; setDragging(true);
  }
  function onDragLeave() { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }
  function onDrop(e: React.DragEvent) {
    e.preventDefault(); dragDepth.current = 0; setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    files.reduce((p, f) => p.then(() => importFile(f)), Promise.resolve());
  }

  const counts = {
    all: tests.length,
    published: tests.filter((t) => t.published_at).length,
    draft: tests.filter((t) => !t.published_at).length,
  };
  const toGrade = tests.reduce((n, t) => n + (t.awaiting_review_count || 0), 0);
  const filtered = tests
    .filter((t) => filter === "all" || (filter === "published" ? !!t.published_at : !t.published_at))
    .filter((t) => !search || t.title.toLowerCase().includes(search.toLowerCase()));

  return (
    <div
      className="max-w-5xl relative min-h-[80vh]"
      onDragEnter={onDragEnter} onDragLeave={onDragLeave}
      onDragOver={(e) => e.preventDefault()} onDrop={onDrop}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Tests</h1>
          {toGrade > 0 && (
            <Link href="/results?grade=1" className="text-sm text-amber-700 hover:underline">
              ✎ {plural(toGrade, "answer")} waiting for you to grade
            </Link>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Menu width="w-72" button={() => (
            <button disabled={importing} className="btn-outline"><UploadIcon />{importing ? "Importing…" : "Import"}</button>
          )}>
            <MenuItem onClick={() => fileInputRef.current?.click()} label="Test or backup" hint=".json  .zip" />
            <MenuItem onClick={() => fileInputRef.current?.click()} label="Spreadsheet of questions" hint=".csv" />
            <p className="px-4 pt-1 pb-2 text-xs text-gray-400">Tip: you can also drop files anywhere on this page.</p>
          </Menu>
          <input ref={fileInputRef} type="file" multiple accept=".json,.zip,.csv,application/json,application/zip,text/csv" className="hidden"
            onChange={(e) => { const fs = Array.from(e.target.files ?? []); fs.reduce((p, f) => p.then(() => importFile(f)), Promise.resolve()); e.target.value = ""; }} />
          <Link href="/tests/new" className="btn-primary" title="New test (N)">+ New test</Link>
        </div>
      </div>

      {importError && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2 flex items-start justify-between gap-3">
          <span>{importError}</span>
          <button onClick={() => setImportError("")} className="text-red-400 hover:text-red-700" aria-label="Dismiss"><XIcon /></button>
        </div>
      )}

      {/* Filters + search */}
      {!loading && tests.length > 0 && (
        <div className="flex items-center gap-3 mb-4">
          <div className="flex bg-white border border-gray-200 rounded-lg p-0.5">
            {(["all", "published", "draft"] as Filter[]).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md text-sm font-medium transition ${filter === f ? "bg-gray-900 text-white" : "text-gray-500 hover:text-gray-800"}`}>
                {f === "all" ? "All" : f === "published" ? "Published" : "Drafts"}
                <span className={`ml-1.5 text-xs ${filter === f ? "text-gray-300" : "text-gray-400"}`}>{counts[f]}</span>
              </button>
            ))}
          </div>
          <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setSearch(""); (e.target as HTMLInputElement).blur(); } }}
            placeholder="Search tests   /" className="input flex-1 max-w-xs" />
        </div>
      )}

      {loading && <div className="space-y-3">{[1, 2, 3].map((i) => <SkeletonCard key={i} />)}</div>}

      {!loading && loadError && (
        <div className="card text-center py-10">
          <p className="text-gray-700 font-medium mb-3">{loadError}</p>
          <button onClick={() => load()} className="btn-primary">Try again</button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !loadError && tests.length === 0 && (
        <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-2xl bg-white/50">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-amber-50 flex items-center justify-center text-3xl">🐝</div>
          <p className="text-gray-800 font-semibold text-lg mb-1">Make your first test</p>
          <p className="text-sm text-gray-500 mb-5 max-w-sm mx-auto">
            Write questions here, or bring them in from a spreadsheet (.csv) or a QuizBuilder file. You can drop a file right on this box.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link href="/tests/new" className="btn-primary">+ New test</Link>
            <button onClick={() => fileInputRef.current?.click()} className="btn-outline"><UploadIcon /> Import a file</button>
          </div>
        </div>
      )}

      {!loading && tests.length > 0 && filtered.length === 0 && (
        <div className="text-center py-10 text-sm text-gray-500">
          No {filter === "all" ? "" : filter === "published" ? "published " : "draft "}tests{search && <> match &ldquo;{search}&rdquo;</>}.{" "}
          <button className="text-amber-600 font-medium hover:underline" onClick={() => { setSearch(""); setFilter("all"); }}>Show all tests</button>
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="space-y-2.5">
          {filtered.map((t) => (
            <TestRow
              key={t.id} t={t} busy={busyId === t.id}
              onPublish={() => handlePublish(t)}
              onShare={() => setShareTest(t)}
              onPreview={() => setPreviewId(t.id)}
              onLive={() => setLiveTest(t)}
              onClone={() => handleClone(t)}
              onExport={() => handleExport(t, "backup")}
              onAppBundle={() => handleExport(t, "app")}
              onDelete={() => handleDelete(t)}
            />
          ))}
        </div>
      )}

      {dragging && (
        <div className="absolute inset-0 z-40 rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50/90 flex items-center justify-center pointer-events-none">
          <div className="text-center">
            <UploadIcon className="w-10 h-10 mx-auto text-amber-500 mb-2" />
            <p className="text-lg font-semibold text-amber-800">Drop to import</p>
            <p className="text-sm text-amber-700">.json, .zip or .csv</p>
          </div>
        </div>
      )}

      {previewId && <TestPreview testId={previewId} onClose={() => setPreviewId(null)} />}
      {shareTest && <ShareDialog test={shareTest} onClose={() => setShareTest(null)} />}
      {liveTest && <LiveDialog test={liveTest} onClose={() => setLiveTest(null)} />}

      <ShortcutSheet title="Tests" items={[
        { keys: ["N"], label: "New test" },
        { keys: ["/"], label: "Search" },
      ]} />
    </div>
  );
}
