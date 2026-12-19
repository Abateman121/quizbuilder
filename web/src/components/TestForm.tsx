"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import RichTextEditor from "@/components/RichTextEditor";
import { tiptapToText } from "@/components/RichTextViewer";
import { useToast } from "@/components/Toast";
import TestPreview from "@/components/TestPreview";
import { StudentLink, AccessCodes, PracticeQr } from "@/components/Sharing";
import TestResults from "@/components/TestResults";
import { Menu, MenuItem, DotsButton, download, slug } from "@/components/Menu";
import { ShortcutSheet, isTyping } from "@/components/Shortcuts";
import { QUESTION_TYPES, typeInfo, plural } from "@/lib/questionTypes";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor,
  useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy,
  useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Icon from "@/components/Icon";

/*
 * A test's page. The questions are made once; each tab is one way to use them:
 *   Overview      where a test opens: how it's being used, never its questions or
 *                 answers — safe to have on a projector in front of the class
 *   Questions     write and arrange them
 *   Share with students   they take it on their own (code / link) and get scored
 *   Results       those students' scores, and grading written answers
 *   Live game     play it in class on the big screen
 *   Practice app  students study it offline on their phones
 * The tab is kept in the address (?tab=share) so lists can link straight to it.
 *
 * - Questions are stored as soon as you press "Save question" (POST/PUT /questions).
 * - Everything else — title, settings, which questions are in which section and in
 *   what order — saves itself a moment after each change (PUT /tests/{id}); a new
 *   test is created on its first save and the URL switches to /tests/{id}.
 * - Ctrl+S saves right away. Leaving with a save still pending flushes it first.
 */

// ── Types ─────────────────────────────────────────────────────────────────────

type QuestionData = {
  id: string; type: string; prompt_json: any;
  options_json: any; correct_answer: any; explanation_json: any;
  points: number; tags: string[];
};

type BlockQuestion = { question_id: string; data: QuestionData };
type Block = { key: string; title: string; context_json: any; questions: BlockQuestion[] };

type Option = { id: string; text: string };
type QForm = {
  blockIdx: number;
  editingId: string | null;
  type: string;
  prompt_json: any;
  options: Option[];
  correct: string[];          // option ids; [text] for short answer; ["true"|"false"] for true/false
  explanation_json: any;
  showExplanation: boolean;
  points: number;
  tags: string;
  media_file_id: string;
  media_mime_type: string;
};

type Settings = typeof defaultSettings;
type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "needs-title";

type Activity = {
  submitted_count: number; in_progress_count: number; awaiting_review_count: number;
  avg_score_pct: number | null; live_game_count: number; last_live_at: string | null;
};
type Tab = "overview" | "questions" | "share" | "results" | "live" | "practice";
/** `pick` labels the ways to use a test in the "Ready?" choice under the questions. */
const TABS: { key: Tab; label: string; icon: string; tile?: string; hint: string; pick?: string }[] = [
  { key: "overview", label: "Overview", icon: "eye", hint: "How this test is being used — no questions or answers shown" },
  { key: "questions", label: "Questions", icon: "pencil", hint: "Write and arrange the questions" },
  { key: "share", label: "Share with students", icon: "link", tile: "tile-honey", hint: "Students take it on their own devices and get a score", pick: "Share with students" },
  { key: "results", label: "Results", icon: "results", hint: "Scores of students who took it, and grading" },
  { key: "live", label: "Live game", icon: "live", tile: "tile-iris", hint: "Play it in class on the big screen", pick: "Play it live" },
  { key: "practice", label: "Practice app", icon: "phone", tile: "tile-lagoon", hint: "Students study it offline on their phones", pick: "Practise on phones" },
];

const defaultSettings = {
  title: "", description: "", mode: "async", access: "open",
  time_limit_minutes: "" as string | number, allow_multiple_attempts: false, max_attempts: "" as string | number,
  randomize_questions: false, randomize_options: false,
  show_score: "at_end", show_correct_answers: "never",
  passing_score_pct: "" as string | number, multiple_select_scoring: "all_or_nothing",
  draw_count: "" as string | number, available_from: "", available_until: "",
  practice_enabled: false,
};

const CHOICE_TYPES = ["multiple_choice", "multiple_select"];
const BLOCK_COLORS = ["#f59e0b", "#3b82f6", "#10b981", "#8b5cf6", "#f43f5e", "#06b6d4", "#f97316", "#84cc16"];
let _key = 0;
const newKey = () => `b${++_key}`;
const emptyBlock = (): Block => ({ key: newKey(), title: "", context_json: null, questions: [] });

function optionText(o: any): string {
  return o?.content_json?.content?.[0]?.content?.[0]?.text ?? "";
}

function nextOptionId(options: Option[]) {
  const used = new Set(options.map((o) => o.id.toLowerCase()));
  for (let i = 0; i < 26; i++) {
    const id = String.fromCharCode(97 + i);
    if (!used.has(id)) return id;
  }
  return `o${options.length + 1}`;
}

function tfValue(q: QuestionData): string {
  const raw = String(q.correct_answer?.value ?? q.correct_answer ?? "").toLowerCase();
  if (raw === "true" || raw === "false") return raw;
  const opt = Array.isArray(q.options_json) ? q.options_json.find((o: any) => String(o.id).toLowerCase() === raw) : null;
  const t = optionText(opt).trim().toLowerCase();
  if (t === "true" || t === "false") return t;
  return raw === "a" ? "true" : raw === "b" ? "false" : "";
}

function emptyForm(blockIdx: number, type = "multiple_choice"): QForm {
  return {
    blockIdx, editingId: null, type, prompt_json: null,
    options: [{ id: "a", text: "" }, { id: "b", text: "" }, { id: "c", text: "" }, { id: "d", text: "" }],
    correct: [], explanation_json: null, showExplanation: false, points: 1, tags: "",
    media_file_id: "", media_mime_type: "",
  };
}

function questionToForm(blockIdx: number, q: QuestionData): QForm {
  const opts: Option[] = Array.isArray(q.options_json) ? q.options_json.map((o: any) => ({ id: String(o.id), text: optionText(o) })) : [];
  const mediaRef = ["audio_prompt", "video_prompt"].includes(q.type) && !Array.isArray(q.options_json) ? q.options_json : null;
  let correct: string[] = [];
  if (q.type === "short_text") correct = q.correct_answer?.text ? [q.correct_answer.text] : [];
  else if (q.type === "true_false") correct = tfValue(q) ? [tfValue(q)] : [];
  else if (q.type === "multiple_select") correct = (Array.isArray(q.correct_answer) ? q.correct_answer : q.correct_answer?.values ?? []).map(String);
  else if (q.correct_answer != null) correct = [String(q.correct_answer?.value ?? q.correct_answer)];
  return {
    blockIdx, editingId: q.id, type: q.type, prompt_json: q.prompt_json,
    options: opts.length ? opts : emptyForm(0).options,
    correct, explanation_json: q.explanation_json, showExplanation: !!q.explanation_json,
    points: q.points, tags: (q.tags || []).join(", "),
    media_file_id: mediaRef?.media_file_id ?? "", media_mime_type: mediaRef?.mime_type ?? "",
  };
}

/** What a question row shows as its answer, e.g. "✓ B", "✓ True", "✓ “Paris”". */
function answerSummary(q: QuestionData): string {
  if (q.type === "true_false") { const v = tfValue(q); return v ? `✓ ${v === "true" ? "True" : "False"}` : "No answer set"; }
  if (q.type === "short_text") return q.correct_answer?.text ? `✓ “${q.correct_answer.text}”` : "Graded by you";
  if (q.type === "long_text") return "Graded by you";
  if (!typeInfo(q.type).answerable || !Array.isArray(q.options_json)) return "";
  const ids: string[] = q.type === "multiple_select"
    ? (Array.isArray(q.correct_answer) ? q.correct_answer : q.correct_answer?.values ?? []).map(String)
    : q.correct_answer != null ? [String(q.correct_answer?.value ?? q.correct_answer)] : [];
  const letters = q.options_json
    .map((o: any, i: number) => (ids.includes(String(o.id)) ? String.fromCharCode(65 + i) : null))
    .filter(Boolean);
  return letters.length ? `✓ ${letters.join(", ")}` : "No answer set";
}

// ── Small pieces ──────────────────────────────────────────────────────────────

function SortableItem({ id, children }: { id: string; children: (handle: Record<string, unknown>) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, position: "relative", zIndex: isDragging ? 10 : undefined }}>
      {/* drag attributes go on the handle only, so the section itself isn't announced as a button */}
      {children({ ...attributes, ...(listeners ?? {}) })}
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none py-1">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`mt-0.5 w-9 h-5 rounded-full shrink-0 transition relative ${checked ? "bg-amber-500" : "bg-gray-300"}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </button>
      <span>
        <span className="block text-sm font-medium text-gray-800">{label}</span>
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </span>
    </label>
  );
}

