from fastapi.testclient import TestClient
import pytest

import main
import persistence


def setup_speaker_session(tmp_path, monkeypatch, *, session_id="session-speakers"):
    db_path = tmp_path / "sessions.sqlite3"
    monkeypatch.setenv("PERSISTENCE_DB_PATH", str(db_path))
    persistence.init_db()
    main.jobs.clear()

    persistence.save_job(
        "job-speakers",
        {
            "created_at": 1.0,
            "updated_at": 1.0,
            "session_id": session_id,
            "status": "completed",
            "progress": 100,
            "message": "Transkription abgeschlossen",
            "transcript": [
                {
                    "speaker": "SPEAKER_00",
                    "text": "Hallo",
                    "start": 0.0,
                    "end": 1.0,
                },
                {
                    "speaker": "SPEAKER_01",
                    "text": "Guten Tag",
                    "start": 1.0,
                    "end": 2.0,
                },
            ],
        },
    )
    persistence.save_session(
        session_id,
        {
            "job_id": "job-speakers",
            "speaker_names": {
                "SPEAKER_00": "Lokale Person 0",
                "SPEAKER_01": "Lokale Person 1",
            },
            "transcript": [
                {
                    "speaker": "SPEAKER_00",
                    "text": "Hallo",
                    "start": 0.0,
                    "end": 1.0,
                },
                {
                    "speaker": "SPEAKER_01",
                    "text": "Guten Tag",
                    "start": 1.0,
                    "end": 2.0,
                },
            ],
        },
    )
    return session_id


def test_speaker_profile_crud_archives_instead_of_deleting(tmp_path, monkeypatch):
    monkeypatch.setenv("PERSISTENCE_DB_PATH", str(tmp_path / "sessions.sqlite3"))
    persistence.init_db()
    client = TestClient(main.app)

    created = client.post(
        "/api/speaker-profiles",
        json={"display_name": "Alice Beispiel", "scope": "committee-1"},
    )

    assert created.status_code == 200
    profile_id = created.json()["profile_id"]
    assert created.json()["archived"] is False

    listed = client.get("/api/speaker-profiles?scope=committee-1")
    assert [profile["profile_id"] for profile in listed.json()] == [profile_id]

    updated = client.put(
        f"/api/speaker-profiles/{profile_id}",
        json={"display_name": "Alice Umbenannt"},
    )
    assert updated.status_code == 200
    assert updated.json()["display_name"] == "Alice Umbenannt"
    assert updated.json()["scope"] == "committee-1"

    archived = client.delete(f"/api/speaker-profiles/{profile_id}")
    assert archived.status_code == 200
    assert archived.json()["archived"] is True
    assert archived.json()["archived_at"] is not None

    assert client.get("/api/speaker-profiles").json() == []
    with_archived = client.get("/api/speaker-profiles?include_archived=true").json()
    assert with_archived[0]["profile_id"] == profile_id
    assert client.put(
        f"/api/speaker-profiles/{profile_id}",
        json={"display_name": "Nicht erlaubt"},
    ).status_code == 409


