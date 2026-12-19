"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, API_BASE } from "@/lib/api";
import RichTextViewer, { tiptapToText } from "@/components/RichTextViewer";
import { typeInfo, plural } from "@/lib/questionTypes";

/*
 * The student's side of a test.
 *
 *   info → (start) → questions → review → result
 *
 * - Answers save as they change: choices at once, typing after a short pause.
 *   Each question has its own queue, so a slow save never drops a newer answer.
 * - The attempt id is kept in this browser, so a reload or dropped connection
 *   resumes the same attempt with its answers (GET /sessions/{id}/resume).
 * - When time runs out the answers are submitted automatically.
 */

type Option = { id: string; content_json: any };
type Question = {
  id: string; type: string; prompt_json: any;
  options_json: any; points: number; order: number;
  block_title: string | null; context_json: any;
};
type Session = {
  id: string; test_id: string; status: string; expires_at: string | null;
  show_correct_answers: string; questions: Question[];
};
type TestInfo = {
  title: string; description: string | null; question_count: number; time_limit_minutes: number | null;
  access: string; allow_multiple_attempts: boolean; max_attempts: number | null; show_score: string;
  available: boolean; available_from: string | null; available_until: string | null;
};
type Feedback = { is_correct: boolean | null; needs_review: boolean; auto_score: number | null; correct_answer: any; options_json: any };
type AnswerResult = {
  question_id: string; type: string; prompt_json: any; options_json: any; correct_answer: any;
  value: any; auto_score: number | null; needs_review: boolean; is_correct: boolean | null;
};
type Result = {
  session_id: string; status: string; score_pct: number | null; passed: boolean | null;
  show_score: boolean; show_correct_answers: string; answers: AnswerResult[];
};
type SaveStatus = "idle" | "saving" | "saved" | "retrying";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
// Each option letter gets its own colour (honey, lagoon, iris, coral) until it's chosen.
const LETTER_TINT = ["bg-amber-100 text-amber-800", "bg-teal-100 text-teal-800", "bg-violet-100 text-violet-800", "bg-rose-100 text-rose-700"];

/** A short burst of confetti for a great score. */
function Confetti() {
  const colors = ["#f59400", "#ffc44f", "#0ea5a4", "#7c5cff", "#f25f5c", "#10b981"];
  const bits = Array.from({ length: 70 }, (_, i) => i);
  return (
    <div aria-hidden>
      {bits.map((i) => (
        <span key={i} className="confetti" style={{
          left: `${(i * 37) % 100}%`, background: colors[i % colors.length],
          ["--dx" as any]: `${((i * 53) % 120) - 60}px`, ["--rot" as any]: `${360 + ((i * 71) % 540)}deg`,
          ["--t" as any]: `${2.2 + ((i * 13) % 14) / 10}s`, ["--d" as any]: `${((i * 7) % 10) / 20}s`,
        }} />
      ))}
    </div>
  );
}
const CHOICE = ["multiple_choice", "multiple_select"];

/** True/false answers are "true"/"false"; older questions stored option ids "A"/"B". */
function tfWord(raw: any): string {
  const v = String(raw?.value ?? raw ?? "").toLowerCase();
  return v === "a" ? "true" : v === "b" ? "false" : v;
}
const storeKey = (token: string) => `qb_attempt_${token.toUpperCase()}`;

function isAnswered(q: Question, v: any): boolean {
  if (!typeInfo(q.type).answerable || ["audio_prompt", "video_prompt"].includes(q.type)) return false;
  if (v == null) return false;
  if (Array.isArray(v.selected)) return v.selected.length > 0;
  if (typeof v.selected === "string") return v.selected !== "";
  if (typeof v.text === "string") return v.text.trim() !== "";
  return false;
}

const needsAnswer = (q: Question) => typeInfo(q.type).answerable && !["audio_prompt", "video_prompt"].includes(q.type);

// ── Media helpers (unchanged behaviour) ───────────────────────────────────────

function SpeakButton({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);
  function speak() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = "en-US"; utt.rate = 0.85;
    utt.onstart = () => setSpeaking(true);
    utt.onend = () => setSpeaking(false);
    utt.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utt);
  }
  return (
    <button onClick={speak}
      className={`mt-4 px-8 py-4 rounded-2xl border-2 text-base font-semibold transition ${speaking ? "border-amber-500 bg-amber-50 text-amber-700" : "border-gray-200 bg-white text-gray-800 hover:border-amber-400"}`}>
      {speaking ? "🔊 Speaking…" : "🔊 Play the word"}
    </button>
  );
}

function AudioPromptPlayer({ mediaRef, promptText }: { mediaRef: any; promptText: string }) {
  if (mediaRef?.media_file_id) return <audio controls src={`${API_BASE}/media/${mediaRef.media_file_id}`} preload="auto" className="w-full mt-4 rounded" />;
  return <SpeakButton text={promptText} />;
}

