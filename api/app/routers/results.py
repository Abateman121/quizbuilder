import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import require_role
from app.db import get_db
from app.models.core import Answer, Question, Session, Test, TestBlock, User

router = APIRouter()


class SessionSummary(BaseModel):
    id: str
    test_id: str
    taker_email: str | None
    status: str
    review_status: str
    score_pct: int | None
    passed: bool | None
    started_at: str
    submitted_at: str | None


class AnswerDetail(BaseModel):
    question_id: str
    question_type: str
    prompt_json: dict
    options_json: list | dict | None
    correct_answer: dict | str | list | None
    value: dict | None
    auto_score: int | None
    manual_score: int | None
    needs_review: bool
    points: int = 1
    reviewer_comment: str | None = None
    reviewed_at: str | None = None


class SessionDetail(BaseModel):
    id: str
    test_id: str = ""
    test_title: str = ""
    taker_email: str | None
    status: str
    review_status: str
    score_pct: int | None
    passed: bool | None
    started_at: str
    submitted_at: str | None
    answers: list[AnswerDetail]


class GradeRequest(BaseModel):
    score: int                 # points awarded, 0..question.points
    comment: str | None = None


class QuestionStat(BaseModel):
    question_id: str
    order: int
    question_type: str
    prompt_json: dict
    answered: int              # submitted attempts that answered it
    correct: int               # of those, scored above 0
    needs_review: int          # still waiting for a reviewer
    correct_pct: int | None    # correct / graded answers


class TestOverview(BaseModel):
    test_id: str
    title: str
    published: bool
    submitted: int
    in_progress: int
    awaiting_review: int
    avg_score_pct: int | None
    pass_rate_pct: int | None
    last_submitted_at: str | None



@router.get("/overview", response_model=list[TestOverview])
async def results_overview(
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """One row per test with activity: what a teacher scans first on the Results page."""
    tests = (await db.execute(
        select(Test).where(Test.tenant_id == user.tenant_id, Test.deleted_at.is_(None))
        .order_by(Test.created_at.desc())
    )).scalars().all()
    if not tests:
        return []
    rows = (await db.execute(
        select(
            Session.test_id,
            func.count().filter(Session.status == "submitted"),
            func.count().filter(Session.status == "active"),
            func.count().filter(Session.status == "submitted", Session.review_status == "awaiting_review"),
            func.avg(Session.score_pct).filter(Session.status == "submitted"),
            func.count().filter(Session.passed.is_(True)),
            func.count().filter(Session.passed.is_not(None)),
            func.max(Session.submitted_at),
        ).where(Session.test_id.in_([t.id for t in tests])).group_by(Session.test_id)
    )).all()
    by_test = {r[0]: r for r in rows}
    out = []
    for t in tests:
        r = by_test.get(t.id)
        sub, act, wait, avg, passed, judged, last = (r[1:] if r else (0, 0, 0, None, 0, 0, None))
        out.append(TestOverview(
            test_id=t.id, title=t.title, published=t.published_at is not None,
            submitted=sub, in_progress=act, awaiting_review=wait,
            avg_score_pct=round(avg) if avg is not None else None,
            pass_rate_pct=round(passed / judged * 100) if judged else None,
            last_submitted_at=last.isoformat() if last else None,
        ))
    return out


@router.get("/questions", response_model=list[QuestionStat])
async def question_stats(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """How each question did across submitted attempts — spots the ones everybody misses."""
    test = (await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
        .options(selectinload(Test.blocks).selectinload(TestBlock.block_questions))
    )).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    score = func.coalesce(Answer.manual_score, Answer.auto_score, 0)
    rows = (await db.execute(
        select(
            Answer.question_id,
            func.count().filter(Answer.value_json.is_not(None)),
            func.count().filter(Answer.needs_review.is_(False), score > 0),
            func.count().filter(Answer.needs_review.is_(True)),
            func.count().filter(Answer.needs_review.is_(False)),
        )
        .join(Session, Session.id == Answer.session_id)
        .where(Session.test_id == test_id, Session.status == "submitted")
        .group_by(Answer.question_id)
    )).all()
    if not rows:
        return []
    q_ids = [r[0] for r in rows]
    questions = {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(q_ids)))).scalars().all()}
    # Order as the test lists them (first time each appears in a block)
    position: dict[str, int] = {}
    for b in sorted(test.blocks, key=lambda x: x.order):
        for bq in sorted(b.block_questions, key=lambda x: x.order):
            position.setdefault(bq.question_id, len(position))
    out = []
    for qid, answered, correct, waiting, graded in rows:
        q = questions.get(qid)
        if not q:
            continue
        out.append(QuestionStat(
            question_id=qid, order=position.get(qid, 10_000), question_type=q.type,
            prompt_json=q.prompt_json, answered=answered, correct=correct,
            needs_review=waiting, correct_pct=round(correct / graded * 100) if graded else None,
        ))
    out.sort(key=lambda x: x.order)
    return out


