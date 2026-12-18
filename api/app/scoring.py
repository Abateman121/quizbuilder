"""
Scoring engine — one function per question type.
Returns (score: int | None, needs_review: bool).
score=None means the answer requires manual review.
"""

from app.models.core import Question


def score_answer(question: Question, value: dict | None, multiple_select_scoring: str = "all_or_nothing") -> tuple[int | None, bool]:
    """
    value is the raw answer stored in Answer.value_json.
    Returns (auto_score, needs_review).
    """
    qtype = question.type

    if qtype in ("passage", "divider", "audio_prompt", "video_prompt"):
        # Informational — no answer expected
        return 0, False

    if qtype == "short_text":
        # Auto-score when a correct text answer is set (e.g. spelling bee)
        correct = question.correct_answer
        if isinstance(correct, dict) and "text" in correct:
            answer_text = ((value or {}).get("text") or "").strip().lower()
            correct_text = correct["text"].strip().lower()
            return (question.points if answer_text == correct_text else 0), False
        return None, True  # no correct answer → manual review

    if qtype in ("long_text", "file_upload"):
        return None, True

    if value is None:
        return 0, False

    if qtype == "multiple_choice":
        return _score_multiple_choice(question, value)

    if qtype == "multiple_select":
        return _score_multiple_select(question, value, multiple_select_scoring)

    if qtype == "true_false":
        return _score_true_false(question, value)

    # Unknown type — flag for review
    return None, True


def _score_multiple_choice(question: Question, value: dict) -> tuple[int, bool]:
    """Award full points when the selected option id matches the correct id (case-insensitive)."""
    selected = value.get("selected")
    correct = question.correct_answer
    if isinstance(correct, dict):  # legacy {"value": ...} envelope
        correct = correct.get("value")
    if selected is not None and correct is not None and str(selected).strip().lower() == str(correct).strip().lower():
        return question.points, False
    return 0, False


def _score_multiple_select(question: Question, value: dict, scoring: str = "all_or_nothing") -> tuple[int, bool]:
    """
    Score a multiple_select question.

    scoring="all_or_nothing": full points only when selection exactly matches correct set.
    scoring="partial": proportional — each correct selection earns points/total_correct,
                       wrong selections have no penalty (score floored to integer).

    correct_answer may be stored as:
      {"values": [...]}  — dict form (created by the editor)
      ["A", "C"]         — bare JSON array (import format)
      "A,C"              — comma-separated string (simplified import format)
    """
    selected_raw = value.get("selected", [])
    correct_raw = question.correct_answer
    if isinstance(correct_raw, dict):  # legacy {"values": [...]} envelope
        correct_list = correct_raw.get("values", [])
    elif isinstance(correct_raw, list):
        correct_list = correct_raw
    elif isinstance(correct_raw, str) and correct_raw.strip():
        correct_list = [v.strip() for v in correct_raw.split(",") if v.strip()]
    else:
        correct_list = []

    # Compare option ids case-insensitively
    selected = {str(s).strip().lower() for s in selected_raw}
    correct = {str(c).strip().lower() for c in correct_list}

    if selected == correct:
        return question.points, False

    if scoring == "partial" and correct:
        correct_hits = len(selected & correct)
        earned = int(correct_hits / len(correct) * question.points)
        return earned, False

    return 0, False


def _tf_word(question: Question, raw) -> str:
    """Normalise a true/false value to "true" / "false".

    Takers always send "true"/"false", but older questions stored option ids
    ("A"/"B") as the correct answer. Resolve an option id through its option
    text so both spellings compare equal."""
    v = str(raw or "").strip().lower()
    if v in ("true", "false"):
        return v
    for opt in question.options_json if isinstance(question.options_json, list) else []:
        if str(opt.get("id", "")).lower() == v:
            text = ""
            try:
                text = opt["content_json"]["content"][0]["content"][0]["text"]
            except (KeyError, IndexError, TypeError):
                pass
            t = text.strip().lower()
            if t in ("true", "false"):
                return t
    return {"a": "true", "b": "false", "t": "true", "f": "false"}.get(v, v)


def _score_true_false(question: Question, value: dict) -> tuple[int, bool]:
    """Case-insensitive string comparison of selected vs correct value."""
    selected = _tf_word(question, value.get("selected", ""))
    correct_raw = question.correct_answer
    if isinstance(correct_raw, dict):
        correct_raw = correct_raw.get("value", "")
    correct = _tf_word(question, correct_raw)
    if selected and selected == correct:
        return question.points, False
    return 0, False