def test_archiving_profile_anonymizes_observations_and_embeddings_can_be_deleted(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    profile = persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_speaker_embedding(
        profile["profile_id"],
        [1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
    )
    persistence.save_speaker_observation(
        job_id="job-speakers",
        session_id=session_id,
        local_speaker_id="SPEAKER_00",
        profile_id=profile["profile_id"],
        confidence=0.8,
        status="suggested",
    )
    client = TestClient(main.app)

    deleted = client.delete("/api/speaker-profiles/alice/embeddings")
    assert deleted.status_code == 200
    assert deleted.json()["deleted_count"] == 1
    assert persistence.load_speaker_embeddings("alice") == []

    archived = client.delete("/api/speaker-profiles/alice")
    assert archived.status_code == 200
    assert archived.json()["archived"] is True
    observations = client.get(
        f"/api/sessions/{session_id}/speaker-observations"
    ).json()
    assert observations[0]["profile_id"] is None
    assert observations[0]["profile_display_name"] is None
    assert "Alice Global" not in str(observations)


def test_speaker_observation_confirm_and_reject_flow(tmp_path, monkeypatch):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    alice = persistence.create_speaker_profile("Alice Global", profile_id="alice")
    bob = persistence.create_speaker_profile("Bob Global", profile_id="bob")
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
        quality_metadata={"total_seconds": 10.0},
    )
    suggested = persistence.save_speaker_observation(
        job_id="job-speakers",
        session_id=session_id,
        local_speaker_id="SPEAKER_00",
        profile_id=alice["profile_id"],
        confidence=0.72,
        status="suggested",
    )
    duplicate = persistence.save_speaker_observation(
        job_id="job-speakers",
        session_id=session_id,
        local_speaker_id="SPEAKER_00",
        profile_id=bob["profile_id"],
        confidence=0.63,
        status="suggested",
    )
    rejectable = persistence.save_speaker_observation(
        job_id="job-speakers",
        session_id=session_id,
        local_speaker_id="SPEAKER_01",
        profile_id=bob["profile_id"],
        confidence=0.68,
        status="suggested",
    )
    client = TestClient(main.app)

    observations = client.get(
        f"/api/sessions/{session_id}/speaker-observations"
    ).json()
    assert observations[0]["profile_display_name"] == "Alice Global"
    assert observations[0]["local_display_name"] == "Lokale Person 0"
    assert observations[0]["display_name"] == "Alice Global"
    assert observations[0]["confidence"] == 0.72

    confirmed = client.post(
        f"/api/sessions/{session_id}/speaker-observations/"
        f"{suggested['observation_id']}/confirm"
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "confirmed"
    assert confirmed.json()["display_name"] == "Alice Global"
    assert persistence.load_session(session_id)["speaker_names"]["SPEAKER_00"] == (
        "Alice Global"
    )
    profile_embeddings = persistence.load_speaker_embeddings(
        "alice",
        model_name="test-embedding",
    )
    assert profile_embeddings[0]["embedding"] == [1.0, 0.0]
    assert profile_embeddings[0]["quality"] == 0.9
    assert profile_embeddings[0]["metadata"]["source_job_id"] == "job-speakers"
    assert profile_embeddings[0]["metadata"]["source_local_speaker_id"] == (
        "SPEAKER_00"
    )
    assert profile_embeddings[0]["metadata"]["storage_reason"] == "confirm"
    assert confirmed.json()["profile"]["embedding_count"] == 1

    duplicate_response = client.post(
        f"/api/sessions/{session_id}/speaker-observations/"
        f"{duplicate['observation_id']}/confirm"
    )
    assert duplicate_response.status_code == 409

    rejected = client.post(
        f"/api/sessions/{session_id}/speaker-observations/"
        f"{rejectable['observation_id']}/reject"
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"

    assert client.post(
        f"/api/sessions/{session_id}/speaker-observations/"
        f"{suggested['observation_id']}/reject"
    ).status_code == 409


def test_manual_speaker_observation_can_link_existing_or_new_profile(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    alice = persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_01",
        embedding=[0.0, 1.0],
        model_name="test-embedding",
        quality=0.8,
    )
    client = TestClient(main.app)

    manual = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_00", "profile_id": alice["profile_id"]},
    )

    assert manual.status_code == 200
    assert manual.json()["status"] == "manual"
    assert manual.json()["profile_display_name"] == "Alice Global"
    assert "kein Sprecher-Embedding verfügbar" in manual.json()["embedding_warning"]
    assert persistence.load_session(session_id)["speaker_names"]["SPEAKER_00"] == (
        "Alice Global"
    )

    duplicate = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_00", "display_name": "Andere Person"},
    )
    assert duplicate.status_code == 409

    new_profile = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={
            "local_speaker_id": "SPEAKER_01",
            "display_name": "Charlie Global",
            "scope": "committee-1",
        },
    )
    assert new_profile.status_code == 200
    assert new_profile.json()["status"] == "manual"
    assert new_profile.json()["profile_display_name"] == "Charlie Global"
    assert persistence.load_speaker_profiles(scope="committee-1")[0][
        "display_name"
    ] == "Charlie Global"
    created_profile_id = new_profile.json()["profile_id"]
    assert new_profile.json()["profile"]["embedding_count"] == 1
    assert persistence.load_speaker_embeddings(
        created_profile_id,
        model_name="test-embedding",
    )[0]["embedding"] == [0.0, 1.0]


