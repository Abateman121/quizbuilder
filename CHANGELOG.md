# Changelog

## 0.4.0 — 2026-12-18

A new look: **honey & ink**. QuizBuilder now has its own identity instead of stock grey.

- **Theme.** Warm neutrals with honey-gold accents, a faint honeycomb texture, soft shadows, and a display font (Bricolage Grotesque) for titles and questions. Codes and links use JetBrains Mono. One drawn icon set replaces the emoji.
- **Dark sidebar** with a glowing marker on the current page.
- **Sign-in** is split: a dark stage with floating sample cards (a question, a live PIN, a score) beside the form.
- **Tests list.** Each test gets its own colour tile, the rows lift on hover, and the "answers to grade" notice is a honey banner with **Grade now**.
- **A test's page.** Bigger title, icon tabs with a honey underline, and Overview cards with coloured icon tiles (honey = share, iris = live game, lagoon = practice app).
- **Students.** Questions in large type, each answer letter in its own colour until picked, a honey progress bar, a review grid, and a score ring that fills up. A score of 80% or more gets confetti.
- **Live game.** Dark stage with drifting glows, a big honey PIN, players popping in, a glowing countdown, and QuizBuilder's own answer colours: honey, lagoon, iris and coral (no longer red, blue, yellow and green).
- Motion respects the system's "reduce motion" setting.
- README now shows screenshots.

## 0.3.1 — 2026-12-18

- **Opening a test is safe in front of the class.** A test now opens on a new **◎ Overview** tab: how it's used (open to students and its code, handed in, live games, practice app), a **Grade now** banner when answers wait, and one button per use. It never shows the questions or answers; those stay on the **Questions** tab. A test with no questions yet still opens on Questions.
- **"Assign" is now "Share with students"** — the tab, the list filter and the row chip (**🔗 Open to students**). Old `?tab=assign` links still work.

## 0.3.0 — 2026-12-18

Tests were too packed: every row carried Edit, Results, Share, Publish and a long menu, and the settings for every way of using a test sat on one page. Now a test is made once and each way of using it has its own place.

### A test's page: one tab per use
- **Questions · 📝 Assign · 📊 Results · 🎮 Live game · 📱 Practice app.** Each tab holds only the buttons and settings for that use. The tab is in the address (`?tab=assign`), so links can go straight to it.
- **Assign** — **Open it to students** gives the code, link and QR right on the page (no dialog); **Close it** stops new students (with Undo) and keeps the same code for next time. Only the settings for taking it on your own live here (who, instructions, time and attempts, question order, scoring), plus access codes when the test uses them.
- **Results** — the students, grading and question stats moved here from the Results page. The sidebar's **Results** is now the list of every test with attempts; old `/results?test_id=…` links forward to the tab.
- **Live game** — starts straight from the tab, without publishing first, and says how many questions will be played.
- **Practice app** — the on/off switch, the QR code with three steps for students, and **Download the file** for classes without network.
- Under the questions, **Ready? Pick how you'll use it** points a newcomer to the three uses.
- The header keeps only the title, the save status, **Preview** and a ⋮ menu (Duplicate, Download a backup, Delete with Undo).

### Tests list
- A row is the title, the question count and chips saying how it's used: **✎ to grade**, **📝 Assigned · handed in · average**, **● taking it now**, **🎮 Played live 2×**, **📱 On the practice app** — or *Not used yet*. Click the row to open the test; click a chip to jump to that tab.
- Filters by use instead of Published / Drafts: **All · 📝 Assigned · 🎮 Live games · 📱 Practice app · Not used yet** (empty ones are hidden).
- The row ⋮ menu is down to Preview, Duplicate, Download a backup and Delete.

### API
- `POST /tests/{id}/unpublish` closes a test to new students and keeps its code.
- The test list includes `live_game_count` and `last_live_at`.

### Fixes
- Startup links: `./quizbuilder start`, `restart`, `update` and `hostname` print both **On this computer** (`http://localhost:3000`) and **On your network** (`http://192.168.x.x:3000`). Before, they could print only `127.0.1.1`, an address no other device can open. The web container prints the same two links when it's ready (set `HOST_LAN_IP` in `.env` when not using the launcher).
- Sign-in: a wrong password now says so instead of silently reloading the page.
- The web container's health check passes, and image errors in its log are gone.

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
