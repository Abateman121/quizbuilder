/**
 * Friendly names for question types. The API speaks snake_case; people don't.
 * `answerable: false` marks content-only items (a passage to read, a divider).
 */
export type QuestionTypeInfo = {
  value: string;
  label: string;
  hint: string;
  icon: string;
  answerable: boolean;
  /** Shown in the type picker of the editor. */
  pickable: boolean;
};

export const QUESTION_TYPES: QuestionTypeInfo[] = [
  { value: "multiple_choice", label: "Multiple choice", hint: "One right answer", icon: "◉", answerable: true, pickable: true },
  { value: "multiple_select", label: "Checkboxes", hint: "Several right answers", icon: "☑", answerable: true, pickable: true },
  { value: "true_false", label: "True / false", hint: "Two choices", icon: "⇄", answerable: true, pickable: true },
  { value: "short_text", label: "Short answer", hint: "A word or phrase, can auto-grade", icon: "✎", answerable: true, pickable: true },
  { value: "long_text", label: "Essay", hint: "Free text, graded by you", icon: "¶", answerable: true, pickable: true },
  { value: "passage", label: "Reading passage", hint: "Text to read, no answer", icon: "❝", answerable: false, pickable: true },
  { value: "divider", label: "Section break", hint: "A heading between questions", icon: "—", answerable: false, pickable: true },
  { value: "audio_prompt", label: "Audio prompt", hint: "Listen, then answer", icon: "🔊", answerable: true, pickable: false },
  { value: "video_prompt", label: "Video prompt", hint: "Watch, then answer", icon: "▶", answerable: true, pickable: false },
];

const BY_VALUE = Object.fromEntries(QUESTION_TYPES.map((t) => [t.value, t]));

export function typeInfo(value: string): QuestionTypeInfo {
  return BY_VALUE[value] ?? { value, label: value.replace(/_/g, " "), hint: "", icon: "•", answerable: true, pickable: false };
}

export function typeLabel(value: string): string {
  return typeInfo(value).label;
}

export function isAnswerable(value: string): boolean {
  return typeInfo(value).answerable;
}

/** "3 questions", "1 question" */
export function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}

/** "just now", "5 min ago", "yesterday", "12 Mar" — for activity lines. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  const s = Math.round((Date.now() - then) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