def test_persist_job_speaker_embeddings_stores_local_references(tmp_path, monkeypatch):
    setup_speaker_session(tmp_path, monkeypatch)

    main.persist_job_speaker_embeddings(
        "job-speakers",
        [
            main.LocalSpeakerEmbedding(
                local_speaker_id="SPEAKER_00",
                embedding=[1.0, 0.0],
                model_name="test-embedding",
                quality=0.75,
                reference_embeddings=[[1.0, 0.0], [0.98, 0.02]],
                quality_metadata={"total_seconds": 12.0},
            )
        ],
    )

    stored = persistence.load_job_speaker_embedding(
        "job-speakers",
        "SPEAKER_00",
        model_name="test-embedding",
    )
    assert stored["embedding"] == [1.0, 0.0]
    assert stored["quality"] == 0.75
    assert stored["quality_metadata"]["total_seconds"] == 12.0
    assert stored["quality_metadata"]["reference_embeddings"] == [
        [1.0, 0.0],
        [0.98, 0.02],
    ]


def test_new_session_matches_against_stored_profile_embeddings(tmp_path, monkeypatch):
    session_id = setup_speaker_session(tmp_path, monkeypatch, session_id="session-new")
    profile = persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_speaker_embedding(
        profile["profile_id"],
        [1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
    )

    main.create_speaker_suggestion_observations(
        job_id="job-speakers",
        session_id=session_id,
        speaker_memory_opt_in=True,
        local_embeddings=[
            main.LocalSpeakerEmbedding(
                local_speaker_id="SPEAKER_00",
                embedding=[0.99, 0.01],
                model_name="test-embedding",
                quality=0.8,
            )
        ],
    )

    observations = persistence.load_speaker_observations(
        session_id=session_id,
        status="suggested",
    )
    assert len(observations) == 1
    assert observations[0]["local_speaker_id"] == "SPEAKER_00"
    assert observations[0]["profile_id"] == "alice"


def test_accepted_speaker_observation_can_be_unassigned_and_corrected(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    rudolf = persistence.create_speaker_profile(
        "Herr Rudolf",
        profile_id="rudolf",
    )
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_01",
        embedding=[0.0, 1.0],
        model_name="test-embedding",
        quality=0.9,
        quality_metadata={
            "reference_embeddings": [[0.0, 1.0], [0.05, 0.95]],
        },
    )
    client = TestClient(main.app)

    wrong = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_01", "display_name": "Speaker_02"},
    )

    assert wrong.status_code == 200
    wrong_profile_id = wrong.json()["profile_id"]
    assert wrong_profile_id != rudolf["profile_id"]
    assert len(persistence.load_speaker_embeddings(wrong_profile_id)) == 2

    blocked = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_01", "profile_id": rudolf["profile_id"]},
    )
    assert blocked.status_code == 409

    unassigned = client.post(
        f"/api/sessions/{session_id}/speaker-observations/"
        f"{wrong.json()['observation_id']}/unassign"
    )

    assert unassigned.status_code == 200
    assert unassigned.json()["status"] == "rejected"
    assert persistence.load_speaker_embeddings(wrong_profile_id) == []

    corrected = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_01", "profile_id": rudolf["profile_id"]},
    )

    assert corrected.status_code == 200
    assert corrected.json()["status"] == "manual"
    assert corrected.json()["profile_display_name"] == "Herr Rudolf"
    assert persistence.load_session(session_id)["speaker_names"]["SPEAKER_01"] == (
        "Herr Rudolf"
    )


def test_backfill_endpoint_copies_existing_job_embeddings_to_profiles(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    profile = persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
        quality_metadata={"reference_embeddings": [[1.0, 0.0], [0.98, 0.02]]},
    )
    persistence.save_speaker_observation(
        job_id="job-speakers",
        session_id=session_id,
        local_speaker_id="SPEAKER_00",
        profile_id=profile["profile_id"],
        confidence=1.0,
        status="manual",
    )
    main.app.state.models = object()
    monkeypatch.setattr(
        main,
        "speaker_embedding_diagnostics",
        lambda: main.SpeakerEmbeddingDiagnosticsResponse(
            enabled=True,
            loaded=True,
            model_name="test-embedding",
            profile_embedding_count=0,
        ),
    )
    client = TestClient(main.app)

    response = client.post("/api/speaker-embeddings/backfill?profile_id=alice")

    assert response.status_code == 200
    assert response.json()["saved_embedding_count"] == 2
    assert len(persistence.load_speaker_embeddings("alice")) == 2


def test_global_embedding_copy_requires_opt_in_or_explicit_action(
    tmp_path, monkeypatch
):
    setup_speaker_session(tmp_path, monkeypatch)
    persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
    )

    with pytest.raises(main.HTTPException) as exc_info:
        main.add_job_embedding_to_profile(
            job_id="job-speakers",
            local_speaker_id="SPEAKER_00",
            profile_id="alice",
        )

    assert exc_info.value.status_code == 403
    assert persistence.load_speaker_embeddings("alice") == []


