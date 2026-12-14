from copy import deepcopy
from io import BytesIO

from docx import Document
from fastapi.testclient import TestClient
import pdfplumber
import pytest

import main
import persistence
from test_summary_grounding import generate


def line(key, text, speaker="A"):
    return dict(line_id=key, text=text, speaker=speaker, start=0, end=1)


def contents(response, fmt):
    assert response.status_code == 200
    if fmt == "pdf":
        with pdfplumber.open(BytesIO(response.content)) as pdf:
            return " ".join(page.extract_text() for page in pdf.pages)
    if fmt == "docx":
        return " ".join(p.text for p in Document(BytesIO(response.content)).paragraphs)
    return response.text


def test_splitting_and_merging_before_joint_row_reindexes_both_reviews():
    lines = [line("a", "vorher"), line("b", "gemeinsam")]
    state = dict(session_id="s", tops=["A", "B"], top_ids=["a", "b"], transcript=lines,
        assignments=[0, None], summaries={0:"A", 1:"B"},
        summary_reviews={i: dict(llm_usage=dict(original_line_indices=indices))
                         for i, indices in enumerate([[0,1],[1]])},
        agenda_proposals=dict(source=dict(transcript=deepcopy(lines), top_ids=["a","b"]),
            result=dict(assignments=[0,None], llm=dict(provenance=dict(identities=[
                dict(top_id="model:a", top_index=0), dict(top_id="model:b", top_index=1)]),
                line_results=[dict(index=1, top_ids=["model:a","model:b"])]))))
    original = persistence.save_session("s", main.reconcile_session_summaries(None, state))
    split = dict(original, transcript=[line("a", "vor"), line("x", "her"), lines[1]], assignments=[0,0,None])
    saved = persistence.save_session("s", main.reconcile_session_summaries(original, split))
    assert saved["summary_reviews"][1]["llm_usage"]["original_line_indices"] == [2]
    assert saved["summary_states"][1]["status"] == "ready"
    merged = main.reconcile_session_summaries(saved, dict(saved, transcript=lines, assignments=[0,None]))
    assert merged["summary_reviews"][1]["llm_usage"]["original_line_indices"] == [1]
    assert main.summary_line_indices(merged, 0) == [0,1]
    assert main.summary_line_indices(dict(merged, assignments=[0,1]), 0) == [0]


@pytest.mark.parametrize("fmt", ["txt", "docx", "pdf"])
def test_name_changes_do_not_rewrite_amounts_or_quotes(fmt):
    client = TestClient(main.app)
    text = "Kosten 5 Euro. Im Mai sagte sie „Mai 5“."
    state = dict(session_id="s", tops=["5"], top_ids=["uid-5"], transcript=[line("a","Mai")],
        assignments=[0], summaries={0:text}, speaker_names={"A":"Mai","B":"Mai"},
        summary_reviews={0:{"evidence":[{"id":"5","quote":"Mai 5"}]}})
    saved = client.post("/api/sessions", json=state).json()
    changed = client.put("/api/sessions/s", json={**saved, "tops":["6"], "speaker_names":{"A":"June","B":"Mai"}}).json()
    assert changed["summaries"]["0"] == text
    assert changed["summary_states"]["0"]["status"] == "review_required"
    assert changed["summary_reviews"]["0"]["evidence"] == state["summary_reviews"][0]["evidence"]
    assert persistence.load_session("s")["top_ids"] == ["uid-5"]
    response = client.post("/api/export", json=dict(session_id="s", format=fmt,
        tops=changed["tops"], summaries=changed["summaries"], metadata={"title":"Test"}))
    assert "Kosten 5 Euro" in contents(response, fmt)


@pytest.mark.parametrize("complete", [True, False])
def test_structured_edit_needs_explicit_acceptance_and_finished_generation(summary_model, complete):
    result = generate()
    state = dict(session_id="s", tops=["TOP"], top_ids=["a"], assignments=[0,0],
        transcript=[line("a","Sachverhalt."), line("b","Fortsetzung.","B")],
        summaries={0:result.summary}, summary_reviews={0:dict(structured=result.structured.to_dict(),
            llm_usage=dict(result.llm_usage, processing_complete=complete))})
    first = persistence.save_session("s", main.reconcile_session_summaries(None,state))
    client = TestClient(main.app)
    edited = client.put("/api/sessions/s", json={**first, "summaries":{"0":"Diskussion:\nKorrektur."}}).json()
    payload = dict(session_id="s", tops=["TOP"], format="txt", summaries=edited["summaries"], metadata={"title":"Test"})
    assert client.post("/api/export", json=payload).status_code == 409
    accepted = client.post("/api/sessions/s/summaries/a/accept", json={"revision":edited["revision"]})
    if not complete:
        assert accepted.status_code == 409
        assert client.post("/api/export", json=payload).status_code == 409
        return
    assert accepted.status_code == 200
    reloaded = client.get("/api/sessions/s").json()
    assert not reloaded["summary_reviews"]["0"]["source_links"]
    assert client.put("/api/sessions/s", json=reloaded).status_code == 200
    for fmt in ("txt","pdf","docx"):
        text = contents(client.post("/api/export", json={**payload, "format":fmt}), fmt)
        assert "Korrektur" in text and "Manuell bearbeitet" in text


@pytest.mark.parametrize("finished", [True, False])
def test_pre_upgrade_manual_edit_can_be_reviewed_without_retyping(summary_model, finished):
    result = generate()
    state = dict(session_id="s", tops=["TOP"], top_ids=["a"], assignments=[0, 0],
                 transcript=[line("a", "Sachverhalt."), line("b", "Fortsetzung.", "B")],
                 summaries={0: result.summary}, summary_reviews={0: dict(
                     structured=result.structured.to_dict(), llm_usage=result.llm_usage)})
    original = main.reconcile_session_summaries(None, state)
    edited = main.reconcile_session_summaries(original, dict(original, summaries={0: "Diskussion:\nAlttext."}))
    # The old schema retained the generated checks but only marked the evidence as manual.
    proof = edited["summary_reviews"][0]["structured"]["verification"]
    proof.pop("origin")
    proof.pop("generation_complete")
    if not finished:
        proof.pop("checks", None)
        proof.pop("review_complete", None)
    edited["summary_states"][0]["status"] = "ready"
    persistence.save_session("s", edited)
    client = TestClient(main.app)
    loaded = client.get("/api/sessions/s").json()
    assert loaded["summary_states"]["0"]["status"] == "review_required"
    saved = client.put("/api/sessions/s", json=loaded).json()
    result = client.post("/api/sessions/s/summaries/a/accept", json={"revision": saved["revision"]})
    assert result.status_code == (200 if finished else 409)
    payload = dict(session_id="s", tops=["TOP"], format="txt", summaries=saved["summaries"])
    response = client.post("/api/export", json=payload)
    assert response.status_code == (200 if finished else 409)
    if finished:
        assert "Alttext" in response.text and "Manuell bearbeitet" in response.text