function Choice<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[];
}) {
  return (
    <div className={`grid gap-2 ${options.length === 2 ? "grid-cols-2" : options.length === 4 ? "grid-cols-2" : "grid-cols-3"}`}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`text-left px-3 py-2 rounded-lg border-2 transition ${value === o.value ? "border-amber-500 bg-amber-50" : "border-gray-200 hover:border-gray-300 bg-white"}`}>
          <span className={`block text-sm font-semibold ${value === o.value ? "text-amber-800" : "text-gray-800"}`}>{o.label}</span>
          {o.hint && <span className="block text-xs text-gray-500 leading-snug">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/** One way of using a test, on the Overview. */
function UseCard({ i, tile, icon, title, blurb, status, extra, action }: {
  i: number; tile: string; icon: string; title: string; blurb: string;
  status: React.ReactNode; extra?: React.ReactNode; action: React.ReactNode;
}) {
  return (
    <div style={{ ["--i" as any]: i }} className="rise card card-hover relative overflow-hidden flex flex-col !p-5">
      <div className={`absolute -top-16 -right-16 w-40 h-40 rounded-full opacity-[0.12] blur-2xl ${tile}`} />
      <span className={`tile ${tile} w-11 h-11`}><Icon name={icon} className="w-[22px] h-[22px]" /></span>
      <p className="font-display font-bold text-lg text-gray-900 mt-4">{title}</p>
      <p className="text-sm text-gray-500 mt-1 flex-1 leading-snug">{blurb}</p>
      <div className="text-sm mt-4">{status}</div>
      {extra && <div className="mt-1">{extra}</div>}
      <div className="mt-4">{action}</div>
    </div>
  );
}

function SettingsCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-4">
      <h3 className="text-sm font-bold text-gray-900">{title}</h3>
      {children}
    </section>
  );
}

function SharedContextEditor({ value, onChange, editorKey, blockTitle }: {
  value: any; onChange: (json: any) => void; editorKey: string; blockTitle: string;
}) {
  const [open, setOpen] = useState(!!value);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const first = value?.content?.[0];
  const media = first?.type === "audio" || first?.type === "video" ? first : null;

  async function upload(file: File) {
    setUploading(true); setUploadError("");
    try {
      const data = new FormData(); data.append("file", file);
      const res = await api.post("/media", data, { headers: { "Content-Type": "multipart/form-data" } });
      const { id, mime_type } = res.data;
      onChange({ type: "doc", content: [{ type: mime_type.startsWith("video/") ? "video" : "audio", attrs: { media_file_id: id, mime_type, text: blockTitle || "" } }] });
      setOpen(true);
    } catch { setUploadError("Upload failed — try a smaller audio or video file."); }
    finally { setUploading(false); }
  }

  const input = <input ref={fileRef} type="file" accept="audio/*,video/*" className="hidden"
    onChange={async (e) => { const f = e.target.files?.[0]; if (f) await upload(f); e.target.value = ""; }} />;

  if (!open && !value) return (
    <div className="flex items-center gap-4 text-xs">
      <button type="button" onClick={() => setOpen(true)} className="text-gray-500 hover:text-amber-700">＋ Shared reading text</button>
      <button type="button" onClick={() => fileRef.current?.click()} className="text-gray-500 hover:text-amber-700" disabled={uploading}>
        {uploading ? "Uploading…" : "＋ Shared audio or video"}
      </button>
      <span className="text-gray-400">shown above every question in this section</span>
      {input}
    </div>
  );

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-gray-600">Shown above every question in this section</span>
        <button type="button" onClick={() => { onChange(null); setOpen(false); }} className="text-gray-400 hover:text-red-600">Remove</button>
      </div>
      {media ? (
        <div className="flex items-center gap-2 bg-white rounded border border-gray-200 px-3 py-2 text-sm">
          <span>{media.type === "audio" ? "🔊" : "▶"}</span>
          <span className="flex-1 text-gray-700">{media.type === "audio" ? "Audio" : "Video"} <span className="text-xs text-gray-400">{media.attrs?.mime_type}</span></span>
          <button type="button" onClick={() => fileRef.current?.click()} className="text-xs text-amber-700 hover:underline" disabled={uploading}>{uploading ? "Uploading…" : "Replace"}</button>
        </div>
      ) : (
        <RichTextEditor key={`ctx-${editorKey}`} value={value} onChange={onChange} placeholder="A passage, instructions or picture the questions below refer to…" />
      )}
      {input}
      {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
    </div>
  );
}

// ── Question editor ───────────────────────────────────────────────────────────