def test_explicit_profile_action_persists_multiple_reference_embeddings_with_limit(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    monkeypatch.setenv("SPEAKER_PROFILE_MAX_EMBEDDINGS_PER_MODEL", "3")
    persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
        quality_metadata={
            "total_seconds": 20.0,
            "selected_segments": [
                {"start": 0.0, "end": 3.0, "duration": 3.0},
                {"start": 3.0, "end": 6.0, "duration": 3.0},
                {"start": 6.0, "end": 9.0, "duration": 3.0},
                {"start": 9.0, "end": 12.0, "duration": 3.0},
            ],
            "reference_embeddings": [
                [1.0, 0.0],
                [0.98, 0.02],
                [0.96, 0.04],
                [0.94, 0.06],
            ],
        },
    )
    client = TestClient(main.app)

    manual = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_00", "profile_id": "alice"},
    )

    assert manual.status_code == 200
    profile_embeddings = persistence.load_speaker_embeddings(
        "alice",
        model_name="test-embedding",
    )
    assert len(profile_embeddings) == 3
    assert [item["embedding"] for item in profile_embeddings] == [
        [0.98, 0.02],
        [0.96, 0.04],
        [0.94, 0.06],
    ]
    assert profile_embeddings[0]["metadata"]["source_reference_index"] == 1
    assert "source_segment" in profile_embeddings[0]["metadata"]


@pytest.mark.parametrize("consent", [False, True])
def test_speaker_suggestions_are_recomputed_after_profile_is_saved(
    tmp_path, monkeypatch, consent
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    with persistence.connect() as db:
        db.execute("UPDATE transcription_jobs SET remember_speakers=?", (consent,))
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
        quality_metadata={"reference_embeddings": [[1.0, 0.0]]},
    )
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_01",
        embedding=[0.99, 0.01],
        model_name="test-embedding",
        quality=0.9,
    )
    client = TestClient(main.app)

    manual = client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_00", "display_name": "Alice Global"},
    )

    assert manual.status_code == 200
    observations = persistence.load_speaker_observations(
        session_id=session_id,
        status="suggested",
    )
    assert [(item["local_speaker_id"], item["profile_id"]) for item in observations] == (
        [("SPEAKER_01", manual.json()["profile_id"])] if consent else [])
    assert client.get(f"/api/sessions/{session_id}").json()["remember_speakers"] is consent
    if consent:
        url = f"/api/sessions/{session_id}/speaker-observations"
        assert client.post(f"{url}/{observations[0]['observation_id']}/reject").status_code == 200
        main.refresh_speaker_suggestions_for_session(job_id="job-speakers", session_id=session_id)
        assert not persistence.load_speaker_observations(session_id=session_id, status="suggested")
        # A lower-scoring eligible profile must not be hidden by the rejection.
        other = persistence.create_speaker_profile("Alternatives Profil")
        persistence.save_speaker_embedding(other["profile_id"], [0.98, 0.1],
                                           model_name="test-embedding", quality=0.9)
        main.refresh_speaker_suggestions_for_session(job_id="job-speakers", session_id=session_id)
        alternatives = persistence.load_speaker_observations(session_id=session_id, status="suggested")
        assert [(a["local_speaker_id"], a["profile_id"]) for a in alternatives] == [
            ("SPEAKER_01", other["profile_id"])]
        assert client.post(url + "/manual", json={"local_speaker_id": "SPEAKER_01",
                           "profile_id": manual.json()["profile_id"]}).status_code == 200


def test_speaker_match_diagnostics_report_no_profile_and_below_threshold(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    monkeypatch.setenv("SPEAKER_EMBEDDING_MIN_SECONDS", "1.0")
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[0.0, 1.0],
        model_name="pyannote/embedding",
        quality=0.9,
    )
    client = TestClient(main.app)

    no_profile = client.get(
        f"/api/sessions/{session_id}/speaker-match-diagnostics"
    )
    assert no_profile.status_code == 200
    assert no_profile.json()[0]["reason_code"] == "no_profile_embedding"

    persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_speaker_embedding(
        "alice",
        [1.0, 0.0],
        model_name="pyannote/embedding",
        quality=0.9,
    )
    below_threshold = client.get(
        f"/api/sessions/{session_id}/speaker-match-diagnostics"
    )
    by_speaker = {item["local_speaker_id"]: item for item in below_threshold.json()}

    assert by_speaker["SPEAKER_00"]["reason_code"] == "below_threshold"
    assert by_speaker["SPEAKER_00"]["best_profile_id"] == "alice"
    assert by_speaker["SPEAKER_01"]["reason_code"] == "embedding_model_unavailable"


