"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import RichTextViewer, { tiptapToText } from "@/components/RichTextViewer";
import { XIcon } from "@/components/ui";
import { typeInfo } from "@/lib/questionTypes";

type PreviewQuestion = {
  id: string; type: string; prompt_json: any;
  options_json: any; correct_answer: any; explanation_json: any; points: number;
};
type PreviewBlock = { title: string | null; order: number; context_json: any; questions: PreviewQuestion[] };
type PreviewData = { id: string; title: string; blocks: PreviewBlock[] };

/**
 * Teacher's walk-through of a test as students will see it, with the right
 * answers highlighted. ← / → move between questions, Esc closes.
 */
export default function TestPreview({ testId, onClose }: { testId: string; onClose: () => void }) {
  const [data, setData] = useState<PreviewData | null>(null);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    api.get(`/tests/${testId}/preview`).then((r) => setData(r.data)).catch(() => setError("Could not load the preview."));
  }, [testId]);

  const all: { block: PreviewBlock; q: PreviewQuestion }[] = [];
  for (const block of data?.blocks ?? []) for (const q of block.questions) all.push({ block, q });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setCurrent((c) => Math.min(c + 1, Math.max(0, all.length - 1)));
      if (e.key === "ArrowLeft") setCurrent((c) => Math.max(0, c - 1));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [all.length, onClose]);

  if (!data || all.length === 0) return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-2xl p-8 space-y-4 text-center" onClick={(e) => e.stopPropagation()}>
        <p className="text-gray-500 text-sm">
          {error || (!data ? "Loading preview…" : "This test has no questions yet — add some, then preview it.")}
        </p>
        {(error || data) && <button onClick={onClose} className="btn-primary">Close</button>}
      </div>
    </div>
  );

  const { block, q } = all[Math.min(current, all.length - 1)];
  const info = typeInfo(q.type);
  const correctIds: string[] = Array.isArray(q.correct_answer) ? q.correct_answer.map(String) : [String(q.correct_answer?.value ?? q.correct_answer)];

  return (
    <div className="fixed inset-0 bg-black/50 flex flex-col z-50">
      <div className="bg-white border-b border-gray-200 px-6 py-3 flex items-center justify-between shrink-0">
        <div className="min-w-0">
          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded font-semibold mr-2">Preview</span>
          <span className="font-semibold text-gray-800">{data.title}</span>
          <span className="ml-3 text-xs text-gray-400">Answers are highlighted — students won&apos;t see them.</span>
        </div>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-700 p-1 rounded-lg hover:bg-gray-100" aria-label="Close preview">
          <XIcon className="w-5 h-5" />
        </button>
      </div>

      <div className="h-1 bg-gray-200 shrink-0">
        <div className="h-1 bg-amber-500 transition-all" style={{ width: `${((current + 1) / all.length) * 100}%` }} />
      </div>

      <div className="flex-1 overflow-y-auto flex items-start justify-center p-6 bg-gray-50">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 w-full max-w-2xl p-8">
          {block.title && <p className="text-xs font-semibold text-amber-600 uppercase tracking-wide mb-3">{block.title}</p>}
          {block.context_json && (
            <div className="mb-4 p-4 bg-gray-50 rounded-xl border border-gray-200">
              <RichTextViewer content={block.context_json} className="text-sm text-gray-800" />
            </div>
          )}
          <p className="text-xs text-gray-400 mb-3 flex items-center gap-2">
            <span>Question {current + 1} of {all.length}</span>
            {info.answerable && <span>· {q.points} pt{q.points !== 1 ? "s" : ""}</span>}
            <span className="bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{info.icon} {info.label}</span>
          </p>
          <RichTextViewer content={q.prompt_json} className="text-base text-gray-900 leading-relaxed" />

          {q.type === "audio_prompt" && (
            <div className="mt-4 p-3 bg-gray-50 rounded-xl text-sm text-gray-600 border border-gray-200">
              🔊 Students hear this word read aloud{q.options_json?.media_file_id ? " (recording attached)" : ""}:
              <span className="ml-1 font-semibold text-gray-900">{tiptapToText(q.prompt_json)}</span>
            </div>
          )}

          {Array.isArray(q.options_json) && q.options_json.length > 0 && q.type !== "true_false" && (
            <div className="space-y-2 mt-4">
              {q.options_json.map((opt: any, i: number) => {
                const ok = correctIds.includes(String(opt.id));
                return (
                  <div key={opt.id} className={`flex items-start gap-3 px-4 py-3 rounded-xl border-2 text-sm ${ok ? "border-green-400 bg-green-50 text-green-900" : "border-gray-200 text-gray-700"}`}>
                    <span className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${ok ? "bg-green-500 text-white" : "bg-gray-100 text-gray-500"}`}>
                      {String.fromCharCode(65 + i)}
                    </span>
                    <RichTextViewer content={opt.content_json} className="flex-1 pt-0.5" />
                    {ok && <span className="text-green-600 text-xs font-semibold pt-1">✓ correct</span>}
                  </div>
                );
              })}
            </div>
          )}

          {q.type === "true_false" && (
            <div className="flex gap-4 mt-4">
              {["true", "false"].map((v) => {
                // Older questions store option ids A/B; map them onto true/false.
                const ok = correctIds.some((c) => c.toLowerCase() === v || (v === "true" && c === "A") || (v === "false" && c === "B"));
                return (
                  <div key={v} className={`flex-1 py-3 rounded-xl border-2 text-sm font-semibold text-center ${ok ? "border-green-400 bg-green-50 text-green-700" : "border-gray-200 text-gray-500"}`}>
                    {v === "true" ? "True" : "False"}{ok && " ✓"}
                  </div>
                );
              })}
            </div>
          )}

          {q.type === "short_text" && (
            <div className="mt-4">
              <div className="input w-full text-gray-400 bg-gray-50 border-dashed">Student types the answer here…</div>
              {q.correct_answer?.text
                ? <p className="text-xs text-green-700 mt-1.5">✓ Auto-graded — accepted answer: <strong>{q.correct_answer.text}</strong></p>
                : <p className="text-xs text-gray-400 mt-1.5">No accepted answer set — you&apos;ll grade it by hand.</p>}
            </div>
          )}
          {q.type === "long_text" && (
            <div className="mt-4">
              <div className="input w-full h-24 text-gray-400 bg-gray-50 border-dashed">Student writes the answer here…</div>
              <p className="text-xs text-gray-400 mt-1.5">You&apos;ll grade this on the Results page.</p>
            </div>
          )}

          {q.explanation_json && (
            <div className="mt-5 p-3 bg-amber-50 rounded-xl border border-amber-200">
              <p className="text-xs font-semibold text-amber-700 mb-1">Explanation</p>
              <RichTextViewer content={q.explanation_json} className="text-sm text-amber-900" />
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border-t border-gray-200 px-6 py-3 flex items-center justify-between shrink-0">
        <button onClick={() => setCurrent(Math.max(0, current - 1))} disabled={current === 0} className="btn-outline">← Previous</button>
        <span className="text-xs text-gray-400">Use ← → to move · Esc to close</span>
        {current < all.length - 1
          ? <button onClick={() => setCurrent(current + 1)} className="btn-primary">Next →</button>
          : <button onClick={onClose} className="btn-primary">Done</button>}
      </div>
    </div>
  );
}
