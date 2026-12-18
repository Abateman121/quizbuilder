"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import RichTextViewer, { tiptapToText } from "@/components/RichTextViewer";
import { useToast } from "@/components/Toast";
import { SkeletonRow, XIcon } from "@/components/ui";
import { ShortcutSheet, isTyping } from "@/components/Shortcuts";
import { plural, timeAgo, typeInfo } from "@/lib/questionTypes";

/*
 * Results.
 *   /results                 every test with its activity
 *   /results?test_id=…       one test: students (with grading) and per-question stats
 *   &grade=1                 open straight onto the answers waiting to be graded
 */

type Overview = {
  test_id: string; title: string; published: boolean; submitted: number; in_progress: number;
  awaiting_review: number; avg_score_pct: number | null; pass_rate_pct: number | null; last_submitted_at: string | null;
};
type Attempt = {
  id: string; test_id: string; taker_email: string | null; status: string; review_status: string;
  score_pct: number | null; passed: boolean | null; started_at: string; submitted_at: string | null;
};
type AnswerDetail = {
  question_id: string; question_type: string; prompt_json: any; options_json: any; correct_answer: any;
  value: any; auto_score: number | null; manual_score: number | null; needs_review: boolean;
  points: number; reviewer_comment: string | null; reviewed_at: string | null;
};
type Detail = Attempt & { test_title: string; answers: AnswerDetail[] };
type QStat = {
  question_id: string; order: number; question_type: string; prompt_json: any;
  answered: number; correct: number; needs_review: number; correct_pct: number | null;
};

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const who = (a: { taker_email: string | null }) => a.taker_email || "Anonymous";

function StatusBadge({ a }: { a: Attempt }) {
  if (a.status === "active") return <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">Taking it now</span>;
  if (a.status === "expired") return <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">Ran out of time</span>;
  if (a.review_status === "awaiting_review") return <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">✎ To grade</span>;
  if (a.review_status === "reviewed") return <span className="text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">Graded</span>;
  return <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">Submitted</span>;
}

function Score({ a }: { a: Attempt }) {
  if (a.score_pct === null) return <span className="text-gray-300">—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="w-16 h-1.5 rounded-full bg-gray-100 overflow-hidden">
        <span className={`block h-full ${a.passed === false ? "bg-red-400" : "bg-amber-500"}`} style={{ width: `${a.score_pct}%` }} />
      </span>
      <span className="font-semibold text-gray-900 tabular-nums w-10">{a.score_pct}%</span>
      {a.passed !== null && <span className={`text-[11px] font-semibold ${a.passed ? "text-green-700" : "text-red-600"}`}>{a.passed ? "pass" : "fail"}</span>}
    </span>
  );
}

function answerText(a: AnswerDetail) {
  const v = a.value;
  if (!v) return null;
  if (typeof v.text === "string") return v.text;
  const sel = Array.isArray(v.selected) ? v.selected : v.selected != null ? [v.selected] : [];
  if (a.question_type === "true_false") return sel[0] === "true" ? "True" : sel[0] === "false" ? "False" : String(sel[0] ?? "");
  if (Array.isArray(a.options_json)) {
    return sel.map((id: string) => {
      const i = a.options_json.findIndex((o: any) => String(o.id) === String(id));
      return i >= 0 ? `${LETTERS[i]}. ${tiptapToText(a.options_json[i].content_json)}` : String(id);
    }).join(", ");
  }
  return sel.join(", ");
}

// ── Grading drawer ────────────────────────────────────────────────────────────

