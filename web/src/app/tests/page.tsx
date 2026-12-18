"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { UploadIcon, SkeletonCard, XIcon } from "@/components/ui";
import TestPreview from "@/components/TestPreview";
import { Menu, MenuItem, DotsButton, download, slug } from "@/components/Menu";
import { ShortcutSheet, isTyping } from "@/components/Shortcuts";
import { plural, timeAgo } from "@/lib/questionTypes";

/*
 * The tests list. A row only says what the test is and how it's being used;
 * everything you do with a test happens on its own page, one tab per use
 * (Share with students, Results, Live game, Practice app). Chips on a row jump to that tab.
 */

type Test = {
  id: string; title: string; description: string | null; access: string;
  published_at: string | null; link_token: string | null;
  draw_count: number | null; practice_enabled: boolean; time_limit_minutes: number | null;
  blocks: { questions: any[] }[];
  submitted_count: number; in_progress_count: number; awaiting_review_count: number;
  avg_score_pct: number | null; last_submitted_at: string | null;
  live_game_count: number; last_live_at: string | null;
};

type Filter = "all" | "shared" | "live" | "practice" | "unused";

const FILTERS: { key: Filter; label: string; match: (t: Test) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "shared", label: "🔗 Shared with students", match: (t) => !!t.published_at || t.submitted_count > 0 },
  { key: "live", label: "🎮 Live games", match: (t) => t.live_game_count > 0 },
  { key: "practice", label: "📱 Practice app", match: (t) => t.practice_enabled },
  { key: "unused", label: "Not used yet", match: (t) => !t.published_at && !t.submitted_count && !t.live_game_count && !t.practice_enabled },
];

function questionCount(test: Test) {
  return test.blocks.reduce((n, b) => n + b.questions.length, 0);
}

// ── Row ───────────────────────────────────────────────────────────────────────

function Chip({ href, tone, children, title }: { href: string; tone: "green" | "gray" | "amber" | "blue" | "violet" | "indigo"; children: React.ReactNode; title?: string }) {
  const tones = {
    green: "bg-green-50 text-green-800 hover:bg-green-100",
    gray: "bg-gray-100 text-gray-600 hover:bg-gray-200",
    amber: "bg-amber-100 text-amber-800 hover:bg-amber-200 font-semibold",
    blue: "bg-blue-50 text-blue-700 hover:bg-blue-100",
    violet: "bg-violet-50 text-violet-700 hover:bg-violet-100",
    indigo: "bg-indigo-50 text-indigo-700 hover:bg-indigo-100",
  };
  return (
    <Link href={href} title={title} onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full transition ${tones[tone]}`}>
      {children}
    </Link>
  );
}

function TestRow({ t, onOpen, onPreview, onClone, onExport, onDelete }: {
  t: Test; onOpen: () => void; onPreview: () => void; onClone: () => void; onExport: () => void; onDelete: () => void;
}) {
  const qCount = questionCount(t);
  const base = `/tests/${t.id}`;
  const used = !!t.published_at || t.submitted_count > 0 || t.live_game_count > 0 || t.practice_enabled;

  return (
    <div onClick={onOpen} role="link" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen(); }}
      className="card flex items-center gap-4 cursor-pointer hover:border-amber-300 hover:shadow-sm transition focus:outline-none focus:ring-2 focus:ring-amber-300">
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-gray-900 truncate">{t.title}</p>
        <p className="text-xs text-gray-400 mt-0.5">
          {qCount === 0 ? <span className="text-amber-700">No questions yet</span>
            : t.draw_count ? `${t.draw_count} random section${t.draw_count === 1 ? "" : "s"} from ${plural(t.blocks.length, "section")}`
            : plural(qCount, "question")}
        </p>
        <div className="flex items-center gap-1.5 flex-wrap mt-2">
          {t.awaiting_review_count > 0 && (
            <Chip href={`${base}?tab=results&grade=1`} tone="amber">✎ {t.awaiting_review_count} to grade</Chip>
          )}
          {(t.published_at || t.submitted_count > 0) && (
            <Chip href={`${base}?tab=${t.submitted_count ? "results" : "share"}`} tone={t.published_at ? "green" : "gray"}
              title={t.published_at ? `Open to students · code ${t.link_token}` : "Closed to new students"}>
              🔗 {t.published_at ? "Open to students" : "Closed"}
              {t.submitted_count > 0 && <> · {t.submitted_count} handed in{t.avg_score_pct !== null && <> · avg {t.avg_score_pct}%</>}</>}
            </Chip>
          )}
          {t.in_progress_count > 0 && (
            <Chip href={`${base}?tab=results`} tone="blue">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />{t.in_progress_count} taking it now
            </Chip>
          )}
          {t.live_game_count > 0 && (
            <Chip href={`${base}?tab=live`} tone="violet" title={t.last_live_at ? `Last played ${timeAgo(t.last_live_at)}` : undefined}>
              🎮 Played live {t.live_game_count === 1 ? "once" : `${t.live_game_count}×`}
            </Chip>
          )}
          {t.practice_enabled && <Chip href={`${base}?tab=practice`} tone="indigo">📱 On the practice app</Chip>}
          {!used && qCount > 0 && <span className="text-xs text-gray-400">Not used yet</span>}
        </div>
      </div>

      <div onClick={(e) => e.stopPropagation()} className="shrink-0">
        <Menu button={() => <DotsButton />}>
          <MenuItem onClick={onPreview} label="Preview" hint="see it as a student" disabled={!qCount} />
          <MenuItem onClick={onClone} label="Duplicate" />
          <MenuItem onClick={onExport} label="Download a backup" hint=".json / .zip" />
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

  async function handleExport(t: Test) {
    try {
      const res = await api.get(`/tests/${t.id}/export`, { responseType: "blob" });
      const isZip = res.headers["content-type"]?.includes("zip");
      download(res.data, `quizbuilder_${slug(t.title)}.${isZip ? "zip" : "json"}`);
      toast("Backup downloaded");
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

  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, tests.filter(f.match).length])) as Record<Filter, number>;
  const toGrade = tests.reduce((n, t) => n + (t.awaiting_review_count || 0), 0);
  const filtered = tests
    .filter(FILTERS.find((f) => f.key === filter)!.match)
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
            {FILTERS.filter((f) => f.key === "all" || counts[f.key] > 0 || filter === f.key).map((f) => (
              <button key={f.key} onClick={() => setFilter(f.key)}
                className={`px-3 py-1 rounded-md text-sm font-medium whitespace-nowrap transition ${filter === f.key ? "bg-gray-900 text-white" : "text-gray-500 hover:text-gray-800"}`}>
                {f.label}
                <span className={`ml-1.5 text-xs ${filter === f.key ? "text-gray-300" : "text-gray-400"}`}>{counts[f.key]}</span>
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
          No tests {filter !== "all" && <>in “{FILTERS.find((f) => f.key === filter)!.label}” </>}{search && <>match &ldquo;{search}&rdquo;</>}.{" "}
          <button className="text-amber-600 font-medium hover:underline" onClick={() => { setSearch(""); setFilter("all"); }}>Show all tests</button>
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="space-y-2.5">
          {filtered.map((t) => (
            <TestRow
              key={t.id} t={t}
              onOpen={() => router.push(`/tests/${t.id}`)}
              onPreview={() => setPreviewId(t.id)}
              onClone={() => handleClone(t)}
              onExport={() => handleExport(t)}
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

      <ShortcutSheet title="Tests" items={[
        { keys: ["N"], label: "New test" },
        { keys: ["/"], label: "Search" },
      ]} />
    </div>
  );
}