@router.get("", response_model=list[SessionSummary])
async def list_sessions(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    # Verify test belongs to tenant
    test_res = await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
    )
    if not test_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Test not found")

    result = await db.execute(
        select(Session)
        .where(Session.test_id == test_id)
        .order_by(Session.started_at.desc())
    )
    sessions = result.scalars().all()
    return [
        SessionSummary(
            id=s.id, test_id=s.test_id, taker_email=s.taker_email,
            status=s.status, review_status=s.review_status,
            score_pct=s.score_pct, passed=s.passed,
            started_at=s.started_at.isoformat(),
            submitted_at=s.submitted_at.isoformat() if s.submitted_at else None,
        )
        for s in sessions
    ]


@router.get("/export/csv")
async def export_csv(
    test_id: str = Query(...),
    user: User = Depends(require_role("admin", "manager")),
    db: AsyncSession = Depends(get_db),
):
    test_res = await db.execute(
        select(Test).where(Test.id == test_id, Test.tenant_id == user.tenant_id)
    )
    test = test_res.scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    sessions_res = await db.execute(
        select(Session)
        .where(Session.test_id == test_id, Session.status == "submitted")
        .options(selectinload(Session.answers), selectinload(Session.session_questions))
        .order_by(Session.submitted_at)
    )
    sessions = sessions_res.scalars().all()

    # One column per question (in first-seen order), holding the points earned.
    q_order: list[str] = []
    for s in sessions:
        for sq in sorted(s.session_questions, key=lambda x: x.order):
            if sq.question_id not in q_order:
                q_order.append(sq.question_id)

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        ["taker", "score_pct", "passed", "review_status", "started_at", "submitted_at"]
        + [f"Q{i + 1}" for i in range(len(q_order))]
        + ["session_id"]
    )
    for s in sessions:
        by_q = {a.question_id: a for a in s.answers}
        cells: list[str | float] = []
        for qid in q_order:
            a = by_q.get(qid)
            if a is None:
                cells.append("")
            elif a.needs_review:
                cells.append("to grade")
            else:
                cells.append(a.manual_score if a.manual_score is not None else (a.auto_score or 0))
        writer.writerow([
            s.taker_email or "Anonymous", s.score_pct if s.score_pct is not None else "",
            "" if s.passed is None else ("yes" if s.passed else "no"), s.review_status,
            s.started_at.strftime("%Y-%m-%d %H:%M") if s.started_at else "",
            s.submitted_at.strftime("%Y-%m-%d %H:%M") if s.submitted_at else "",
            *cells, s.id,
        ])

    output.seek(0)
    filename = f"results-{test.title[:30].replace(' ', '_')}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{session_id}", response_model=SessionDetail)