function GradeRow({ a, n, sessionId, onSaved }: { a: AnswerDetail; n: number; sessionId: string; onSaved: (d: Detail) => void }) {
  const toast = useToast();
  const earned = a.manual_score ?? a.auto_score ?? 0;
  const [editing, setEditing] = useState(a.needs_review);
  const [score, setScore] = useState<number>(a.needs_review ? 0 : earned);
  const [comment, setComment] = useState(a.reviewer_comment ?? "");
  const [saving, setSaving] = useState(false);
  useEffect(() => { setEditing(a.needs_review); setScore(a.needs_review ? 0 : earned); setComment(a.reviewer_comment ?? ""); }, [a.question_id, a.needs_review]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(points = score) {
    setSaving(true);
    try {
      const r = await api.put(`/results/${sessionId}/answers/${a.question_id}/grade`, { score: points, comment: comment || null });
      onSaved(r.data); setEditing(false);
      toast(`Question ${n}: ${points} of ${a.points}`);
    } catch (e: any) { toast(e?.response?.data?.detail ?? "Could not save the grade", "error"); }
    finally { setSaving(false); }
  }

  const text = answerText(a);
  const ok = !a.needs_review && earned >= a.points;
  const part = !a.needs_review && earned > 0 && earned < a.points;

  return (
    <div className={`rounded-xl border p-4 space-y-2 ${a.needs_review ? "border-amber-300 bg-amber-50/40" : "border-gray-200 bg-white"}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold text-gray-400">Question {n} · {typeInfo(a.question_type).label}</span>
        {a.needs_review ? <span className="text-xs font-bold text-amber-700">✎ To grade</span>
          : <span className={`text-xs font-bold ${ok ? "text-green-700" : part ? "text-amber-700" : "text-red-600"}`}>{earned}/{a.points} {a.reviewed_at && <span className="font-normal text-gray-400">· graded</span>}</span>}
      </div>
      <RichTextViewer content={a.prompt_json} className="text-sm text-gray-900" />
      <div className="text-sm">
        <span className="text-xs text-gray-400">Answer</span>
        <p className="bg-gray-50 rounded-lg px-3 py-2 text-gray-800 whitespace-pre-wrap mt-0.5">{text || <em className="text-gray-400">No answer</em>}</p>
        {a.correct_answer != null && !["long_text"].includes(a.question_type) && (
          <p className="text-xs text-green-700 mt-1">Expected: {
            a.question_type === "short_text" ? a.correct_answer?.text
              : answerText({ ...a, value: { selected: a.question_type === "true_false" ? String(a.correct_answer).toLowerCase().replace(/^a$/, "true").replace(/^b$/, "false") : a.correct_answer } })
          }</p>
        )}
      </div>
      {editing ? (
        <div className="pt-1 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-500 mr-1">Points</span>
            {Array.from({ length: Math.min(a.points, 10) + 1 }, (_, i) => i).map((i) => (
              <button key={i} onClick={() => setScore(i)}
                className={`w-8 h-8 rounded-lg text-sm font-semibold border-2 transition ${score === i ? "border-amber-500 bg-amber-500 text-white" : "border-gray-200 text-gray-700 hover:border-gray-400"}`}>{i}</button>
            ))}
            {a.points > 10 && <input type="number" min={0} max={a.points} value={score} onChange={(e) => setScore(Math.max(0, Math.min(a.points, Number(e.target.value) || 0)))} className="input w-20" />}
            <span className="text-xs text-gray-400">of {a.points}</span>
          </div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comment for your records (optional)" className="input w-full" />
          <div className="flex justify-end gap-2">
            {!a.needs_review && <button onClick={() => setEditing(false)} className="btn-ghost">Cancel</button>}
            <button onClick={() => save()} disabled={saving} className="btn-primary">{saving ? "Saving…" : "Save grade"}</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          {a.reviewer_comment ? <p className="text-xs text-gray-500 italic">“{a.reviewer_comment}”</p> : <span />}
          <button onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-amber-700">Change points</button>
        </div>
      )}
    </div>
  );
}

function AttemptDrawer({ id, onClose, onChanged, onStep, position }: {
  id: string; onClose: () => void; onChanged: () => void; onStep: (dir: 1 | -1) => void; position: string;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setD(null); setErr("");
    api.get(`/results/${id}`).then((r) => setD(r.data)).catch(() => setErr("Could not load this attempt."));
  }, [id]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e)) return;
      if (e.key === "Escape") onClose();
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); onStep(1); }
      if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); onStep(-1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  const toGrade = d?.answers.filter((a) => a.needs_review).length ?? 0;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="w-full max-w-xl h-full bg-gray-50 shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="bg-white border-b border-gray-200 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-gray-900 truncate">{d ? who(d) : "…"}</p>
            {d && <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-2"><StatusBadge a={d} />{d.submitted_at && <span>handed in {timeAgo(d.submitted_at)}</span>}</p>}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {d && <span className="mr-2"><Score a={d} /></span>}
            <button onClick={() => onStep(-1)} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="Previous student (K)">↑</button>
            <button onClick={() => onStep(1)} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="Next student (J)">↓</button>
            <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Close"><XIcon /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {err && <p className="text-sm text-red-700">{err}</p>}
          {!d && !err && <><SkeletonRow /><SkeletonRow /></>}
          {d && toGrade > 0 && <p className="text-sm text-amber-900 bg-amber-100 rounded-lg px-3 py-2">{plural(toGrade, "answer")} to grade. The score appears once all are graded.</p>}
          {d?.answers.filter((a) => typeInfo(a.question_type).answerable).map((a, i) => (
            <GradeRow key={a.question_id} a={a} n={i + 1} sessionId={d.id} onSaved={(nd) => { setD(nd); onChanged(); }} />
          ))}
        </div>
        <div className="bg-white border-t border-gray-200 px-5 py-2 text-xs text-gray-400 flex justify-between">
          <span>{position}</span><span>J / K next / previous · Esc close</span>
        </div>
      </aside>
    </div>
  );
}

// ── One test ──────────────────────────────────────────────────────────────────

function TestResults({ testId, title, gradeFirst }: { testId: string; title: string; gradeFirst: boolean }) {
  const toast = useToast();
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [stats, setStats] = useState<QStat[] | null>(null);
  const [tab, setTab] = useState<"students" | "questions">("students");
  const [filter, setFilter] = useState<"all" | "grade" | "active">(gradeFirst ? "grade" : "all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const [a, s] = await Promise.all([api.get(`/results?test_id=${testId}`), api.get(`/results/questions?test_id=${testId}`)]);
      setAttempts(a.data); setStats(s.data); setErr("");
    } catch { setErr("Could not load the results. Check your connection and try again."); }
  }, [testId]);
  useEffect(() => { setAttempts(null); setStats(null); load(); }, [load]);

  useEffect(() => {
    if (gradeFirst && attempts && !open) {
      const first = attempts.find((a) => a.status === "submitted" && a.review_status === "awaiting_review");
      if (first) setOpen(first.id);
    }
  }, [gradeFirst, attempts]); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportCsv() {
    try {
      const r = await api.get(`/results/export/csv?test_id=${testId}`, { responseType: "blob" });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url; a.download = `results-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}.csv`; a.click();
      URL.revokeObjectURL(url);
      toast("Spreadsheet downloaded");
    } catch { toast("Could not download the results", "error"); }
  }

  const list = useMemo(() => (attempts ?? [])
    .filter((a) => filter === "all" || (filter === "grade" ? a.status === "submitted" && a.review_status === "awaiting_review" : a.status === "active"))
    .filter((a) => !search || who(a).toLowerCase().includes(search.toLowerCase())), [attempts, filter, search]);

  const submitted = (attempts ?? []).filter((a) => a.status === "submitted");
  const scored = submitted.filter((a) => a.score_pct !== null);
  const avg = scored.length ? Math.round(scored.reduce((n, a) => n + (a.score_pct ?? 0), 0) / scored.length) : null;
  const judged = scored.filter((a) => a.passed !== null);
  const passRate = judged.length ? Math.round(judged.filter((a) => a.passed).length / judged.length * 100) : null;
  const toGrade = submitted.filter((a) => a.review_status === "awaiting_review").length;
  const active = (attempts ?? []).filter((a) => a.status === "active").length;

  const step = useCallback((dir: 1 | -1) => {
    setOpen((cur) => {
      const i = list.findIndex((a) => a.id === cur);
      const nxt = list[i + dir];
      return nxt ? nxt.id : cur;
    });
  }, [list]);

  if (err) return <div className="card text-center py-8"><p className="text-gray-700 mb-3">{err}</p><button onClick={load} className="btn-primary">Try again</button></div>;
  if (!attempts || !stats) return <div className="space-y-2">{[1, 2, 3].map((i) => <SkeletonRow key={i} />)}</div>;

  if (!attempts.length) return (
    <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-2xl bg-white">
      <p className="text-gray-800 font-semibold mb-1">Nobody has taken this test yet</p>
      <p className="text-sm text-gray-500 mb-4">Share the code or link with your students — results show up here as they hand in.</p>
      <Link href="/tests" className="btn-primary">Go to Tests to share it</Link>
    </div>
  );

  return (
    <div>
      <div className="grid grid-cols-4 gap-3 mb-5">
        {[
          ["Handed in", String(submitted.length), active ? `${active} taking it now` : ""],
          ["Average", avg !== null ? `${avg}%` : "—", scored.length < submitted.length ? `${submitted.length - scored.length} not scored yet` : ""],
          ["Passed", passRate !== null ? `${passRate}%` : "—", passRate === null ? "no pass mark set" : `${judged.filter((a) => a.passed).length} of ${judged.length}`],
          ["To grade", String(toGrade), toGrade ? "open answers waiting" : "all graded"],
        ].map(([label, value, sub]) => (
          <div key={label} className={`card py-3 ${label === "To grade" && toGrade ? "border-amber-300 bg-amber-50" : ""}`}>
            <p className="text-xs text-gray-500">{label}</p>
            <p className="text-2xl font-black text-gray-900 tabular-nums">{value}</p>
            <p className="text-[11px] text-gray-400 h-4">{sub}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-b border-gray-200 mb-4">
        <div className="flex gap-1">
          {(["students", "questions"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${tab === t ? "border-amber-500 text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800"}`}>
              {t === "students" ? <>Students <span className="text-gray-400 font-normal">{attempts.length}</span></> : "Questions"}
            </button>
          ))}
        </div>
        <button onClick={exportCsv} className="btn-outline mb-2">↓ Download spreadsheet (.csv)</button>
      </div>

      {tab === "students" && (
        <>
          <div className="flex items-center gap-3 mb-3">
            <div className="flex bg-white border border-gray-200 rounded-lg p-0.5">
              {([["all", "All", attempts.length], ["grade", "To grade", toGrade], ["active", "In progress", active]] as const).map(([k, label, n]) => (
                <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1 rounded-md text-sm font-medium ${filter === k ? "bg-gray-900 text-white" : "text-gray-500 hover:text-gray-800"}`}>
                  {label} <span className={`text-xs ${filter === k ? "text-gray-300" : "text-gray-400"}`}>{n}</span>
                </button>
              ))}
            </div>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a student" className="input max-w-xs flex-1" />
          </div>
          <div className="card p-0 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 text-left">
                <tr><th className="px-4 py-2 font-medium">Student</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Score</th><th className="px-4 py-2 font-medium text-right">Handed in</th></tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} onClick={() => setOpen(a.id)} className="border-t border-gray-100 hover:bg-amber-50/40 cursor-pointer">
                    <td className="px-4 py-2.5 font-medium text-gray-900">{who(a)}</td>
                    <td className="px-4 py-2.5"><StatusBadge a={a} /></td>
                    <td className="px-4 py-2.5"><Score a={a} /></td>
                    <td className="px-4 py-2.5 text-right text-gray-500 text-xs">{a.submitted_at ? timeAgo(a.submitted_at) : `started ${timeAgo(a.started_at)}`}</td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-500">{filter === "grade" ? "Nothing left to grade. 🎉" : "No students match."}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "questions" && (
        stats.length === 0 ? <p className="text-sm text-gray-500 py-8 text-center">Question statistics appear once someone hands in.</p> : (
          <div className="space-y-2">
            <p className="text-xs text-gray-500">How each question went. The ones most students got wrong are worth a second look — the question may be unclear.</p>
            {stats.map((s, i) => {
              const pct = s.correct_pct;
              const tone = pct === null ? "bg-gray-300" : pct >= 75 ? "bg-green-500" : pct >= 40 ? "bg-amber-500" : "bg-red-500";
              return (
                <div key={s.question_id} className="card py-3 flex items-center gap-4">
                  <span className="w-6 text-right text-xs font-semibold text-gray-400">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900 truncate">{tiptapToText(s.prompt_json) || typeInfo(s.question_type).label}</p>
                    <p className="text-[11px] text-gray-400">{typeInfo(s.question_type).label} · {plural(s.answered, "answer")}{s.needs_review ? ` · ${s.needs_review} to grade` : ""}</p>
                  </div>
                  <div className="w-48 flex items-center gap-2">
                    <span className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden"><span className={`block h-full ${tone}`} style={{ width: `${pct ?? 0}%` }} /></span>
                    <span className="w-16 text-right text-sm font-semibold tabular-nums text-gray-900">{pct === null ? "—" : `${pct}%`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {open && (
        <AttemptDrawer id={open} onClose={() => setOpen(null)} onChanged={load} onStep={step}
          position={`${Math.max(1, list.findIndex((a) => a.id === open) + 1)} of ${list.length}`} />
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

function ResultsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const testId = params.get("test_id");
  const gradeFirst = params.get("grade") === "1";
  const [overview, setOverview] = useState<Overview[] | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.get("/results/overview").then((r) => setOverview(r.data)).catch(() => setErr("Could not load results. Check your connection and reload."));
  }, [testId]);

  const current = overview?.find((o) => o.test_id === testId);
  const withActivity = (overview ?? []).filter((o) => o.submitted || o.in_progress);
  const sorted = gradeFirst ? [...withActivity].sort((a, b) => b.awaiting_review - a.awaiting_review) : withActivity;

  return (
    <div className="max-w-5xl">
      <div className="flex items-center gap-3 mb-5">
        {testId && <Link href="/results" className="text-sm text-gray-400 hover:text-gray-700">← All results</Link>}
        <h1 className="text-2xl font-bold text-gray-900 truncate">{testId ? (current?.title ?? "Results") : "Results"}</h1>
        {testId && current && <Link href={`/tests/${testId}`} className="text-xs text-gray-400 hover:text-amber-700 ml-auto">Edit test</Link>}
      </div>

      {err && <div className="card text-gray-700">{err}</div>}

      {testId ? (
        <TestResults testId={testId} title={current?.title ?? "test"} gradeFirst={gradeFirst} />
      ) : !overview ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <SkeletonRow key={i} />)}</div>
      ) : !withActivity.length ? (
        <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-2xl bg-white">
          <p className="text-gray-800 font-semibold mb-1">No results yet</p>
          <p className="text-sm text-gray-500 mb-4">When students hand in a test, their scores show up here.</p>
          <Link href="/tests" className="btn-primary">Go to your tests</Link>
        </div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Test</th>
                <th className="px-4 py-2 font-medium text-right">Handed in</th>
                <th className="px-4 py-2 font-medium text-right">Average</th>
                <th className="px-4 py-2 font-medium text-right">Passed</th>
                <th className="px-4 py-2 font-medium text-right">To grade</th>
                <th className="px-4 py-2 font-medium text-right">Latest</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((o) => (
                <tr key={o.test_id} onClick={() => router.push(`/results?test_id=${o.test_id}${o.awaiting_review ? "&grade=1" : ""}`)} className="border-t border-gray-100 hover:bg-amber-50/40 cursor-pointer">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {o.title}
                    {o.in_progress > 0 && <span className="ml-2 text-[11px] text-blue-600">● {o.in_progress} taking it now</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.submitted}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold">{o.avg_score_pct !== null ? `${o.avg_score_pct}%` : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.pass_rate_pct !== null ? `${o.pass_rate_pct}%` : "—"}</td>
                  <td className="px-4 py-3 text-right">{o.awaiting_review ? <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">✎ {o.awaiting_review}</span> : <span className="text-gray-300">—</span>}</td>
                  <td className="px-4 py-3 text-right text-xs text-gray-500">{timeAgo(o.last_submitted_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(overview.length - withActivity.length) > 0 && (
            <p className="px-4 py-2 text-xs text-gray-400 border-t border-gray-100">{plural(overview.length - withActivity.length, "test")} with no attempts yet {overview.length - withActivity.length === 1 ? "is" : "are"} not listed.</p>
          )}
        </div>
      )}

      <ShortcutSheet title="Results" items={[
        { keys: ["J"], label: "Next student (in an open attempt)" },
        { keys: ["K"], label: "Previous student" },
        { keys: ["Esc"], label: "Close the attempt" },
      ]} />
    </div>
  );
}

export default function ResultsPage() {
  return <Suspense><ResultsInner /></Suspense>;
}
