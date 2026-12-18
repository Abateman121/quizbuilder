"""
Tests for the 0.2.0 teacher/student flows: test info before starting, resuming
an attempt, true/false scoring with legacy option ids, blank essays, grading,
results overview / question stats / CSV, and undoing a delete.
"""

import pytest
from httpx import AsyncClient

from tests.test_scoring import create_and_publish_test, create_question

pytestmark = pytest.mark.asyncio


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def block(*question_ids: str) -> list:
    return [{"title": None, "context_json": None, "order": 0,
             "questions": [{"question_id": q, "order": i} for i, q in enumerate(question_ids)]}]


async def start(client: AsyncClient, code: str, who: str = "Student") -> dict:
    resp = await client.post(f"/api/v1/sessions/take/{code}", json={"taker_email": who})
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_info_before_starting(client: AsyncClient, admin_token: str):
    q1 = await create_question(client, admin_token, options=[{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], correct_answer="a")
    q2 = await create_question(client, admin_token, type="long_text")
    test = await create_and_publish_test(client, admin_token, block(q1["id"], q2["id"]))

    info = (await client.get(f"/api/v1/sessions/take/{test['link_token'].lower()}/info")).json()
    assert info["title"] == "Test"
    assert info["question_count"] == 2
    assert info["access"] == "open"
    assert info["available"] is True

    missing = await client.get("/api/v1/sessions/take/NOPE00/info")
    assert missing.status_code == 404


async def test_resume_returns_saved_answers_in_same_order(client: AsyncClient, admin_token: str):
    q = await create_question(client, admin_token,
        options=[{"id": c, "text": c.upper()} for c in "abcd"], correct_answer="b")
    resp = await client.post("/api/v1/tests", json={"title": "Shuffled", "randomize_options": True, "blocks": block(q["id"])}, headers=auth(admin_token))
    test = (await client.post(f"/api/v1/tests/{resp.json()['id']}/publish", headers=auth(admin_token))).json()

    s = await start(client, test["link_token"])
    order = [o["id"] for o in s["questions"][0]["options_json"]]
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{q['id']}", json={"value": {"selected": "b"}})

    r = (await client.get(f"/api/v1/sessions/{s['id']}/resume")).json()
    assert r["answers"] == {q["id"]: {"selected": "b"}}
    assert [o["id"] for o in r["questions"][0]["options_json"]] == order  # same shuffle
    assert r["test_title"] == "Shuffled"

    await client.post(f"/api/v1/sessions/{s['id']}/submit")
    assert (await client.get(f"/api/v1/sessions/{s['id']}/resume")).status_code == 409


async def test_true_false_scores_with_legacy_option_ids(client: AsyncClient, admin_token: str):
    """Older questions stored "A" (option id for True) as the answer; takers send "true"."""
    legacy = await create_question(client, admin_token, type="true_false",
        options=[{"id": "A", "text": "True"}, {"id": "B", "text": "False"}], correct_answer="A")
    modern = await create_question(client, admin_token, type="true_false",
        options=[{"id": "true", "text": "True"}, {"id": "false", "text": "False"}], correct_answer="false")
    test = await create_and_publish_test(client, admin_token, block(legacy["id"], modern["id"]))

    s = await start(client, test["link_token"])
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{legacy['id']}", json={"value": {"selected": "true"}})
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{modern['id']}", json={"value": {"selected": "false"}})
    result = (await client.post(f"/api/v1/sessions/{s['id']}/submit")).json()
    assert result["score_pct"] == 100


async def test_blank_essay_scores_zero_without_review(client: AsyncClient, admin_token: str):
    mc = await create_question(client, admin_token, options=[{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], correct_answer="a")
    essay = await create_question(client, admin_token, type="long_text", points=3)
    test = await create_and_publish_test(client, admin_token, block(mc["id"], essay["id"]))

    s = await start(client, test["link_token"])
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{mc['id']}", json={"value": {"selected": "a"}})
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{essay['id']}", json={"value": {"text": "   "}})
    result = (await client.post(f"/api/v1/sessions/{s['id']}/submit")).json()
    assert result["score_pct"] == 25  # 1 of 4 points, nothing waiting for review


async def test_grading_finishes_the_attempt(client: AsyncClient, admin_token: str):
    mc = await create_question(client, admin_token, options=[{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], correct_answer="a")
    essay = await create_question(client, admin_token, type="long_text", points=3)
    resp = await client.post("/api/v1/tests", json={"title": "Graded", "passing_score_pct": 60, "blocks": block(mc["id"], essay["id"])}, headers=auth(admin_token))
    test = (await client.post(f"/api/v1/tests/{resp.json()['id']}/publish", headers=auth(admin_token))).json()

    s = await start(client, test["link_token"], "Ana")
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{mc['id']}", json={"value": {"selected": "a"}})
    await client.put(f"/api/v1/sessions/{s['id']}/answers/{essay['id']}", json={"value": {"text": "Rayleigh scattering"}})
    submitted = (await client.post(f"/api/v1/sessions/{s['id']}/submit")).json()
    assert submitted["score_pct"] is None

    listed = (await client.get("/api/v1/tests", headers=auth(admin_token))).json()
    row = next(t for t in listed if t["id"] == test["id"])
    assert row["submitted_count"] == 1 and row["awaiting_review_count"] == 1

    too_many = await client.put(f"/api/v1/results/{s['id']}/answers/{essay['id']}/grade", json={"score": 4}, headers=auth(admin_token))
    assert too_many.status_code == 422

    graded = (await client.put(f"/api/v1/results/{s['id']}/answers/{essay['id']}/grade",
                               json={"score": 2, "comment": "Good"}, headers=auth(admin_token))).json()
    assert graded["review_status"] == "reviewed"
    assert graded["score_pct"] == 75  # (1 + 2) / 4
    assert graded["passed"] is True
    essay_row = next(a for a in graded["answers"] if a["question_id"] == essay["id"])
    assert essay_row["manual_score"] == 2 and essay_row["reviewer_comment"] == "Good"

    overview = (await client.get("/api/v1/results/overview", headers=auth(admin_token))).json()
    o = next(x for x in overview if x["test_id"] == test["id"])
    assert o["submitted"] == 1 and o["awaiting_review"] == 0 and o["avg_score_pct"] == 75 and o["pass_rate_pct"] == 100

    stats = (await client.get(f"/api/v1/results/questions?test_id={test['id']}", headers=auth(admin_token))).json()
    assert [st["correct_pct"] for st in stats] == [100, 100]

    csv = (await client.get(f"/api/v1/results/export/csv?test_id={test['id']}", headers=auth(admin_token))).text
    header, first = csv.strip().splitlines()[:2]
    assert header.startswith("taker,score_pct,passed") and "Q1,Q2" in header
    assert first.startswith("Ana,75,yes")


async def test_delete_then_restore(client: AsyncClient, admin_token: str):
    q = await create_question(client, admin_token, options=[{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], correct_answer="a")
    test = await create_and_publish_test(client, admin_token, block(q["id"]))

    assert (await client.delete(f"/api/v1/tests/{test['id']}", headers=auth(admin_token))).status_code == 204
    assert all(t["id"] != test["id"] for t in (await client.get("/api/v1/tests", headers=auth(admin_token))).json())

    restored = await client.post(f"/api/v1/tests/{test['id']}/restore", headers=auth(admin_token))
    assert restored.status_code == 200
    assert any(t["id"] == test["id"] for t in (await client.get("/api/v1/tests", headers=auth(admin_token))).json())
    assert (await client.post(f"/api/v1/tests/{test['id']}/restore", headers=auth(admin_token))).status_code == 404


async def test_close_and_reopen_keeps_the_code(client: AsyncClient, admin_token: str):
    q = await create_question(client, admin_token, options=[{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], correct_answer="a")
    test = await create_and_publish_test(client, admin_token, block(q["id"]))
    started = await start(client, test["link_token"])

    closed = (await client.post(f"/api/v1/tests/{test['id']}/unpublish", headers=auth(admin_token))).json()
    assert closed["published_at"] is None and closed["link_token"] == test["link_token"]
    assert (await client.post(f"/api/v1/sessions/take/{test['link_token']}", json={"taker_email": "Late"})).status_code == 404

    # Someone who had already started can still hand it in
    await client.put(f"/api/v1/sessions/{started['id']}/answers/{q['id']}", json={"value": {"selected": "a"}})
    assert (await client.post(f"/api/v1/sessions/{started['id']}/submit")).status_code == 200

    reopened = (await client.post(f"/api/v1/tests/{test['id']}/publish", headers=auth(admin_token))).json()
    assert reopened["link_token"] == test["link_token"]


async def test_list_counts_live_games_that_started(client: AsyncClient, admin_token: str):
    q = await create_question(client, admin_token, options=[{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], correct_answer="a")
    resp = await client.post("/api/v1/tests", json={"title": "Game only", "blocks": block(q["id"])}, headers=auth(admin_token))
    test_id = resp.json()["id"]  # never published: live games don't need it

    played = (await client.post("/api/v1/live/games", json={"test_id": test_id}, headers=auth(admin_token))).json()
    await client.post("/api/v1/live/games", json={"test_id": test_id}, headers=auth(admin_token))  # left in the lobby
    await client.post(f"/api/v1/live/games/{played['game_id']}/next", headers=auth(admin_token))

    row = next(t for t in (await client.get("/api/v1/tests", headers=auth(admin_token))).json() if t["id"] == test_id)
    assert row["live_game_count"] == 1 and row["last_live_at"]
    assert row["published_at"] is None