function BlockContext({ context_json }: { context_json: any }) {
  if (!context_json) return null;
  const nodes: any[] = context_json?.content ?? [];
  if (nodes.length === 1 && nodes[0]?.type === "audio") {
    const a = nodes[0].attrs ?? {};
    return (
      <div className="flex flex-col items-center py-4 mb-5 bg-gray-50 rounded-xl border border-gray-200">
        <p className="text-sm text-gray-600 mb-1">Listen carefully</p>
        <AudioPromptPlayer mediaRef={a.media_file_id ? { media_file_id: a.media_file_id, mime_type: a.mime_type ?? "audio/mpeg" } : null} promptText={a.text ?? ""} />
      </div>
    );
  }
  if (nodes.length === 1 && nodes[0]?.type === "video") {
    const a = nodes[0].attrs ?? {};
    return a.media_file_id ? (
      <video controls className="w-full rounded-xl max-h-72 mb-5"><source src={`${API_BASE}/media/${a.media_file_id}`} type={a.mime_type ?? "video/mp4"} /></video>
    ) : null;
  }
  return (
    <div className="mb-5 p-4 bg-gray-50 rounded-xl border border-gray-200 max-h-[40vh] overflow-y-auto">
      <RichTextViewer content={context_json} className="text-sm text-gray-800 leading-relaxed" />
    </div>
  );
}