function QuestionEditor({ form, setForm, saving, error, onCancel, onSave, editorKey }: {
  form: QForm; setForm: (f: QForm) => void; saving: boolean; error: string;
  onCancel: () => void; onSave: (addAnother: boolean) => void; editorKey: number;
}) {
  const set = <K extends keyof QForm>(k: K, v: QForm[K]) => setForm({ ...form, [k]: v });
  const isChoice = CHOICE_TYPES.includes(form.type);
  const isMedia = ["audio_prompt", "video_prompt"].includes(form.type);
  const info = typeInfo(form.type);
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);
  const focusOption = useRef<number | null>(null);

  useEffect(() => {
    if (focusOption.current !== null) { optionRefs.current[focusOption.current]?.focus(); focusOption.current = null; }
  });

  function changeType(type: string) {
    let options = form.options;
    let correct = form.correct;
    if (CHOICE_TYPES.includes(type)) {
      if (!CHOICE_TYPES.includes(form.type)) { options = emptyForm(0).options; correct = []; }
      else if (type === "multiple_choice") correct = correct.slice(0, 1);
    } else if (type !== form.type) correct = [];
    setForm({ ...form, type, options, correct });
  }

  function toggleCorrect(id: string) {
    if (form.type === "multiple_select") set("correct", form.correct.includes(id) ? form.correct.filter((x) => x !== id) : [...form.correct, id]);
    else set("correct", [id]);
  }

  function addOption(after?: number) {
    const opt = { id: nextOptionId(form.options), text: "" };
    const options = [...form.options];
    const at = after === undefined ? options.length : after + 1;
    options.splice(at, 0, opt);
    focusOption.current = at;
    set("options", options);
  }

  async function uploadMedia(file: File) {
    const data = new FormData(); data.append("file", file);
    const res = await api.post("/media", data, { headers: { "Content-Type": "multipart/form-data" } });
    setForm({ ...form, media_file_id: res.data.id, media_mime_type: res.data.mime_type });
  }

  const pickable = QUESTION_TYPES.filter((t) => t.pickable || t.value === form.type);

  return (
    <div
      className="rounded-xl border-2 border-amber-300 bg-white p-4 space-y-4 shadow-sm"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(false); }
        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
      }}
    >
      <div className="flex flex-wrap gap-1.5">
        {pickable.map((t) => (
          <button key={t.value} type="button" onClick={() => changeType(t.value)} title={t.hint}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${form.type === t.value ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"}`}>
            <span className="mr-1 opacity-70">{t.icon}</span>{t.label}
          </button>
        ))}
      </div>

      {form.type !== "divider" ? (
        <div>
          <RichTextEditor key={editorKey} value={form.prompt_json} onChange={(json) => set("prompt_json", json)}
            placeholder={form.type === "passage" ? "The text students read…" : "Type the question…"} />
        </div>
      ) : (
        <p className="text-sm text-gray-500">A section break shows a line between questions. Use sections (below) for titled groups.</p>
      )}

      {isMedia && (
        <div className="text-sm">
          <p className="label">{form.type === "audio_prompt" ? "Audio file" : "Video file"}</p>
          {form.media_file_id && <p className="text-xs text-green-700 mb-1">✓ Attached ({form.media_mime_type})</p>}
          <input type="file" accept={form.type === "audio_prompt" ? "audio/*" : "video/*"} className="text-sm"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { await uploadMedia(f); } catch { /* shown below */ } } }} />
        </div>
      )}

      {isChoice && (
        <div>
          <p className="text-xs text-gray-500 mb-2">
            {form.type === "multiple_select" ? "Tick every right answer." : "Click the circle next to the right answer."}
            <span className="text-gray-400"> Press Enter in an answer to add another.</span>
          </p>
          <div className="space-y-1.5">
            {form.options.map((opt, i) => {
              const ok = form.correct.includes(opt.id);
              return (
                <div key={opt.id} className={`flex items-center gap-2 rounded-lg border px-2 py-1 transition ${ok ? "border-green-400 bg-green-50" : "border-gray-200"}`}>
                  <button type="button" onClick={() => toggleCorrect(opt.id)}
                    title={ok ? "Right answer" : "Mark as right answer"}
                    aria-label={`Mark answer ${String.fromCharCode(65 + i)} as correct`}
                    className={`w-6 h-6 shrink-0 flex items-center justify-center border-2 transition ${form.type === "multiple_select" ? "rounded-md" : "rounded-full"} ${ok ? "border-green-500 bg-green-500 text-white" : "border-gray-300 text-transparent hover:border-green-400 hover:text-green-300"}`}>
                    ✓
                  </button>
                  <span className="w-5 text-xs font-bold text-gray-400 text-center">{String.fromCharCode(65 + i)}</span>
                  <input
                    ref={(el) => { optionRefs.current[i] = el; }}
                    value={opt.text}
                    onChange={(e) => { const o = [...form.options]; o[i] = { ...o[i], text: e.target.value }; set("options", o); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addOption(i); }
                      if (e.key === "Backspace" && !opt.text && form.options.length > 2) {
                        e.preventDefault();
                        focusOption.current = Math.max(0, i - 1);
                        setForm({ ...form, options: form.options.filter((_, j) => j !== i), correct: form.correct.filter((c) => c !== opt.id) });
                      }
                    }}
                    placeholder={`Answer ${String.fromCharCode(65 + i)}`}
                    className="flex-1 bg-transparent text-sm py-1 focus:outline-none"
                  />
                  {form.options.length > 2 && (
                    <button type="button" onClick={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i), correct: form.correct.filter((c) => c !== opt.id) })}
                      className="text-gray-300 hover:text-red-500 px-1" aria-label="Remove answer">✕</button>
                  )}
                </div>
              );
            })}
          </div>
          {form.options.length < 26 && <button type="button" onClick={() => addOption()} className="mt-2 text-xs font-semibold text-amber-700 hover:underline">＋ Add answer</button>}
        </div>
      )}

      {form.type === "true_false" && (
        <div>
          <p className="text-xs text-gray-500 mb-2">Which is right?</p>
          <div className="grid grid-cols-2 gap-2 max-w-sm">
            {["true", "false"].map((v) => (
              <button key={v} type="button" onClick={() => set("correct", [v])}
                className={`py-2.5 rounded-lg border-2 text-sm font-semibold transition ${form.correct[0] === v ? "border-green-500 bg-green-50 text-green-800" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}>
                {form.correct[0] === v && "✓ "}{v === "true" ? "True" : "False"}
              </button>
            ))}
          </div>
        </div>
      )}

      {form.type === "short_text" && (
        <div>
          <label className="label">Accepted answer</label>
          <input value={form.correct[0] ?? ""} onChange={(e) => set("correct", e.target.value ? [e.target.value] : [])}
            className="input w-full max-w-sm" placeholder="e.g. Paris" />
          <p className="text-xs text-gray-400 mt-1">Matched ignoring capitals. Leave empty to grade each answer yourself.</p>
        </div>
      )}
      {form.type === "long_text" && (
        <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">Students write freely. You&apos;ll grade their answers on the Results page.</p>
      )}

      {info.answerable && (
        <div className="flex items-end gap-4 flex-wrap">
          <div>
            <label className="label">Points</label>
            <div className="flex items-center">
              <button type="button" onClick={() => set("points", Math.max(1, form.points - 1))} className="w-8 h-9 border border-gray-300 rounded-l-lg text-gray-500 hover:bg-gray-50">−</button>
              <input type="number" min={1} value={form.points} onChange={(e) => set("points", Math.max(1, parseInt(e.target.value) || 1))}
                className="w-12 h-9 border-y border-gray-300 text-center text-sm focus:outline-none" />
              <button type="button" onClick={() => set("points", form.points + 1)} className="w-8 h-9 border border-gray-300 rounded-r-lg text-gray-500 hover:bg-gray-50">+</button>
            </div>
          </div>
          <div className="flex-1 min-w-[12rem]">
            <label className="label">Tags <span className="font-normal text-gray-400">optional</span></label>
            <input value={form.tags} onChange={(e) => set("tags", e.target.value)} className="input w-full" placeholder="grammar, chapter 3" />
          </div>
        </div>
      )}

      {info.answerable && (form.showExplanation ? (
        <div>
          <label className="label">Explanation <span className="font-normal text-gray-400">shown after answering, when feedback is on</span></label>
          <RichTextEditor key={editorKey + 1000} value={form.explanation_json} onChange={(json) => set("explanation_json", json)} placeholder="Why this is the right answer…" />
        </div>
      ) : (
        <button type="button" onClick={() => set("showExplanation", true)} className="text-xs text-gray-500 hover:text-amber-700">＋ Add an explanation</button>
      ))}

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      <div className="flex items-center justify-between pt-1 border-t border-gray-100">
        <span className="text-xs text-gray-400 pt-3">Ctrl+Enter to save · Esc to cancel</span>
        <div className="flex items-center gap-2 pt-3">
          <button type="button" onClick={onCancel} className="btn-ghost px-2">Cancel</button>
          {!form.editingId && <button type="button" onClick={() => onSave(true)} disabled={saving} className="btn-outline">Save &amp; add another</button>}
          <button type="button" onClick={() => onSave(false)} disabled={saving} className="btn-primary">{saving ? "Saving…" : "Save question"}</button>
        </div>
      </div>
    </div>
  );
}

function validate(form: QForm): string {
  const prompt = tiptapToText(form.prompt_json).trim();
  const hasImage = JSON.stringify(form.prompt_json ?? {}).includes('"image"');
  if (form.type !== "divider" && !prompt && !hasImage && !["audio_prompt", "video_prompt"].includes(form.type))
    return form.type === "passage" ? "Write the passage first." : "Write the question first.";
  if (CHOICE_TYPES.includes(form.type)) {
    const filled = form.options.filter((o) => o.text.trim());
    if (filled.length < 2) return "Give at least two answers to choose from.";
    const right = form.correct.filter((id) => filled.some((o) => o.id === id));
    if (!right.length) return form.type === "multiple_select" ? "Tick at least one right answer." : "Mark the right answer — click its circle.";
  }
  if (form.type === "true_false" && !form.correct.length) return "Choose whether the answer is True or False.";
  return "";
}

// ── Main component ────────────────────────────────────────────────────────────

export default function TestForm({ testId }: { testId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [id, setId] = useState<string | undefined>(testId);
  const [loaded, setLoaded] = useState(!testId);
  const [loadError, setLoadError] = useState("");
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [blocks, setBlocks] = useState<Block[]>([emptyBlock()]);
  const [meta, setMeta] = useState<{ published_at: string | null; link_token: string | null }>({ published_at: null, link_token: null });
  const [tab, setTabState] = useState<Tab>("questions");
  const [gradeFirst, setGradeFirst] = useState(false);
  const [toGrade, setToGrade] = useState(0);
  const [liveSeconds, setLiveSeconds] = useState(20);
  const [liveBusy, setLiveBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const [preview, setPreview] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [qForm, setQForm] = useState<QForm | null>(null);
  const [qSaving, setQSaving] = useState(false);
  const [qError, setQError] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  // Latest state for the save routine (it runs from timers and key handlers)
  const latest = useRef({ settings, blocks, id });
  latest.current = { settings, blocks, id };
  const [changeTick, setChangeTick] = useState(0);
  const saving = useRef<Promise<boolean> | null>(null);
  const again = useRef(false);

  const touch = useCallback(() => setChangeTick((t) => t + 1), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // ── Tabs ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    let t = q.get("tab") as string | null;
    if (t === "assign") t = "share"; // links from before the rename
    if (t && TABS.some((x) => x.key === t) && testId) setTabState(t as Tab);
    setGradeFirst(q.get("grade") === "1");
  }, [testId]);

  function setTab(t: Tab) {
    setTabState(t);
    const base = window.location.pathname;
    window.history.replaceState(null, "", `${base}?tab=${t}`);
    window.scrollTo({ top: 0 });
  }

  // Activity (handed in, to grade, live games) for Overview and the Results badge
  useEffect(() => {
    if (!id) return;
    api.get("/tests")
      .then((r) => {
        const row = r.data.find((o: any) => o.id === id);
        if (row) { setActivity(row); setToGrade(row.awaiting_review_count ?? 0); }
      })
      .catch(() => {});
  }, [id, tab]);

  // ── Load ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!testId) { setTimeout(() => titleRef.current?.focus(), 50); return; }
    api.get(`/tests/${testId}`).then((r) => {
      const t = r.data;
      setSettings({
        title: t.title, description: t.description ?? "", mode: t.mode, access: t.access,
        time_limit_minutes: t.time_limit_minutes ?? "", allow_multiple_attempts: t.allow_multiple_attempts,
        max_attempts: t.max_attempts ?? "", randomize_questions: t.randomize_questions,
        randomize_options: t.randomize_options, show_score: t.show_score,
        show_correct_answers: t.show_correct_answers, passing_score_pct: t.passing_score_pct ?? "",
        multiple_select_scoring: t.multiple_select_scoring, draw_count: t.draw_count ?? "",
        available_from: t.available_from ? t.available_from.slice(0, 16) : "",
        available_until: t.available_until ? t.available_until.slice(0, 16) : "",
        practice_enabled: t.practice_enabled ?? false,
      });
      setMeta({ published_at: t.published_at, link_token: t.link_token });
      setBlocks(t.blocks.length
        ? t.blocks.map((b: any) => ({
            key: newKey(), title: b.title ?? "", context_json: b.context_json ?? null,
            questions: b.questions.filter((bq: any) => bq.question).map((bq: any) => ({ question_id: bq.question_id, data: bq.question })),
          }))
        : [emptyBlock()]);
      const hasQuestions = t.blocks.some((b: any) => b.questions.length);
      if (!new URLSearchParams(window.location.search).get("tab")) setTabState(hasQuestions ? "overview" : "questions");
      setLoaded(true);
    }).catch((e) => setLoadError(e?.response?.status === 404 ? "This test doesn't exist any more — it may have been deleted." : "Could not load the test. Check your connection and reload."));
  }, [testId]);

  // ── Save ─────────────────────────────────────────────────────────────────

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (saving.current) { again.current = true; return saving.current; }
    const { settings: s, blocks: bl, id: currentId } = latest.current;
    if (!s.title.trim()) { setSaveState("needs-title"); return false; }
    const run = (async () => {
      setSaveState("saving");
      const num = (v: string | number) => (v === "" || v === null ? null : parseInt(String(v), 10));
      const draw = num(s.draw_count);
      const payload = {
        ...s, title: s.title.trim(),
        time_limit_minutes: num(s.time_limit_minutes),
        max_attempts: s.allow_multiple_attempts ? num(s.max_attempts) : null,
        passing_score_pct: num(s.passing_score_pct),
        draw_count: draw,
        randomize_questions: draw ? false : s.randomize_questions,
        available_from: s.available_from || null,
        available_until: s.available_until || null,
        blocks: bl.map((b, i) => ({
          title: b.title || null, context_json: b.context_json || null, order: i,
          questions: b.questions.map((q, j) => ({ question_id: q.question_id, order: j })),
        })),
      };
      try {
        if (currentId) {
          const r = await api.put(`/tests/${currentId}`, payload);
          setMeta({ published_at: r.data.published_at, link_token: r.data.link_token });
        } else {
          const r = await api.post("/tests", payload);
          latest.current.id = r.data.id;
          setId(r.data.id);
          // Stay on this screen; just give it its real address.
          window.history.replaceState(null, "", `/tests/${r.data.id}`);
        }
        setSaveState("saved"); setSaveError("");
        return true;
      } catch (e: any) {
        const d = e?.response?.data?.detail;
        setSaveError(typeof d === "string" ? d : "Check your connection.");
        setSaveState("error");
        return false;
      }
    })();
    saving.current = run;
    const ok = await run;
    saving.current = null;
    if (again.current) { again.current = false; return saveNow(); }
    return ok;
  }, []);

  // Autosave shortly after each change
  useEffect(() => {
    if (!changeTick) return;
    if (!latest.current.settings.title.trim()) { setSaveState("needs-title"); return; }
    setSaveState("dirty");
    const t = setTimeout(() => { saveNow(); }, 800);
    return () => clearTimeout(t);
  }, [changeTick, saveNow]);

  const pending = saveState === "dirty" || saveState === "saving" || saveState === "error";

  // Warn when closing the tab with a save pending
  useEffect(() => {
    if (!pending) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [pending]);

  // In-app links (sidebar, ← Tests): finish saving first
  useEffect(() => {
    if (!pending) return;
    async function onClick(e: MouseEvent) {
      const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey) return;
      const href = a.getAttribute("href") ?? "";
      if (!href.startsWith("/")) return;
      e.preventDefault(); e.stopPropagation();
      const ok = await saveNow();
      if (ok || window.confirm("Your latest changes could not be saved. Leave anyway and lose them?")) router.push(href);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pending, saveNow, router]);

  // Ctrl+S save · N new question · ? shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveNow().then((ok) => ok && toast("Saved"));
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || qForm || preview) return;
      if (e.key === "n" || e.key === "N") { e.preventDefault(); setTab("questions"); openNew(blocks.length - 1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // re-bound each render: reads current qForm/blocks

  function setField<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((s) => ({ ...s, [key]: value }));
    touch();
  }

  function updateBlocks(fn: (prev: Block[]) => Block[]) {
    setBlocks(fn);
    touch();
  }

  // ── Questions ────────────────────────────────────────────────────────────

  function scrollToForm() {
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  }

  function openNew(blockIdx: number, type = "multiple_choice") {
    setQError(""); setEditorKey((k) => k + 1);
    setQForm(emptyForm(blockIdx, type));
    scrollToForm();
  }

  function openEdit(blockIdx: number, q: QuestionData) {
    setQError(""); setEditorKey((k) => k + 1);
    setQForm(questionToForm(blockIdx, q));
    scrollToForm();
  }

  async function saveQuestion(addAnother: boolean) {
    if (!qForm) return;
    const problem = validate(qForm);
    if (problem) { setQError(problem); return; }
    setQSaving(true); setQError("");
    const f = qForm;
    const payload: any = {
      type: f.type, prompt_json: f.prompt_json, points: f.points,
      tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
      explanation_json: f.explanation_json || undefined,
    };
    if (CHOICE_TYPES.includes(f.type)) {
      const opts = f.options.filter((o) => o.text.trim());
      payload.options = opts;
      const right = f.correct.filter((c) => opts.some((o) => o.id === c));
      payload.correct_answer = f.type === "multiple_select" ? right : right[0] ?? null;
    } else if (f.type === "true_false") {
      payload.options = [{ id: "true", text: "True" }, { id: "false", text: "False" }];
      payload.correct_answer = f.correct[0] ?? null;
    } else if (f.type === "short_text") {
      const text = (f.correct[0] ?? "").trim();
      payload.correct_answer = text ? { text } : null;
    } else if (["audio_prompt", "video_prompt"].includes(f.type) && f.media_file_id) {
      payload.media_ref = { media_file_id: f.media_file_id, mime_type: f.media_mime_type };
    }
    try {
      if (f.editingId) {
        const res = await api.put(`/questions/${f.editingId}`, payload);
        updateBlocks((prev) => prev.map((b, i) => i !== f.blockIdx ? b : {
          ...b, questions: b.questions.map((q) => q.question_id === f.editingId ? { ...q, data: res.data } : q),
        }));
      } else {
        const res = await api.post("/questions", payload);
        updateBlocks((prev) => prev.map((b, i) => i !== f.blockIdx ? b : {
          ...b, questions: [...b.questions, { question_id: res.data.id, data: res.data }],
        }));
      }
      if (addAnother) { setEditorKey((k) => k + 1); setQForm({ ...emptyForm(f.blockIdx, f.type), points: f.points }); scrollToForm(); }
      else setQForm(null);
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setQError(typeof d === "string" ? d : "Could not save the question. Check your connection and try again.");
    } finally { setQSaving(false); }
  }

  function removeQuestion(blockIdx: number, qId: string) {
    const block = blocks[blockIdx];
    const at = block.questions.findIndex((q) => q.question_id === qId);
    const removed = block.questions[at];
    if (qForm?.editingId === qId) setQForm(null);
    updateBlocks((prev) => prev.map((b, i) => i !== blockIdx ? b : { ...b, questions: b.questions.filter((q) => q.question_id !== qId) }));
    toast("Question removed", "success", {
      action: {
        label: "Undo",
        run: () => updateBlocks((prev) => prev.map((b) => b.key !== block.key ? b : {
          ...b, questions: [...b.questions.slice(0, at), removed, ...b.questions.slice(at)],
        })),
      },
    });
  }

  async function duplicateQuestion(blockIdx: number, q: QuestionData) {
    try {
      const payload: any = { type: q.type, prompt_json: q.prompt_json, points: q.points, tags: q.tags, explanation_json: q.explanation_json || undefined };
      if (Array.isArray(q.options_json)) { payload.options = q.options_json.map((o: any) => ({ id: String(o.id), text: optionText(o) })); payload.correct_answer = q.correct_answer ?? null; }
      if (q.type === "short_text") payload.correct_answer = q.correct_answer?.text ? { text: q.correct_answer.text } : null;
      if (["audio_prompt", "video_prompt"].includes(q.type) && !Array.isArray(q.options_json)) payload.media_ref = q.options_json;
      const res = await api.post("/questions", payload);
      updateBlocks((prev) => prev.map((b, i) => {
        if (i !== blockIdx) return b;
        const at = b.questions.findIndex((x) => x.question_id === q.id) + 1;
        const qs = [...b.questions]; qs.splice(at, 0, { question_id: res.data.id, data: res.data });
        return { ...b, questions: qs };
      }));
      toast("Question duplicated");
    } catch { toast("Could not duplicate the question", "error"); }
  }

  function removeBlock(i: number) {
    const removed = blocks[i];
    if (qForm?.blockIdx === i) setQForm(null);
    updateBlocks((prev) => prev.filter((_, j) => j !== i));
    toast(`Section removed${removed.questions.length ? ` with ${plural(removed.questions.length, "question")}` : ""}`, "success", {
      action: { label: "Undo", run: () => updateBlocks((prev) => [...prev.slice(0, i), removed, ...prev.slice(i)]) },
    });
  }

  function onBlockDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setQForm(null);
    updateBlocks((prev) => {
      const from = prev.findIndex((b) => b.key === active.id);
      const to = prev.findIndex((b) => b.key === over.id);
      return from < 0 || to < 0 ? prev : arrayMove(prev, from, to);
    });
  }

  function onQuestionDragEnd(blockIdx: number, e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    updateBlocks((prev) => prev.map((b, i) => {
      if (i !== blockIdx) return b;
      const from = b.questions.findIndex((q) => q.question_id === active.id);
      const to = b.questions.findIndex((q) => q.question_id === over.id);
      return from < 0 || to < 0 ? b : { ...b, questions: arrayMove(b.questions, from, to) };
    }));
  }

  async function importQuestions(file: File) {
    setImporting(true);
    try {
      let json;
      try { json = JSON.parse(await file.text()); } catch { throw new Error(`${file.name} isn't a valid JSON file.`); }
      const res = await api.post("/questions/bulk-import", json);
      const created: QuestionData[] = await Promise.all(res.data.question_ids.map((qid: string) => api.get(`/questions/${qid}`).then((r) => r.data)));
      const target = blocks.length - 1;
      updateBlocks((prev) => prev.map((b, i) => i !== target ? b : {
        ...b, questions: [...b.questions, ...created.filter((q) => !b.questions.some((x) => x.question_id === q.id)).map((q) => ({ question_id: q.id, data: q }))],
      }));
      toast(`Added ${plural(res.data.created, "question")}`);
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      toast(typeof d === "string" ? d : e?.message ?? "Import failed", "error");
    } finally { setImporting(false); }
  }

  // ── Publish / preview ────────────────────────────────────────────────────

  async function publish() {
    setPublishing(true);
    try {
      if (!(await saveNow())) return;
      const r = await api.post(`/tests/${latest.current.id}/publish`);
      setMeta({ published_at: r.data.published_at, link_token: r.data.link_token });
      toast("Open — students can take it now");
    } catch (e: any) { toast(e?.response?.data?.detail ?? "Could not open the test", "error"); }
    finally { setPublishing(false); }
  }

  async function closeToStudents() {
    setClosing(true);
    try {
      const r = await api.post(`/tests/${latest.current.id}/unpublish`);
      setMeta({ published_at: r.data.published_at, link_token: r.data.link_token });
      toast("Closed — new students can't start it", "success", { action: { label: "Undo", run: () => publish() } });
    } catch (e: any) { toast(e?.response?.data?.detail ?? "Could not close the test", "error"); }
    finally { setClosing(false); }
  }

  async function startLive() {
    setLiveBusy(true);
    // Open the tab now (in the click) so the popup blocker allows it, then point it at the game.
    const win = window.open("about:blank", "_blank");
    try {
      if (!(await saveNow())) { win?.close(); return; }
      const r = await api.post("/live/games", { test_id: latest.current.id, time_limit_seconds: liveSeconds });
      const url = `/live/${r.data.game_id}/host`;
      if (win) win.location.href = url; else window.location.href = url;
    } catch (e: any) {
      win?.close();
      toast(e?.response?.data?.detail ?? "Could not start the live game", "error");
    } finally { setLiveBusy(false); }
  }

  async function duplicateTest() {
    if (!(await saveNow())) return;
    try {
      const r = await api.post(`/tests/${latest.current.id}/clone`);
      toast(`Made a copy of “${settings.title}”`, "success", { action: { label: "Open it", run: () => router.push(`/tests/${r.data.id}`) } });
    } catch (e: any) { toast(e?.response?.data?.detail ?? "Could not duplicate", "error"); }
  }

  async function downloadTest(what: "backup" | "app") {
    if (!(await saveNow())) return;
    try {
      const res = await api.get(`/tests/${latest.current.id}/export`, { responseType: "blob" });
      const isZip = res.headers["content-type"]?.includes("zip");
      download(res.data, `quizbuilder_${slug(settings.title)}.${isZip ? "zip" : "json"}`);
      toast(what === "app" ? "Downloaded — send it to students to open in the app" : "Backup downloaded");
    } catch { toast("Download failed", "error"); }
  }

  async function deleteTest() {
    const testIdNow = latest.current.id;
    if (!testIdNow) return;
    try {
      await api.delete(`/tests/${testIdNow}`);
      toast(`Deleted “${settings.title}”`, "success", {
        action: { label: "Undo", run: async () => {
          try { await api.post(`/tests/${testIdNow}/restore`); router.push(`/tests/${testIdNow}`); }
          catch { toast("Could not restore the test", "error"); }
        } },
      });
      router.push("/tests");
    } catch (e: any) { toast(e?.response?.data?.detail ?? "Could not delete", "error"); }
  }

  async function openPreview() {
    if (await saveNow()) setPreview(true);
  }

  // ── Render ───────────────────────────────────────────────────────────────

  if (loadError) return (
    <div className="card max-w-lg text-center py-10">
      <p className="text-gray-700 font-medium mb-4">{loadError}</p>
      <Link href="/tests" className="btn-primary">Back to tests</Link>
    </div>
  );
  if (!loaded) return (
    <div className="max-w-3xl space-y-3 animate-pulse">
      <div className="h-10 bg-gray-200 rounded-lg w-1/2" />
      <div className="h-24 bg-white rounded-xl border border-gray-200" />
      <div className="h-24 bg-white rounded-xl border border-gray-200" />
    </div>
  );

  const total = blocks.reduce((n, b) => n + b.questions.length, 0);
  const answerable = blocks.reduce((n, b) => n + b.questions.filter((q) => typeInfo(q.data.type).answerable).length, 0);
  const totalPoints = blocks.reduce((n, b) => n + b.questions.reduce((m, q) => m + (typeInfo(q.data.type).answerable ? q.data.points : 0), 0), 0);
  const playable = blocks.reduce((n, b) => n + b.questions.filter((q) => ["multiple_choice", "true_false"].includes(q.data.type)).length, 0);
  const simple = blocks.length === 1 && !blocks[0].title && !blocks[0].context_json;
  const published = !!meta.published_at;
  const drawCount = settings.draw_count === "" ? 0 : Number(settings.draw_count);
  let number = 0;

  const statusText = {
    idle: published ? "" : "",
    dirty: "Unsaved changes",
    saving: "Saving…",
    saved: "✓ All changes saved",
    error: `Couldn't save — ${saveError}`,
    "needs-title": "Give the test a title to save it",
  }[saveState];

  return (
    <div className="pb-24">
      {/* Top bar */}
      <div className="sticky top-0 z-30 -mx-10 -mt-8 px-10 pt-5 pb-0 bg-gray-50/85 backdrop-blur-xl border-b border-gray-200/80 mb-7">
       <div className="max-w-4xl">
        <div className="flex items-center gap-3">
          <Link href="/tests" className="inline-flex items-center gap-0.5 text-sm text-gray-500 hover:text-gray-900 shrink-0 rounded-lg px-2 py-1 -ml-2 hover:bg-white transition"><Icon name="back" className="w-4 h-4" />Tests</Link>
          <input
            ref={titleRef}
            value={settings.title}
            onChange={(e) => setField("title", e.target.value)}
            placeholder="Untitled test"
            aria-label="Test title"
            className="flex-1 min-w-0 bg-transparent font-display text-2xl font-bold tracking-tight text-gray-900 placeholder:text-gray-300 focus:outline-none focus:bg-white rounded-lg px-2 py-1 -mx-2 border border-transparent focus:border-gray-200"
          />
          <span className={`text-xs shrink-0 ${saveState === "error" ? "text-red-600" : saveState === "needs-title" || saveState === "dirty" ? "text-amber-700" : "text-gray-400"}`}>
            {statusText}
            {saveState === "error" && <button onClick={() => saveNow()} className="ml-1.5 underline font-semibold">Retry</button>}
          </span>
          <button onClick={openPreview} disabled={!total} className="btn-outline shrink-0" title="See it as a student"><Icon name="eye" className="w-4 h-4" />Preview</button>
          {id && (
            <Menu button={() => <DotsButton />}>
              <MenuItem onClick={duplicateTest} label="Duplicate" />
              <MenuItem onClick={() => downloadTest("backup")} label="Download a backup" hint=".json / .zip" />
              <div className="border-t border-gray-100 my-1" />
              <MenuItem onClick={deleteTest} label="Delete" danger />
            </Menu>
          )}
        </div>
        <div className="flex gap-1 mt-3 overflow-x-auto">
          {TABS.map((t) => {
            const disabled = !id && t.key !== "questions";
            const badge =
              t.key === "questions" ? <span className="text-gray-400 font-normal">{total}</span>
              : t.key === "share" && published ? <span className="w-1.5 h-1.5 rounded-full bg-green-500" title="Open to students" />
              : t.key === "results" && toGrade > 0 ? <span className="text-[10px] font-bold text-white px-1.5 leading-4 rounded-full shadow-glow" style={{ backgroundImage: "var(--honey)" }}>{toGrade}</span>
              : t.key === "practice" && settings.practice_enabled ? <span className="w-1.5 h-1.5 rounded-full bg-teal-500" title="On the practice app" />
              : null;
            return (
              <button key={t.key} onClick={() => setTab(t.key)} disabled={disabled}
                title={disabled ? "Give the test a title first" : t.hint}
                className={`relative flex items-center gap-1.5 px-3 pt-2 pb-3 text-sm font-medium whitespace-nowrap transition disabled:opacity-40 ${tab === t.key ? "text-gray-900" : "text-gray-500 hover:text-gray-900"}`}>
                <Icon name={t.icon} className={`w-4 h-4 ${tab === t.key ? "text-amber-600" : "text-gray-400"}`} />{t.label}{badge}
                {tab === t.key && <span className="absolute left-2 right-2 -bottom-px h-[3px] rounded-t-full" style={{ backgroundImage: "var(--honey)" }} />}
              </button>
            );
          })}
        </div>
       </div>
      </div>
      <div className="max-w-4xl">

      {/* Questions tab */}
      {tab === "questions" && (
        <div className="space-y-4">
          {total > 0 && (
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>
                {plural(answerable, "question")} · {plural(totalPoints, "point")}
                {drawCount > 0 && <span className="text-amber-700"> · each student gets {plural(drawCount, "random section")}</span>}
              </span>
              <span className="flex items-center gap-3">
                <button onClick={() => importRef.current?.click()} disabled={importing} className="hover:text-amber-700">{importing ? "Importing…" : "↑ Import questions (.json)"}</button>
              </span>
            </div>
          )}
          <input ref={importRef} type="file" accept=".json,application/json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importQuestions(f); e.target.value = ""; }} />

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onBlockDragEnd}>
            <SortableContext items={blocks.map((b) => b.key)} strategy={verticalListSortingStrategy}>
              <div className="space-y-4">
                {blocks.map((block, bi) => (
                  <SortableItem key={block.key} id={block.key}>
                    {(handle) => (
                      <div className={simple ? "space-y-2" : "card space-y-3 border-l-4"} style={simple ? undefined : { borderLeftColor: BLOCK_COLORS[bi % BLOCK_COLORS.length] }}>
                        {!simple && (
                          <>
                            <div className="flex items-center gap-2">
                              <button {...handle} className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 text-lg leading-none px-0.5 select-none" title="Drag to move this section" aria-label="Move section">⠿</button>
                              <input
                                value={block.title}
                                onChange={(e) => updateBlocks((prev) => prev.map((b, i) => i === bi ? { ...b, title: e.target.value } : b))}
                                placeholder={`Section ${bi + 1} — title (optional)`}
                                className="flex-1 bg-transparent font-semibold text-gray-800 placeholder:text-gray-400 placeholder:font-normal focus:outline-none focus:bg-gray-50 rounded px-2 py-1"
                              />
                              <span className="text-xs text-gray-400 shrink-0">{plural(block.questions.length, "question")}</span>
                              {blocks.length > 1 && (
                                <button onClick={() => removeBlock(bi)} className="text-xs text-gray-400 hover:text-red-600 shrink-0 px-1" title="Remove section">Remove</button>
                              )}
                            </div>
                            <SharedContextEditor
                              value={block.context_json}
                              onChange={(json) => updateBlocks((prev) => prev.map((b, i) => i === bi ? { ...b, context_json: json } : b))}
                              editorKey={block.key}
                              blockTitle={block.title}
                            />
                          </>
                        )}

                        {block.questions.length > 0 && (
                          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => onQuestionDragEnd(bi, e)}>
                            <SortableContext items={block.questions.map((q) => q.question_id)} strategy={verticalListSortingStrategy}>
                              <div className="space-y-1.5">
                                {block.questions.map((bq) => {
                                  const info = typeInfo(bq.data.type);
                                  if (info.answerable) number++;
                                  const n = number;
                                  if (qForm?.editingId === bq.question_id) return (
                                    <div key={bq.question_id} ref={formRef}>
                                      <QuestionEditor form={qForm} setForm={setQForm} saving={qSaving} error={qError}
                                        onCancel={() => setQForm(null)} onSave={saveQuestion} editorKey={editorKey} />
                                    </div>
                                  );
                                  return (
                                    <SortableItem key={bq.question_id} id={bq.question_id}>
                                      {(qHandle) => (
                                        <div className="group flex items-center gap-2 bg-white border border-gray-200 rounded-lg pl-1 pr-2 py-2 hover:border-gray-300 hover:shadow-sm transition">
                                          <button {...qHandle} className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 px-1 select-none" title="Drag to reorder" aria-label="Move question">⠿</button>
                                          <span className="w-6 text-right text-xs font-semibold text-gray-400 shrink-0">{info.answerable ? n : ""}</span>
                                          <button onClick={() => openEdit(bi, bq.data)} className="flex-1 min-w-0 text-left flex items-center gap-3">
                                            <span className="text-sm text-gray-800 truncate">{tiptapToText(bq.data.prompt_json).slice(0, 140) || <em className="text-gray-400">{info.label}</em>}</span>
                                          </button>
                                          <span className="text-[11px] text-gray-400 shrink-0 hidden md:inline">{info.icon} {info.label}</span>
                                          <span className={`text-[11px] shrink-0 w-24 truncate text-right ${answerSummary(bq.data) === "No answer set" ? "text-red-600 font-semibold" : "text-green-700"}`}>{answerSummary(bq.data)}</span>
                                          {info.answerable && <span className="text-[11px] text-gray-400 shrink-0 w-10 text-right">{bq.data.points} pt{bq.data.points !== 1 && "s"}</span>}
                                          <span className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
                                            <button onClick={() => duplicateQuestion(bi, bq.data)} className="text-gray-400 hover:text-gray-700 px-1.5 py-0.5 rounded hover:bg-gray-100 text-sm" title="Duplicate">⧉</button>
                                            <button onClick={() => removeQuestion(bi, bq.question_id)} className="text-gray-400 hover:text-red-600 px-1.5 py-0.5 rounded hover:bg-red-50 text-sm" title="Remove">✕</button>
                                          </span>
                                        </div>
                                      )}
                                    </SortableItem>
                                  );
                                })}
                              </div>
                            </SortableContext>
                          </DndContext>
                        )}

                        {qForm && !qForm.editingId && qForm.blockIdx === bi ? (
                          <div ref={formRef}>
                            <QuestionEditor form={qForm} setForm={setQForm} saving={qSaving} error={qError}
                              onCancel={() => setQForm(null)} onSave={saveQuestion} editorKey={editorKey} />
                          </div>
                        ) : total === 0 && bi === 0 ? (
                          <div className="text-center py-10 border-2 border-dashed border-gray-200 rounded-2xl bg-white">
                            <p className="text-gray-800 font-semibold mb-1">Add your first question</p>
                            <p className="text-sm text-gray-500 mb-4">Pick a kind — you can change it later.</p>
                            <div className="flex flex-wrap justify-center gap-2 px-6">
                              {QUESTION_TYPES.filter((t) => t.pickable).map((t) => (
                                <button key={t.value} onClick={() => openNew(bi, t.value)}
                                  className="px-3 py-2 rounded-lg border border-gray-200 bg-white hover:border-amber-400 hover:bg-amber-50 text-left transition">
                                  <span className="block text-sm font-semibold text-gray-800"><span className="opacity-60 mr-1">{t.icon}</span>{t.label}</span>
                                  <span className="block text-[11px] text-gray-500">{t.hint}</span>
                                </button>
                              ))}
                            </div>
                            <p className="text-xs text-gray-400 mt-4">
                              Have them in a file? <button onClick={() => importRef.current?.click()} className="text-amber-700 hover:underline">Import questions (.json)</button>
                            </p>
                          </div>
                        ) : (
                          <button onClick={() => openNew(bi)} className="w-full text-left text-sm font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 rounded-lg px-3 py-2 border border-dashed border-gray-300 hover:border-amber-400 transition">
                            ＋ Add question{!simple && " to this section"} <span className="text-xs font-normal text-gray-400 ml-1">N</span>
                          </button>
                        )}
                      </div>
                    )}
                  </SortableItem>
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {total > 0 && (
            <div className="flex items-center gap-3 text-xs text-gray-500">
              <button onClick={() => updateBlocks((prev) => [...prev, emptyBlock()])} className="font-semibold text-gray-600 hover:text-amber-700 whitespace-nowrap">＋ Add section</button>
              {simple && <span className="text-gray-400">Sections group questions — for example a reading text with its questions. They also let each student get a random selection.</span>}
            </div>
          )}

          {answerable > 0 && !qForm && id && (
            <div className="mt-8 pt-6 border-t border-gray-200">
              <p className="font-display text-lg font-bold text-gray-900 mb-0.5">Ready? Pick how you&apos;ll use it</p>
              <p className="text-sm text-gray-500 mb-4">You can use it more than one way.</p>
              <div className="grid grid-cols-3 gap-3">
                {TABS.filter((t) => t.pick).map((t, i) => (
                  <button key={t.key} onClick={() => setTab(t.key)} style={{ ["--i" as any]: i }} className="rise card card-hover text-left">
                    <span className={`tile ${t.tile} w-10 h-10`}><Icon name={t.icon} className="w-5 h-5" /></span>
                    <span className="block font-display font-semibold text-gray-900 mt-3">{t.pick}</span>
                    <span className="block text-xs text-gray-500 mt-0.5">{t.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Overview: safe to project — no questions or answers */}
      {tab === "overview" && id && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {[
                { v: answerable, l: answerable === 1 ? "question" : "questions" },
                { v: totalPoints, l: totalPoints === 1 ? "point" : "points" },
                ...(settings.time_limit_minutes !== "" ? [{ v: settings.time_limit_minutes, l: "min" }] : []),
              ].map((x) => (
                <span key={x.l} className="inline-flex items-baseline gap-1 rounded-xl bg-white border border-gray-200/80 shadow-soft px-3 py-1.5">
                  <span className="font-display font-bold text-gray-900 tabular-nums">{x.v}</span>
                  <span className="text-xs text-gray-500">{x.l}</span>
                </span>
              ))}
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 bg-white/70 border border-gray-200/80 rounded-full px-3 py-1">
              <Icon name="lock" className="w-3.5 h-3.5 text-amber-600" />Questions and answers stay hidden here — safe to show on a projector
            </span>
          </div>

          {toGrade > 0 && (
            <button onClick={() => { setGradeFirst(true); setTab("results"); }}
              className="rise group relative w-full overflow-hidden flex items-center gap-4 rounded-2xl px-5 py-4 text-left text-white shadow-lift"
              style={{ backgroundImage: "var(--honey)" }}>
              <span className="absolute inset-0 opacity-40" style={{ backgroundImage: "var(--hex-light)" }} />
              <span className="relative grid place-items-center w-11 h-11 rounded-xl bg-white/20 ring-1 ring-white/30"><Icon name="grade" className="w-5 h-5" /></span>
              <span className="relative flex-1 font-display font-bold text-lg">{plural(toGrade, "answer")} waiting for you to grade</span>
              <span className="relative inline-flex items-center gap-1 rounded-xl bg-white text-amber-800 font-semibold text-sm px-4 py-2 shadow-soft group-hover:gap-2 transition-all">
                Grade now <Icon name="chevron" className="w-4 h-4" />
              </span>
            </button>
          )}

          <div className="grid grid-cols-3 gap-4">
            <UseCard i={0} tile="tile-honey" icon="link" title="Share with students"
              blurb="They take it on their own devices with a code or link, and get a score."
              status={published
                ? <span className="inline-flex items-center gap-1.5 text-green-700 font-medium"><span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full bg-green-500 animate-ping opacity-60" /><span className="relative w-2 h-2 rounded-full bg-green-500" /></span>Open · code <span className="font-mono font-bold tracking-wider">{meta.link_token}</span></span>
                : <span className="text-gray-400">Not open to students</span>}
              extra={activity && activity.submitted_count > 0 && (
                <button onClick={() => setTab("results")} className="text-xs text-gray-600 hover:text-amber-700 text-left">
                  {activity.submitted_count} handed in{activity.avg_score_pct !== null && <> · avg {activity.avg_score_pct}%</>}
                  {activity.in_progress_count > 0 && <span className="text-sky-600"> · {activity.in_progress_count} taking it now</span>} →
                </button>
              )}
              action={<button onClick={() => setTab("share")} className={`${published ? "btn-outline" : "btn-primary"} w-full justify-center !py-2`}>
                {published ? "Show the code" : "Open it to students"}
              </button>} />
            <UseCard i={1} tile="tile-iris" icon="live" title="Live game"
              blurb="Play it in class on the big screen; students answer on their phones."
              status={<span className="text-gray-500">{activity?.live_game_count
                ? <>Played {activity.live_game_count === 1 ? "once" : `${activity.live_game_count} times`}</>
                : playable ? `${plural(playable, "question")} can be played` : "Needs multiple-choice or true/false questions"}</span>}
              action={<button onClick={() => setTab("live")} className="btn-outline w-full justify-center !py-2"><Icon name="play" className="w-3.5 h-3.5 text-violet-600" />Start a live game</button>} />
            <UseCard i={2} tile="tile-lagoon" icon="phone" title="Practice app"
              blurb="Students study it offline on their phones. Nothing is scored."
              status={settings.practice_enabled
                ? <span className="inline-flex items-center gap-1.5 text-teal-700 font-medium"><span className="w-2 h-2 rounded-full bg-teal-500" />On the practice app</span>
                : <span className="text-gray-400">Off</span>}
              action={<button onClick={() => setTab("practice")} className="btn-outline w-full justify-center !py-2">
                {settings.practice_enabled ? "Show the QR code" : "Set it up"}
              </button>} />
          </div>
        </div>
      )}

      {/* Share with students: they take it on their own */}
      {tab === "share" && id && (
        <div className="space-y-4">
          {published && meta.link_token ? (
            <div className="card space-y-4 border-green-200">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 font-semibold text-gray-900">
                  <span className="w-2 h-2 rounded-full bg-green-500" /> Open — students can take it now
                </p>
                <button onClick={closeToStudents} disabled={closing} className="btn-ghost text-sm" title="New students can't start it; anyone already in can still hand it in">
                  {closing ? "Closing…" : "Close it"}
                </button>
              </div>
              <StudentLink title={settings.title} token={meta.link_token} />
            </div>
          ) : (
            <div className="card text-center py-8">
              <p className="text-3xl mb-2">🔗</p>
              <p className="text-lg font-semibold text-gray-900">Share it with your students</p>
              <p className="text-sm text-gray-500 mt-1 mb-5 max-w-md mx-auto">
                They open a link or type a short code, answer at their own pace, and their scores land in Results.
                {meta.link_token && " It was open before — opening it again keeps the same code."}
              </p>
              <button onClick={publish} disabled={!answerable || publishing} className="btn-primary">
                {publishing ? "Opening…" : "Open it to students"}
              </button>
              <p className="text-xs text-gray-400 mt-3">
                {answerable ? "Check the settings below first — you can change them any time." : "Add a question first."}
              </p>
            </div>
          )}

          {settings.access === "code" && (
            <SettingsCard title="Access codes">
              <AccessCodes testId={id} />
            </SettingsCard>
          )}

          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide pt-2">Settings</p>
<SettingsCard title="Who can take it">
            <Choice value={settings.access} onChange={(v) => setField("access", v)} options={[
              { value: "open", label: "Anyone with the link", hint: "Students enter their name or email" },
              { value: "code", label: "With an access code", hint: "You hand out one code per student" },
              { value: "registered", label: "Signed-in users only", hint: "Accounts you create under Users" },
            ]} />
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label">Opens <span className="font-normal text-gray-400">optional</span></label>
                <input type="datetime-local" value={settings.available_from} onChange={(e) => setField("available_from", e.target.value)} className="input w-full" />
              </div>
              <div>
                <label className="label">Closes <span className="font-normal text-gray-400">optional</span></label>
                <input type="datetime-local" value={settings.available_until} onChange={(e) => setField("available_until", e.target.value)} className="input w-full" />
              </div>
            </div>
          </SettingsCard>

<SettingsCard title="Before they start">
            <div>
              <label className="label">Instructions <span className="font-normal text-gray-400">shown on the start page</span></label>
              <textarea value={settings.description} onChange={(e) => setField("description", e.target.value)} rows={3} className="input w-full" placeholder="What the test covers, what to bring, any rules…" />
            </div>
          </SettingsCard>

<SettingsCard title="Time and attempts">
            <div className="flex items-center gap-6 flex-wrap">
              <Toggle checked={settings.time_limit_minutes !== ""} onChange={(v) => setField("time_limit_minutes", v ? 30 : "")} label="Time limit" hint="The test submits itself when time runs out" />
              {settings.time_limit_minutes !== "" && (
                <span className="flex items-center gap-2 text-sm text-gray-600">
                  <input type="number" min={1} value={settings.time_limit_minutes} onChange={(e) => setField("time_limit_minutes", e.target.value)} className="input w-20 text-center" /> minutes
                </span>
              )}
            </div>
            <div className="flex items-center gap-6 flex-wrap">
              <Toggle checked={settings.allow_multiple_attempts} onChange={(v) => setField("allow_multiple_attempts", v)} label="Allow more than one attempt" hint="Students can take it again" />
              {settings.allow_multiple_attempts && (
                <span className="flex items-center gap-2 text-sm text-gray-600">
                  up to <input type="number" min={2} value={settings.max_attempts} placeholder="∞" onChange={(e) => setField("max_attempts", e.target.value)} className="input w-20 text-center" /> attempts
                </span>
              )}
            </div>
          </SettingsCard>

<SettingsCard title="Question order">
            {drawCount === 0 && (
              <Toggle checked={settings.randomize_questions} onChange={(v) => setField("randomize_questions", v)} label="Shuffle the questions" hint="Each student gets them in a different order" />
            )}
            <Toggle checked={settings.randomize_options} onChange={(v) => setField("randomize_options", v)} label="Shuffle the answer choices" hint="A, B, C, D come in a different order for each student" />
            <div>
              <Toggle
                checked={drawCount > 0}
                onChange={(v) => setField("draw_count", v ? Math.max(1, Math.min(blocks.length - 1, 1)) : "")}
                label="Give each student a random selection"
                hint={blocks.length > 1 ? `Pick some of the ${blocks.length} sections at random for every student` : "Split your questions into two or more sections to use this"}
              />
              {drawCount > 0 && (
                <p className="flex items-center gap-2 text-sm text-gray-600 ml-12 mt-1">
                  <input type="number" min={1} max={blocks.length} value={settings.draw_count} onChange={(e) => setField("draw_count", e.target.value)} className="input w-20 text-center" />
                  of {plural(blocks.length, "section")} each
                  {drawCount > blocks.length && <span className="text-red-600 font-medium">— there are only {blocks.length}</span>}
                </p>
              )}
            </div>
          </SettingsCard>

<SettingsCard title="Scoring and feedback">
            <div className="flex items-center gap-6 flex-wrap">
              <Toggle checked={settings.passing_score_pct !== ""} onChange={(v) => setField("passing_score_pct", v ? 60 : "")} label="Pass mark" hint="Results show pass or fail" />
              {settings.passing_score_pct !== "" && (
                <span className="flex items-center gap-2 text-sm text-gray-600">
                  <input type="number" min={0} max={100} value={settings.passing_score_pct} onChange={(e) => setField("passing_score_pct", e.target.value)} className="input w-20 text-center" /> % to pass
                </span>
              )}
            </div>
            <Toggle checked={settings.show_score === "at_end"} onChange={(v) => setField("show_score", v ? "at_end" : "never")} label="Show students their score" hint="Right after they submit" />
            <div>
              <p className="label">Show the right answers</p>
              <Choice value={settings.show_correct_answers} onChange={(v) => setField("show_correct_answers", v)} options={[
                { value: "never", label: "Never" },
                { value: "per_question", label: "After each question", hint: "Good for practice" },
                { value: "at_end", label: "After they submit" },
                { value: "after_review", label: "After I grade", hint: "Once essays are marked" },
              ]} />
            </div>
            <div>
              <p className="label">Checkbox questions</p>
              <Choice value={settings.multiple_select_scoring} onChange={(v) => setField("multiple_select_scoring", v)} options={[
                { value: "all_or_nothing", label: "All or nothing", hint: "Points only when every box is right" },
                { value: "partial", label: "Partial credit", hint: "Points for each right box" },
              ]} />
            </div>
          </SettingsCard>
        </div>
      )}

      {/* Results of students who took it on their own */}
      {tab === "results" && id && (
        <TestResults testId={id} title={settings.title} gradeFirst={gradeFirst} onShare={() => setTab("share")} />
      )}

      {/* Live game in class */}
      {tab === "live" && id && (
        <div className="card text-center py-8">
          <p className="text-3xl mb-2">🎮</p>
          <p className="text-lg font-semibold text-gray-900">Play it live in class</p>
          <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
            You show the questions on the big screen. Students join on their phones with a PIN and race for points.
            You don&apos;t need to open it to students first.
          </p>
          {playable === 0 ? (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 mt-5 max-w-md mx-auto">
              Live games use multiple-choice and true/false questions, and this test has none yet.{" "}
              <button onClick={() => setTab("questions")} className="underline font-semibold">Add one</button>
            </p>
          ) : (
            <>
              <p className="text-xs text-gray-500 mt-3">
                {playable === answerable
                  ? `All ${plural(playable, "question")} will be played.`
                  : `${playable} of ${answerable} questions will be played — live games skip ones that aren’t multiple choice or true/false.`}
              </p>
              <div className="mt-6">
                <p className="label">Time per question</p>
                <div className="inline-grid grid-cols-4 gap-2">
                  {[10, 20, 30, 60].map((sec) => (
                    <button key={sec} onClick={() => setLiveSeconds(sec)}
                      className={`px-4 py-2 rounded-lg border-2 text-sm font-semibold transition ${liveSeconds === sec ? "border-amber-500 bg-amber-50 text-amber-700" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}>
                      {sec} s
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={startLive} disabled={liveBusy} className="btn-primary mt-6">{liveBusy ? "Starting…" : "Start a live game"}</button>
              <p className="text-xs text-gray-400 mt-2">The lobby opens in a new tab — put that tab on the projector.</p>
            </>
          )}
        </div>
      )}

      {/* Practice app */}
      {tab === "practice" && id && (
        <div className="space-y-4">
          <div className="card">
            <div className="flex items-start gap-4">
              <span className="text-3xl">📱</span>
              <div className="flex-1">
                <p className="text-lg font-semibold text-gray-900">Study it on the practice app</p>
                <p className="text-sm text-gray-500 mt-1">
                  Students download the test to the QuizBuilder app and practise offline as often as they like.
                  Nothing is scored or sent back to you.
                </p>
                <div className="mt-4">
                  <Toggle checked={settings.practice_enabled} onChange={(v) => setField("practice_enabled", v)}
                    label="Let students download it to the app" hint="Turn it off any time to stop new downloads" />
                </div>
              </div>
            </div>
          </div>
          {settings.practice_enabled && (
            <SettingsCard title="Get it onto their phones">
              {saveState === "dirty" || saveState === "saving"
                ? <p className="text-sm text-gray-400">Saving…</p>
                : <PracticeQr testId={id} />}
              <p className="text-xs text-gray-500 border-t border-gray-100 pt-3">
                No network at school? <button onClick={() => downloadTest("app")} className="text-amber-700 font-semibold hover:underline">Download the file</button> and
                send it to students; they open it with <strong>Open file</strong> in the app.
              </p>
            </SettingsCard>
          )}
        </div>
      )}

      </div>

      {preview && id && <TestPreview testId={id} onClose={() => setPreview(false)} />}

      <ShortcutSheet title="Editor" items={[
        { keys: ["N"], label: "Add a question" },
        { keys: ["Ctrl", "S"], label: "Save now (it also saves by itself)" },
        { keys: ["Ctrl", "Enter"], label: "Save the open question" },
        { keys: ["Enter"], label: "In an answer: add the next answer" },
        { keys: ["Esc"], label: "Close the open question" },
      ]} />
    </div>
  );
}
