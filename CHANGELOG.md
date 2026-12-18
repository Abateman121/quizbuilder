# Changelog

## 0.2.0 — 2026-12-17

A pass over the whole app for teachers and students, following the project's UX principles.

### Teachers
- **Tests page**: one main button per test — *Add questions* when empty, *Publish* for a draft, *Share* once published. Each test shows how many handed in, the average, who is taking it right now and a **✎ to grade** link. Filters (All / Published / Drafts), one **Import** menu, and drop files anywhere on the page to import them.
- **Delete has Undo** instead of a "delete permanently?" dialog (tests were already only marked deleted).
- **Share dialog**: the code, the direct link and a QR code in one place, **Show big** for a projector, access codes and the practice-app QR as tabs, and a warning when links point at `localhost`.
- **Test editor** rebuilt: saves by itself a moment after every change (Ctrl+S saves at once) and stays on the page; a new test gets its own address on first save. Questions and Settings are separate tabs.
  - Pick the question kind from friendly names (Multiple choice, Checkboxes, True / false, Short answer, Essay…). Click the circle next to the right answer; answers get letters automatically; Enter adds the next answer.
  - True/false is two buttons, not an options list. *Save & add another*, Ctrl+Enter to save, Esc to cancel, clear messages when something is missing.
  - Each question row shows its kind, its right answer ("✓ B") and points; removing a question has Undo.
  - "Blocks" are now **sections**, with an optional shared reading text, audio or video.
  - Settings in plain words, grouped: who can take it, time and attempts (multiple attempts can now be set), question order, scoring and feedback, practice app. "Random draw" is labelled correctly: it picks sections, not questions.
- **Results** rebuilt: an overview of every test; per test, summary cards, a student list with filters, **grading** of essays and open answers (pick the points, optional comment, J/K to move between students; *Change points* overrides any score), per-question statistics, and a spreadsheet download with one column per question.
- **Play live in class** asks for the time per question. The host screen shows the QR next to the PIN, has full screen (F) and keyboard control (Space), and closes a question by itself when time is up or everyone has answered.
- Press **?** on any screen for its keyboard shortcuts.

### Students
- Before starting: the test's title, description, number of questions and time limit, and only the fields that test needs (name, access code, or sign-in).
- Answers save reliably: one save queue per question, retried when the connection drops. Previously a save could be silently dropped while another was in flight.
- **Reloading resumes** the same attempt with its answers. Reloading after handing in shows the result again.
- When time runs out the answers are handed in automatically (no confirmation box).
- Keyboard: A–D / 1–4 to choose, T / F for true/false, Enter or → for next.
- A **review screen** before handing in shows skipped questions.
- A clearer result: score ring, pass/fail, how many were right, and what is still waiting for the teacher.
- Live game: the phone shows which answer you picked.

### Phone app
- True/false questions can be answered (they had no buttons before) and are checked correctly.
- Items that can't be practised on a phone (essays, reading passages, section breaks) are left out of study sessions instead of blocking them; listen/watch prompts get *Continue*.
- After a session: **Practise the N I missed**, or start over with a fresh shuffle.
- The add buttons are labelled (*Scan QR*, *Open file*) and the scanner says what to point at.

### Fixes
- True/false questions created by the old editor (answer stored as "A"/"B") were always scored wrong; scoring now understands both forms (web, live game and phone app).
- A blank essay is scored 0 at once instead of waiting for a teacher.
- "Show correct answers: after I grade" now works.
- The results CSV download failed (it called an undefined address without signing in).
- Results showed the wrong status names; answers in results now appear in the order the student saw them.
- Shuffled answer choices keep their order when an attempt is resumed.
- The Settings page caused a React hydration error.
- The sidebar no longer scrolls away on long pages.

### API
- `GET /tests` includes activity counts; `POST /tests/{id}/restore`.
- `GET /sessions/take/{code}/info`, `GET /sessions/{id}/resume`.
- `GET /results/overview`, `GET /results/questions`, `PUT /results/{session}/answers/{question}/grade`.
- The web app's API proxy target can be set with `API_INTERNAL_URL` (default `http://api:8000`).