function Timer({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
  const [secs, setSecs] = useState<number | null>(null);
  const fired = useRef(false);
  useEffect(() => {
    const calc = () => Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000));
    const tick = () => {
      const s = calc(); setSecs(s);
      if (s === 0 && !fired.current) { fired.current = true; onExpire(); }
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [expiresAt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (secs === null) return null;
  const m = Math.floor(secs / 60), s = secs % 60;
  const low = secs < 60, warn = secs < 300;
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums text-sm px-2.5 py-1 rounded-full ring-1 ring-inset ${low ? "bg-red-100 text-red-700 ring-red-200 font-bold animate-pulse" : warn ? "bg-amber-100 text-amber-800 ring-amber-200 font-semibold" : "bg-white text-gray-700 ring-gray-200"}`}
      title="Time left" aria-live={low ? "polite" : "off"}>
      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 1.5M10 2h4" /></svg>
      {m}:{String(s).padStart(2, "0")}
    </span>
  );
}

function Brand({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Image src="/icon-64.png" alt="" width={small ? 24 : 32} height={small ? 24 : 32} className="rounded-md" />
      <span className={`font-display font-bold tracking-tight text-gray-900 ${small ? "text-[15px]" : "text-xl"}`}>Quiz<span className="text-honey">Builder</span></span>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10" style={{ backgroundImage: "var(--hex)" }}>
      <div className="mb-7 rise"><Brand /></div>
      <div className="rise relative bg-white rounded-3xl shadow-lift border border-gray-200/80 p-8 w-full max-w-md overflow-hidden" style={{ ["--i" as any]: 1 }}>
        <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundImage: "var(--honey)" }} />
        {children}
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function TakePage() {
  const { token } = useParams() as { token: string };
  const code = token.toUpperCase();

  const [info, setInfo] = useState<TestInfo | null>(null);
  const [infoError, setInfoError] = useState("");
  const [booting, setBooting] = useState(true);
  const [name, setName] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [current, setCurrent] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");

  // Save queue: newest value per question, one request in flight per question
  const latest = useRef<Record<string, any>>({});
  const inFlight = useRef<Record<string, Promise<void> | undefined>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const dirty = useRef<Set<string>>(new Set());
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  // ── Boot: resume an attempt in this browser, else show the test info ──
  useEffect(() => {
    (async () => {
      const saved = typeof window !== "undefined" ? localStorage.getItem(storeKey(code)) : null;
      if (saved) {
        try {
          const r = await api.get(`/sessions/${saved}/resume`);
          const { answers: savedAnswers, ...sess } = r.data;
          setSession(sess); setAnswers(savedAnswers ?? {}); latest.current = { ...(savedAnswers ?? {}) };
          const firstOpen = sess.questions.findIndex((q: Question) => needsAnswer(q) && !isAnswered(q, savedAnswers?.[q.id]));
          setCurrent(firstOpen >= 0 ? firstOpen : 0);
          setNotice("Welcome back — your answers were saved. Carry on where you left off.");
          setBooting(false);
          return;
        } catch (e: any) {
          if (e?.response?.status === 409) {
            try { setResult((await api.get(`/sessions/${saved}/result`)).data); setBooting(false); return; } catch { /* fall through */ }
          }
          localStorage.removeItem(storeKey(code));
        }
      }
      try { setInfo((await api.get(`/sessions/take/${code}/info`)).data); }
      catch (e: any) {
        setInfoError(e?.response?.status === 404
          ? `There's no test with the code ${code}. Check the code with your teacher.`
          : "Can't reach the test right now. Check your internet connection and reload the page.");
      }
      setBooting(false);
    })();
  }, [code]);

  // ── Saving ──
  const flushOne = useCallback(async (qId: string): Promise<void> => {
    const s = sessionRef.current;
    if (!s) return;
    if (inFlight.current[qId]) { await inFlight.current[qId]; if (!dirty.current.has(qId)) return; }
    const value = latest.current[qId];
    dirty.current.delete(qId);
    setSaveStatus("saving");
    const p = (async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          await api.put(`/sessions/${s.id}/answers/${qId}`, { value });
          break;
        } catch (e: any) {
          const status = e?.response?.status;
          if (status && status < 500) throw e;         // expired / submitted: don't retry
          setSaveStatus("retrying");
          await new Promise((r) => setTimeout(r, Math.min(8000, 1000 * 2 ** attempt)));
        }
      }
    })();
    inFlight.current[qId] = p.then(() => undefined, () => undefined);
    try {
      await p;
      if (dirty.current.has(qId)) return flushOne(qId);   // a newer value came in meanwhile
      setSaveStatus(Object.values(inFlight.current).some(Boolean) ? "saving" : "saved");
    } catch (e: any) {
      setError(e?.response?.data?.detail ?? "Your answer could not be saved.");
    } finally {
      inFlight.current[qId] = undefined;
      if (!Object.values(inFlight.current).some(Boolean) && !dirty.current.size) setSaveStatus("saved");
    }
  }, []);

  const flushAll = useCallback(async () => {
    Object.entries(timers.current).forEach(([qId, t]) => { clearTimeout(t); dirty.current.add(qId); });
    timers.current = {};
    const ids = Array.from(new Set([...Array.from(dirty.current), ...Object.keys(inFlight.current).filter((k) => inFlight.current[k])]));
    await Promise.all(ids.map((id) => flushOne(id)));
  }, [flushOne]);

  function answer(qId: string, value: any, typing = false) {
    setAnswers((a) => ({ ...a, [qId]: value }));
    latest.current[qId] = value;
    dirty.current.add(qId);
    clearTimeout(timers.current[qId]);
    if (typing) {
      setSaveStatus("saving");
      timers.current[qId] = setTimeout(() => { delete timers.current[qId]; flushOne(qId); }, 600);
    } else flushOne(qId);
  }

  // Leaving with unsaved typing: warn
  useEffect(() => {
    if (!session || result) return;
    const h = (e: BeforeUnloadEvent) => { if (dirty.current.size || Object.keys(timers.current).length) e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [session, result]);

  // ── Start / submit ──
  async function start(authToken?: string) {
    setBusy(true); setError("");
    try {
      const cfg = authToken ? { headers: { Authorization: `Bearer ${authToken}` } } : undefined;
      const res = await api.post(`/sessions/take/${code}`, { taker_email: name.trim() || null, access_code: accessCode.trim() || null }, cfg);
      localStorage.setItem(storeKey(code), res.data.id);
      setSession(res.data); setCurrent(0);
    } catch (e: any) {
      if (!e?.response) setError("Connection problem — check your internet and try again.");
      else if (e.response.status === 401) { setInfo((i) => i ? { ...i, access: "registered" } : i); setError("Sign in to take this test."); }
      else { const d = e.response.data?.detail; setError(typeof d === "string" ? d : "Could not start the test."); }
    } finally { setBusy(false); }
  }

  async function login() {
    if (!loginEmail || !loginPassword) { setError("Enter your email and password."); return; }
    setBusy(true); setError("");
    try {
      const res = await api.post("/auth/login", { email: loginEmail, password: loginPassword });
      await start(res.data.access_token);  // token used once, not stored: this may be a shared device
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setError(typeof d === "string" ? d : "Sign-in failed. Check your email and password.");
      setBusy(false);
    }
  }

  const submit = useCallback(async (auto = false) => {
    const s = sessionRef.current;
    if (!s) return;
    setBusy(true); setError("");
    try {
      if (!auto) await flushAll();
      else await Promise.race([flushAll(), new Promise((r) => setTimeout(r, 3000))]);
      const res = await api.post(`/sessions/${s.id}/submit`);
      setResult(res.data);
      setNotice(auto ? "Time's up — your answers were submitted." : "");
      window.scrollTo(0, 0);
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      if (typeof d === "string" && /already submitted/i.test(d)) {
        try { setResult((await api.get(`/sessions/${s.id}/result`)).data); return; } catch { /* show error */ }
      }
      setError(typeof d === "string" ? d : "Could not submit — check your connection and try again. Your answers are saved.");
    } finally { setBusy(false); }
  }, [flushAll]);

  async function check(q: Question) {
    const s = sessionRef.current;
    if (!s) return;
    try { setFeedback((f) => ({ ...f, [q.id]: undefined as any })); const r = await api.post(`/sessions/${s.id}/check/${q.id}`, { value: answers[q.id] }); setFeedback((f) => ({ ...f, [q.id]: r.data })); }
    catch { setError("Could not check the answer."); }
  }

  // ── Keyboard ──
  const questions = session?.questions ?? [];
  const q = questions[current];
  useEffect(() => {
    if (!session || result || reviewing || !q) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA"].includes(t.tagName) || t.isContentEditable;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing) { if (e.key === "Escape") t.blur(); return; }
      if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); next(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); setCurrent((c) => Math.max(0, c - 1)); return; }
      const k = e.key.toUpperCase();
      if (q.type === "true_false" && (k === "T" || k === "F" || k === "1" || k === "2")) {
        answer(q.id, { selected: k === "T" || k === "1" ? "true" : "false" }); return;
      }
      if (CHOICE.includes(q.type) && Array.isArray(q.options_json)) {
        const idx = /^[1-9]$/.test(k) ? Number(k) - 1 : LETTERS.indexOf(k);
        const opt = q.options_json[idx];
        if (k.length === 1 && opt) pick(q, opt.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function pick(q: Question, optId: string) {
    if (feedback[q.id]) return; // locked after checking
    if (q.type === "multiple_select") {
      const sel: string[] = answers[q.id]?.selected ?? [];
      answer(q.id, { selected: sel.includes(optId) ? sel.filter((x) => x !== optId) : [...sel, optId] });
    } else answer(q.id, { selected: optId });
  }
  function next() {
    if (current < questions.length - 1) { setCurrent(current + 1); window.scrollTo(0, 0); }
    else setReviewing(true);
  }

  // ── Screens ──

  if (booting) return <Shell><p className="text-center text-gray-400 py-6">Loading…</p></Shell>;

  if (result) return <ResultScreen result={result} notice={notice} />;

  if (!session) {
    if (infoError) return (
      <Shell>
        <p className="text-gray-800 font-semibold mb-2">Test not found</p>
        <p className="text-sm text-gray-600 mb-5">{infoError}</p>
        <Link href="/join" className="btn-primary w-full block text-center py-2.5">Enter a different code</Link>
      </Shell>
    );
    if (!info) return null;
    const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const notYet = !info.available && info.available_from && new Date(info.available_from) > new Date();
    return (
      <Shell>
        <h1 className="font-display text-[26px] leading-tight font-bold text-gray-900">{info.title}</h1>
        {info.description && <p className="text-sm text-gray-600 mt-1.5 whitespace-pre-line">{info.description}</p>}
        <ul className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <li className="flex items-center gap-3 bg-amber-50/70 ring-1 ring-inset ring-amber-200/60 rounded-2xl px-3 py-2.5">
            <span className="tile tile-honey w-9 h-9"><svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V14M12 17.5h.01" /><circle cx="12" cy="12" r="9.5" /></svg></span>
            <span><span className="block text-xs text-gray-500">Questions</span><span className="font-display font-bold text-lg leading-none text-gray-900">{info.question_count}</span></span>
          </li>
          <li className="flex items-center gap-3 bg-violet-50/70 ring-1 ring-inset ring-violet-200/60 rounded-2xl px-3 py-2.5">
            <span className="tile tile-iris w-9 h-9"><svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 1.5M10 2h4" /></svg></span>
            <span><span className="block text-xs text-gray-500">Time</span><span className="font-display font-bold text-lg leading-none text-gray-900">{info.time_limit_minutes ? `${info.time_limit_minutes} min` : "No limit"}</span></span>
          </li>
        </ul>
        <p className="text-xs text-gray-500 mt-3">
          Your answers save as you go — if you lose connection, open this link again to continue.
          {info.time_limit_minutes ? " The timer starts when you press Start." : ""}
          {info.allow_multiple_attempts ? (info.max_attempts ? ` You can take it up to ${info.max_attempts} times.` : " You can take it more than once.") : " You can take it once."}
        </p>

        {!info.available ? (
          <p className="mt-5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
            {notYet ? <>This test opens on <strong>{fmt(info.available_from!)}</strong>.</> : "This test has closed."}
          </p>
        ) : info.access === "registered" ? (
          <form className="mt-5 space-y-2.5" onSubmit={(e) => { e.preventDefault(); login(); }}>
            <p className="text-sm font-medium text-gray-700">Sign in with the account your teacher gave you</p>
            <input type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} placeholder="Email" autoComplete="username" className="input w-full" />
            <input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} placeholder="Password" autoComplete="current-password" className="input w-full" />
            {error && <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
            <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">{busy ? "Signing in…" : "Sign in and start"}</button>
          </form>
        ) : (
          <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); start(); }}>
            <div>
              <label className="label" htmlFor="name">Your name or email</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="So your teacher knows it's you" autoComplete="name" className="input w-full" autoFocus={info.access !== "code"} />
            </div>
            {info.access === "code" && (
              <div>
                <label className="label" htmlFor="code">Access code</label>
                <input id="code" value={accessCode} onChange={(e) => setAccessCode(e.target.value.toUpperCase())} placeholder="From your teacher"
                  autoCapitalize="characters" autoComplete="off" spellCheck={false} autoFocus
                  className="input w-full font-mono tracking-widest uppercase" />
              </div>
            )}
            {error && <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
            <button type="submit" disabled={busy || (info.access === "code" && !accessCode.trim())} className="btn-primary w-full !py-3 !text-base">
              {busy ? "Starting…" : <>Start the test <span aria-hidden>→</span></>}
            </button>
          </form>
        )}
      </Shell>
    );
  }

  const answerable = questions.filter(needsAnswer);
  const answeredCount = answerable.filter((x) => isAnswered(x, answers[x.id])).length;
  const unanswered = questions.map((x, i) => ({ x, i })).filter(({ x }) => needsAnswer(x) && !isAnswered(x, answers[x.id]));

  const header = (
    <header className="bg-white/80 backdrop-blur-xl border-b border-gray-200/80 sticky top-0 z-10">
      <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
        <Brand small />
        <div className="flex items-center gap-3 text-xs">
          <span className={saveStatus === "retrying" ? "text-red-600 font-semibold" : "text-gray-400"}>
            {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? "✓ Saved" : saveStatus === "retrying" ? "Offline — will retry" : ""}
          </span>
          <span className="text-gray-500"><strong className="text-gray-800">{answeredCount}</strong>/{answerable.length} answered</span>
          {session.expires_at && <Timer expiresAt={session.expires_at} onExpire={() => submit(true)} />}
        </div>
      </div>
      <div className="h-1.5 bg-gray-100">
        <div className="h-1.5 rounded-r-full transition-all duration-500 shadow-glow" style={{ backgroundImage: "var(--honey)", width: `${answerable.length ? (answeredCount / answerable.length) * 100 : 0}%` }} />
      </div>
    </header>
  );

  // Review before submitting
  if (reviewing) return (
    <div className="min-h-screen" style={{ backgroundImage: "var(--hex)" }}>
      {header}
      <main className="max-w-2xl mx-auto px-4 py-10 rise">
        <h1 className="font-display text-3xl font-bold text-gray-900">Ready to hand in?</h1>
        <p className="text-sm text-gray-600 mt-1">
          {unanswered.length
            ? <>You haven&apos;t answered <strong>{plural(unanswered.length, "question")}</strong>. Click one to go back to it.</>
            : "You've answered every question. You can still go back and change anything."}
        </p>
        <div className="grid grid-cols-8 sm:grid-cols-10 gap-2 mt-5">
          {questions.map((x, i) => !needsAnswer(x) ? null : (
            <button key={x.id} onClick={() => { setReviewing(false); setCurrent(i); }}
              className={`h-11 rounded-xl text-sm font-display font-bold transition hover:-translate-y-0.5 ${isAnswered(x, answers[x.id]) ? "text-white shadow-glow [background-image:var(--honey)]" : "border-2 border-dashed border-gray-300 text-gray-400 bg-white hover:border-amber-400 hover:text-amber-700"}`}
              title={tiptapToText(x.prompt_json).slice(0, 80)}>
              {answerable.indexOf(x) + 1}
            </button>
          ))}
        </div>
        {error && <p className="mt-5 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
        <div className="mt-8 flex items-center justify-between">
          <button onClick={() => setReviewing(false)} className="btn-outline">← Back to the questions</button>
          <button onClick={() => submit()} disabled={busy} className="btn-primary px-6 py-2.5 text-base">
            {busy ? "Submitting…" : unanswered.length ? "Submit anyway" : "Submit my answers"}
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-3 text-right">You can&apos;t change your answers after submitting.</p>
      </main>
    </div>
  );

  if (!q) return null;
  const info2 = typeInfo(q.type);
  const fb = feedback[q.id];
  const perQuestion = session.show_correct_answers === "per_question";
  const qNumber = needsAnswer(q) ? answerable.indexOf(q) + 1 : null;
  const correctIds = (c: any): string[] => Array.isArray(c) ? c.map(String) : c == null ? [] : [String(c?.value ?? c)];

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundImage: "var(--hex)" }}>
      {header}

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-8">
        {notice && (
          <div className="mb-4 text-sm text-gray-700 bg-white border border-amber-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3">
            <span>{notice}</span>
            <button onClick={() => setNotice("")} className="text-gray-400 hover:text-gray-700" aria-label="Dismiss">✕</button>
          </div>
        )}
        <div key={q.id} className="rise bg-white rounded-3xl shadow-lift border border-gray-200/80 p-6 sm:p-9">
          {q.block_title && <p className="text-xs font-bold text-amber-600 uppercase tracking-wide mb-3">{q.block_title}</p>}
          <BlockContext context_json={q.context_json} />

          <p className="text-xs font-semibold text-amber-700 mb-3 flex items-center gap-2">
            {qNumber ? <><span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5">Question {qNumber} of {answerable.length}</span><span className="text-gray-400 font-medium">{plural(q.points, "point")}</span></> : info2.label}
            {q.type === "multiple_select" && <span className="ml-2 text-gray-600 font-medium">Choose all that apply</span>}
          </p>

          {q.type === "audio_prompt" ? (
            <div className="flex flex-col items-center py-4">
              <p className="text-sm text-gray-500 mb-2">Listen carefully, then answer the next question.</p>
              <AudioPromptPlayer mediaRef={q.options_json} promptText={tiptapToText(q.prompt_json)} />
            </div>
          ) : (
            <RichTextViewer content={q.prompt_json} className="font-display text-[22px] sm:text-2xl font-semibold tracking-tight text-gray-900 leading-snug" />
          )}
          {q.type === "video_prompt" && q.options_json?.media_file_id && (
            <video controls className="w-full mt-3 rounded max-h-72"><source src={`${API_BASE}/media/${q.options_json.media_file_id}`} type={q.options_json.mime_type} /></video>
          )}

          {/* Answers */}
          {CHOICE.includes(q.type) && Array.isArray(q.options_json) && (
            <div className="space-y-2.5 mt-6" role={q.type === "multiple_select" ? "group" : "radiogroup"}>
              {q.options_json.map((opt: Option, i: number) => {
                const sel = answers[q.id]?.selected;
                const chosen = Array.isArray(sel) ? sel.includes(opt.id) : sel === opt.id;
                const right = fb && !fb.needs_review && correctIds(fb.correct_answer).includes(String(opt.id));
                const wrong = fb && !fb.needs_review && chosen && !right;
                return (
                  <button key={opt.id} type="button" onClick={() => pick(q, opt.id)}
                    role={q.type === "multiple_select" ? "checkbox" : "radio"} aria-checked={chosen}
                    style={{ ["--i" as any]: i }}
                    className={`rise group w-full flex items-center gap-3.5 text-left px-4 py-3.5 rounded-2xl border-2 transition duration-150 ${
                      right ? "border-green-500 bg-green-50" : wrong ? "border-red-400 bg-red-50" :
                      chosen ? "border-amber-400 bg-amber-50 shadow-[0_6px_20px_-8px_rgb(245_148_0/.5)]" : "border-gray-200 bg-white hover:border-amber-300 hover:-translate-y-px hover:shadow-soft"}`}>
                    <span className={`w-9 h-9 shrink-0 flex items-center justify-center text-sm font-display font-bold transition ${q.type === "multiple_select" ? "rounded-lg" : "rounded-xl"} ${
                      right ? "bg-green-500 text-white" : wrong ? "bg-red-500 text-white" : chosen ? "text-white animate-pop [background-image:var(--honey)] shadow-glow" : LETTER_TINT[i % 4]}`}>
                      {right ? "✓" : wrong ? "✗" : LETTERS[i]}
                    </span>
                    <RichTextViewer content={opt.content_json} className="flex-1 text-base text-gray-900" />
                  </button>
                );
              })}
            </div>
          )}

          {q.type === "true_false" && (
            <div className="grid grid-cols-2 gap-3 mt-5" role="radiogroup">
              {["true", "false"].map((v) => {
                const chosen = answers[q.id]?.selected === v;
                const right = fb && !fb.needs_review && tfWord(fb.correct_answer) === v;
                return (
                  <button key={v} type="button" role="radio" aria-checked={chosen} onClick={() => !fb && answer(q.id, { selected: v })}
                    className={`py-6 rounded-2xl border-2 font-display text-xl font-bold transition ${
                      right ? "border-green-500 bg-green-50 text-green-800" : fb && chosen ? "border-red-400 bg-red-50 text-red-700" :
                      chosen ? "border-transparent text-white shadow-glow [background-image:var(--honey)]" : "border-gray-200 bg-white hover:border-amber-300 hover:-translate-y-px text-gray-700"}`}>
                    {v === "true" ? "True" : "False"}
                  </button>
                );
              })}
            </div>
          )}

          {q.type === "short_text" && (
            <input className="input w-full mt-5 text-base py-2.5" value={answers[q.id]?.text ?? ""} placeholder="Type your answer"
              disabled={!!fb} onChange={(e) => answer(q.id, { text: e.target.value }, true)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); next(); } }} />
          )}
          {q.type === "long_text" && (
            <div className="mt-5">
              <textarea rows={8} className="input w-full text-base leading-relaxed" value={answers[q.id]?.text ?? ""} placeholder="Write your answer"
                disabled={!!fb} onChange={(e) => answer(q.id, { text: e.target.value }, true)} />
              <p className="text-xs text-gray-400 mt-1 text-right">{(answers[q.id]?.text ?? "").trim().split(/\s+/).filter(Boolean).length} words</p>
            </div>
          )}

          {/* Feedback after each question */}
          {perQuestion && needsAnswer(q) && (fb ? (
            <div className={`mt-4 rounded-xl px-4 py-3 text-sm font-semibold ${fb.needs_review ? "bg-gray-50 text-gray-700" : fb.is_correct ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
              {fb.needs_review ? "Saved — your teacher will grade this one." : fb.is_correct ? "✓ Correct!" : "✗ Not quite."}
              {!fb.needs_review && !fb.is_correct && q.type === "short_text" && fb.correct_answer?.text && (
                <span className="font-normal"> The answer is <strong>{fb.correct_answer.text}</strong>.</span>
              )}
            </div>
          ) : isAnswered(q, answers[q.id]) && (
            <button onClick={() => check(q)} className="mt-4 btn-outline">Check my answer</button>
          ))}
        </div>

        {error && <p className="mt-4 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      </main>

      {/* Navigation */}
      <nav className="bg-white/80 backdrop-blur-xl border-t border-gray-200/80 sticky bottom-0">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <button onClick={() => setCurrent(Math.max(0, current - 1))} disabled={current === 0} className="btn-outline">← Back</button>
          {questions.length <= 40 ? (
            <div className="hidden sm:flex flex-wrap justify-center gap-1 max-w-md">
              {questions.map((x, i) => (
                <button key={x.id} onClick={() => setCurrent(i)} aria-label={`Go to question ${i + 1}`}
                  className={`h-2.5 rounded-full transition-all ${i === current ? "w-6" : "w-2.5"} ${
                    !needsAnswer(x) ? "bg-gray-200" : isAnswered(x, answers[x.id]) ? "[background-image:var(--honey)]" : i === current ? "bg-gray-400" : "bg-gray-300"}`} />
              ))}
            </div>
          ) : <span className="text-xs text-gray-400">{current + 1} / {questions.length}</span>}
          <button onClick={next} className="btn-primary px-5">
            {current < questions.length - 1 ? "Next →" : "Review & submit"}
          </button>
        </div>
        <p className="hidden sm:block text-center text-[11px] text-gray-400 pb-2 -mt-1">
          Keys: {CHOICE.includes(q.type) ? "A–D or 1–4 to choose · " : q.type === "true_false" ? "T / F to choose · " : ""}Enter or → next · ← back
        </p>
      </nav>
    </div>
  );
}

// ── Result ────────────────────────────────────────────────────────────────────

function ResultScreen({ result, notice }: { result: Result; notice: string }) {
  const review = result.show_correct_answers !== "never" && result.answers.some((a) => a.options_json || a.correct_answer);
  const graded = result.answers.filter((a) => !a.needs_review && typeInfo(a.type).answerable);
  const correct = graded.filter((a) => a.is_correct).length;
  const waiting = result.answers.filter((a) => a.needs_review).length;
  const pct = result.score_pct;

  return (
    <div className="min-h-screen py-10 px-4" style={{ backgroundImage: "var(--hex)" }}>
      {result.show_score && pct !== null && pct >= 80 && <Confetti />}
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex justify-center"><Brand /></div>
        {notice && <p className="text-sm text-center text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">{notice}</p>}

        <div className="rise relative overflow-hidden bg-white rounded-3xl shadow-lift border border-gray-200/80 p-9 text-center">
          <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundImage: "var(--honey)" }} />
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 bg-green-50 ring-1 ring-green-200 rounded-full px-3 py-1">✓ Submitted</p>
          {result.show_score && pct !== null ? (
            <>
              <div className="relative w-40 h-40 mx-auto my-4">
                <svg viewBox="0 0 36 36" className="w-40 h-40 -rotate-90">
                  <defs>
                    <linearGradient id="ring-honey" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffc44f" /><stop offset="1" stopColor="#ea6a0c" /></linearGradient>
                    <linearGradient id="ring-leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6ee7b7" /><stop offset="1" stopColor="#059669" /></linearGradient>
                  </defs>
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#f3f0ea" strokeWidth="3" />
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke={result.passed === false ? "#f25f5c" : pct >= 80 ? "url(#ring-leaf)" : "url(#ring-honey)"} strokeWidth="3"
                    strokeDasharray={`${pct} 100`} strokeLinecap="round" className="[animation:ring-fill_1.1s_cubic-bezier(.2,.8,.2,1)_both]" style={{ ["--pct" as any]: pct }} />
                </svg>
                <span className="absolute inset-0 flex flex-col items-center justify-center"><span className="font-display text-5xl font-extrabold text-gray-900">{pct}<span className="text-2xl text-gray-400">%</span></span>{pct >= 80 && <span className="text-xs font-semibold text-green-700 mt-1">Brilliant!</span>}</span>
              </div>
              {review && graded.length > 0 && <p className="text-gray-600">{correct} of {graded.length} right</p>}
              {result.passed !== null && (
                <p className={`mt-2 inline-block px-3 py-1 rounded-full text-sm font-bold ${result.passed ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                  {result.passed ? "Passed" : "Not passed this time"}
                </p>
              )}
            </>
          ) : (
            <p className="text-xl font-bold text-gray-900 mt-2">Thanks — your answers are in.</p>
          )}
          {waiting > 0 && (
            <p className="text-sm text-gray-500 mt-3">Your teacher still has to grade {plural(waiting, "answer")}.{result.show_score ? " Your final score will be ready after that." : ""}</p>
          )}
          {!result.show_score && !waiting && <p className="text-sm text-gray-500 mt-2">Your teacher will share the results.</p>}
        </div>

        {review && (
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-gray-500 uppercase tracking-wide px-1">Your answers</h2>
            {result.answers.filter((a) => typeInfo(a.type).answerable).map((a, i) => {
              const sel = a.value?.selected;
              const picked = (id: string) => Array.isArray(sel) ? sel.map(String).includes(String(id)) : String(sel) === String(id);
              const isRight = (id: string) => Array.isArray(a.correct_answer) ? a.correct_answer.map(String).includes(String(id)) : String(a.correct_answer?.value ?? a.correct_answer) === String(id);
              return (
                <div key={a.question_id} className={`bg-white rounded-xl border p-5 space-y-3 ${a.is_correct === true ? "border-green-200" : a.is_correct === false ? "border-red-200" : "border-gray-200"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-semibold text-gray-400">Question {i + 1}</span>
                    {a.is_correct === true && <span className="text-xs font-bold text-green-700">✓ Right</span>}
                    {a.is_correct === false && <span className="text-xs font-bold text-red-600">✗ Wrong</span>}
                    {a.needs_review && <span className="text-xs font-bold text-gray-500">Waiting for your teacher</span>}
                  </div>
                  <RichTextViewer content={a.prompt_json} className="text-[15px] text-gray-900" />
                  {Array.isArray(a.options_json) && a.type !== "true_false" && (
                    <div className="space-y-1.5">
                      {a.options_json.map((o: any, j: number) => {
                        const right = a.correct_answer != null && isRight(o.id);
                        const mine = picked(o.id);
                        return (
                          <div key={o.id} className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm ${right ? "border-green-300 bg-green-50" : mine ? "border-red-300 bg-red-50" : "border-gray-100 text-gray-500"}`}>
                            <span className="w-5 text-xs font-bold text-gray-400">{LETTERS[j]}</span>
                            <RichTextViewer content={o.content_json} className="flex-1" />
                            {mine && <span className={`text-xs font-semibold ${right ? "text-green-700" : "text-red-600"}`}>your answer</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {a.type === "true_false" && (
                    <p className="text-sm text-gray-700">You said <strong>{sel === "true" ? "True" : sel === "false" ? "False" : "nothing"}</strong>
                      {a.correct_answer != null && a.is_correct === false && <> — the answer is <strong className="text-green-700">{tfWord(a.correct_answer) === "false" ? "False" : "True"}</strong></>}.</p>
                  )}
                  {(a.type === "short_text" || a.type === "long_text") && (
                    <div className="text-sm space-y-1">
                      <p className="bg-gray-50 rounded-lg px-3 py-2 text-gray-800 whitespace-pre-wrap">{a.value?.text || <em className="text-gray-400">No answer</em>}</p>
                      {a.correct_answer?.text && a.is_correct === false && <p className="text-green-700">Answer: <strong>{a.correct_answer.text}</strong></p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <p className="text-center text-xs text-gray-400">
          You can close this page. <Link href="/join" className="underline hover:text-gray-600">Take another test</Link>
        </p>
      </div>
    </div>
  );
}