def test_speaker_match_diagnostics_report_insufficient_audio_when_model_is_loaded(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    monkeypatch.setenv("SPEAKER_EMBEDDING_MIN_SECONDS", "8.0")
    monkeypatch.setattr(
        main,
        "speaker_embedding_diagnostics",
        lambda session_id=None: main.SpeakerEmbeddingDiagnosticsResponse(
            enabled=True,
            loaded=True,
            model_name="test-embedding",
            profile_embedding_count=0,
        ),
    )
    client = TestClient(main.app)

    response = client.get(
        f"/api/sessions/{session_id}/speaker-match-diagnostics"
    )

    assert response.status_code == 200
    by_speaker = {item["local_speaker_id"]: item for item in response.json()}
    assert by_speaker["SPEAKER_00"]["reason_code"] == "insufficient_speaker_audio"
    assert by_speaker["SPEAKER_00"]["reason"] == "zu wenig qualifiziertes Sprecher-Audio"


def test_speaker_embedding_diagnostics_include_counts_and_session_quality(
    tmp_path, monkeypatch
):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    persistence.create_speaker_profile("Alice Global", profile_id="alice")
    persistence.save_speaker_embedding(
        "alice",
        [1.0, 0.0],
        model_name="test-embedding",
        quality=0.9,
    )
    persistence.save_job_speaker_embedding(
        job_id="job-speakers",
        local_speaker_id="SPEAKER_00",
        embedding=[1.0, 0.0],
        model_name="test-embedding",
        quality=0.8,
        quality_metadata={
            "total_seconds": 12.5,
            "selected_segment_count": 3,
            "candidate_segment_count": 4,
            "excluded_short_count": 1,
            "excluded_overlap_count": 0,
        },
    )
    monkeypatch.setattr(
        main.app.state,
        "models",
        type(
            "Models",
            (),
            {
                "speaker_embedding_inference": object(),
                "speaker_embedding_model_name": "test-embedding",
                "speaker_embedding_attempted_models": ("test-embedding",),
                "speaker_embedding_error": None,
            },
        )(),
        raising=False,
    )
    client = TestClient(main.app)

    response = client.get(
        f"/api/speaker-embeddings/diagnostics?session_id={session_id}"
    )

    assert response.status_code == 200
    body = response.json()
    assert body["enabled"] is True
    assert body["loaded"] is True
    assert body["model_name"] == "test-embedding"
    assert body["job_speaker_embedding_count"] == 1
    assert body["profile_embedding_count"] == 1
    assert body["profiles"] == [
        {
            "profile_id": "alice",
            "display_name": "Alice Global",
            "embedding_count": 1,
        }
    ]
    by_speaker = {item["local_speaker_id"]: item for item in body["local_speakers"]}
    assert by_speaker["SPEAKER_00"]["embedding_available"] is True
    assert by_speaker["SPEAKER_00"]["total_seconds"] == 12.5
    assert by_speaker["SPEAKER_01"]["embedding_available"] is False


def test_speaker_observation_errors_are_reported_cleanly(tmp_path, monkeypatch):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    archived = persistence.create_speaker_profile("Archiviert", profile_id="archived")
    persistence.archive_speaker_profile(archived["profile_id"])
    client = TestClient(main.app)

    assert client.get(
        "/api/sessions/unknown/speaker-observations"
    ).status_code == 404
    assert client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_00", "profile_id": "missing"},
    ).status_code == 404
    assert client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_99", "profile_id": archived["profile_id"]},
    ).status_code == 404
    assert client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={"local_speaker_id": "SPEAKER_00", "profile_id": archived["profile_id"]},
    ).status_code == 409
    assert client.post(
        f"/api/sessions/{session_id}/speaker-observations/manual",
        json={
            "local_speaker_id": "SPEAKER_00",
            "profile_id": archived["profile_id"],
            "display_name": "Zu viel",
        },
    ).status_code == 400


def test_reading_speaker_observations_does_not_create_profiles(tmp_path, monkeypatch):
    session_id = setup_speaker_session(tmp_path, monkeypatch)
    client = TestClient(main.app)

    response = client.get(f"/api/sessions/{session_id}/speaker-observations")

    assert response.status_code == 200
    assert response.json() == []
    assert client.get("/api/speaker-profiles").json() == []