async def get_session_detail(
    session_id: str,
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    session, test = await _load_session_for(session_id, user, db)
    return await _session_detail(session, test, db)


async def _load_session_for(session_id: str, user: User, db: AsyncSession):
    result = await db.execute(
        select(Session)
        .where(Session.id == session_id)
        .options(selectinload(Session.answers), selectinload(Session.session_questions))
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    test = (await db.execute(
        select(Test).where(Test.id == session.test_id, Test.tenant_id == user.tenant_id)
    )).scalar_one_or_none()
    if not test:
        raise HTTPException(status_code=403, detail="Forbidden")
    return session, test


async def _session_detail(session: Session, test: Test, db: AsyncSession) -> SessionDetail:
    q_ids = [a.question_id for a in session.answers]
    q_result = await db.execute(select(Question).where(Question.id.in_(q_ids)))
    questions = {q.id: q for q in q_result.scalars().all()}

    order = {sq.question_id: sq.order for sq in session.session_questions}
    answers_out = []
    for a in sorted(session.answers, key=lambda x: order.get(x.question_id, 0)):
        q = questions.get(a.question_id)
        answers_out.append(AnswerDetail(
            question_id=a.question_id,
            question_type=q.type if q else "unknown",
            prompt_json=q.prompt_json if q else {"type": "doc", "content": []},
            options_json=q.options_json if q else None,
            correct_answer=q.correct_answer if q else None,
            value=a.value_json,
            auto_score=a.auto_score,
            manual_score=a.manual_score,
            needs_review=a.needs_review,
            points=q.points if q else 1,
            reviewer_comment=a.reviewer_comment,
            reviewed_at=a.reviewed_at.isoformat() if a.reviewed_at else None,
        ))

    return SessionDetail(
        id=session.id, test_id=test.id, test_title=test.title, taker_email=session.taker_email,
        status=session.status, review_status=session.review_status,
        score_pct=session.score_pct, passed=session.passed,
        started_at=session.started_at.isoformat(),
        submitted_at=session.submitted_at.isoformat() if session.submitted_at else None,
        answers=answers_out,
    )


@router.put("/{session_id}/answers/{question_id}/grade", response_model=SessionDetail)
async def grade_answer(
    session_id: str,
    question_id: str,
    body: GradeRequest,
    user: User = Depends(require_role("admin", "manager", "reviewer")),
    db: AsyncSession = Depends(get_db),
):
    """A reviewer awards points to one answer (open questions, or overriding an auto score).
    When nothing is left to grade, the attempt gets its final score and pass/fail."""
    session, test = await _load_session_for(session_id, user, db)
    if session.status != "submitted":
        raise HTTPException(status_code=400, detail="Only submitted attempts can be graded")
    answer = next((a for a in session.answers if a.question_id == question_id), None)
    if not answer:
        raise HTTPException(status_code=404, detail="Answer not found")
    q = (await db.execute(select(Question).where(Question.id == question_id))).scalar_one()
    if not 0 <= body.score <= q.points:
        raise HTTPException(status_code=422, detail=f"Score must be between 0 and {q.points}")

    answer.manual_score = body.score
    answer.reviewer_comment = (body.comment or "").strip() or None
    answer.needs_review = False
    answer.reviewed_at = datetime.now(timezone.utc)

    await _recompute(session, test, db)
    await db.commit()
    session, test = await _load_session_for(session_id, user, db)
    return await _session_detail(session, test, db)


async def _recompute(session: Session, test: Test, db: AsyncSession) -> None:
    """Final score once every answer is graded; otherwise the attempt keeps waiting."""
    q_ids = [sq.question_id for sq in session.session_questions] or [a.question_id for a in session.answers]
    questions = {q.id: q for q in (await db.execute(select(Question).where(Question.id.in_(q_ids)))).scalars().all()}
    if any(a.needs_review for a in session.answers):
        session.review_status = "awaiting_review"
        session.score_pct = None
        session.passed = None
        return
    total = sum(q.points for q in questions.values())
    by_q = {a.question_id: a for a in session.answers}
    earned = 0
    for qid in questions:
        a = by_q.get(qid)
        if a is None:
            continue
        earned += a.manual_score if a.manual_score is not None else (a.auto_score or 0)
    session.score_pct = round(earned / total * 100) if total else 0
    session.passed = (session.score_pct >= test.passing_score_pct) if test.passing_score_pct is not None else None
    session.review_status = "reviewed" if any(a.reviewed_at for a in session.answers) else "auto_scored"