@pytest.mark.parametrize("confirm", [False, True])
def test_profile_mapping_advances_revision_and_rejects_stale_client(tmp_path, monkeypatch, confirm):
    sid = setup_speaker_session(tmp_path, monkeypatch)
    client = TestClient(main.app)
    path = "/api/sessions/" + sid
    old = client.get(path).json()
    profile = persistence.create_speaker_profile("Test")
    suggested = persistence.save_speaker_observation(job_id="job-speakers", session_id=sid,
        local_speaker_id="SPEAKER_00", profile_id=profile["profile_id"], confidence=.9, status="suggested")
    url = path + "/speaker-observations/" + (f"{suggested['observation_id']}/confirm" if confirm else "manual")
    payload = dict(local_speaker_id="SPEAKER_00", profile_id=profile["profile_id"])
    assert client.post(url, json=dict(payload, revision=old["revision"]-1)).status_code == 409
    assert client.post(url, json=dict(payload, revision=old["revision"])).status_code == 200
    assert client.put(path, json=old).status_code == 409
    saved = client.get(path).json()
    assert saved["revision"] == old["revision"] + 1 and saved["speaker_names"]["SPEAKER_00"] == "Test"


@pytest.mark.parametrize("reason", ["missing", "foreign", "no-job", "rollback"])
def test_failed_manual_link_keeps_database_unchanged(tmp_path, monkeypatch, reason):
    sid = setup_speaker_session(tmp_path, monkeypatch)
    client = TestClient(main.app, raise_server_exceptions=False)
    payload = dict(local_speaker_id="SPEAKER_00", display_name="New")
    if reason == "missing":
        payload["observation_id"] = 99999
    elif reason == "foreign":
        persistence.save_session("foreign", {"job_id":"job-speakers"})
        payload["observation_id"] = persistence.save_speaker_observation(job_id="job-speakers",
            session_id="foreign", local_speaker_id="SPEAKER_00", status="suggested")["observation_id"]
    elif reason == "no-job":
        persistence.save_session(sid, {**persistence.load_session(sid), "job_id": None})
    else:
        def fail(**kwargs):
            raise OSError("disk")
        monkeypatch.setattr(main, "add_job_embedding_to_profile", fail)

    def totals():
        with persistence.connect() as db:
            return [db.execute("SELECT COUNT(*) FROM " + table).fetchone()[0] for table in
                    ("speaker_profiles", "speaker_observations", "speaker_embeddings", "job_speaker_embeddings")]
    before = totals()
    old = persistence.load_session(sid)
    response = client.post(f"/api/sessions/{sid}/speaker-observations/manual", json=payload)
    assert response.status_code == {"missing":404,"foreign":404,"no-job":409,"rollback":500}[reason]
    assert totals() == before and persistence.load_session(sid) == old


def test_manual_embedding_stays_local_to_requested_voice_until_last_reference(tmp_path, monkeypatch):
    from speaker_recognition import LocalSpeakerEmbedding
    sid = setup_speaker_session(tmp_path, monkeypatch)
    monkeypatch.setattr(main.app.state, "models", object(), raising=False)

    def extract(job, **kwargs):
        assert {line["speaker"] for line in job["transcript"]} == {"SPEAKER_00", "SPEAKER_01"}
        assert job["requested_speakers"] == {"SPEAKER_00"}
        return [LocalSpeakerEmbedding(f"SPEAKER_0{i}", [1,0], "test", .9) for i in [0,1]]
    monkeypatch.setattr(main, "extract_job_speaker_embeddings_from_transcript", extract)
    client = TestClient(main.app)
    response = client.post(f"/api/sessions/{sid}/speaker-observations/manual",
                           json=dict(local_speaker_id="SPEAKER_00", display_name="New"))
    assert response.status_code == 200
    assert [v["local_speaker_id"] for v in persistence.load_job_speaker_embeddings("job-speakers")] == ["SPEAKER_00"]
    assert len(persistence.load_speaker_embeddings(response.json()["profile_id"])) == 1
    persistence.save_session("copy", {"job_id":"job-speakers"})
    assert client.delete("/api/sessions/" + sid).status_code == 200
    assert persistence.load_job_speaker_embeddings("job-speakers")
    assert client.delete("/api/sessions/copy").status_code == 200
    assert not persistence.load_job_speaker_embeddings("job-speakers")
