import json
from typing import Optional

from app.adapters.llm.base import LLMProvider
from app.services.resume_service import compute_ats_score, extract_skills


class StubJsonLLMProvider(LLMProvider):
    """Deterministic stub LLM returning configured JSON payloads."""

    def __init__(self, payload: dict | str):
        self.payload = payload

    async def generate(self, prompt: str, *, system: Optional[str] = None) -> str:
        if isinstance(self.payload, str):
            return self.payload
        return json.dumps(self.payload)


def test_health_endpoint(client):
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "careeros-ai-service"
    assert body["llm_provider"] == "mock"
    assert body["vector_store"] == "mock"


def test_resume_parse_extracts_skills_and_scores_reliably(client):
    rich_resume = """
    Jane Doe
    jane.doe@example.com | +1 555-234-5678 | linkedin.com/in/janedoe | github.com/janedoe

    Summary
    Full Stack Software Engineer experienced with Python, TypeScript, React, Docker, Kubernetes, PostgreSQL, and CI/CD.

    Experience
    - Built microservices in Python and FastAPI serving 50000 users with 40% lower latency.
    - Automated GitHub Actions pipelines and Docker deployments across AWS in 2024.
    - Led 4 engineers and delivered REST APIs integrated with PostgreSQL and Redis.

    Projects
    - CareerOS Platform: Engineered Next.js, Node.js, and FastAPI services with unit testing.

    Education
    Master of Computer Applications, 2025

    Skills
    Python, TypeScript, React, Next.js, FastAPI, Node.js, Docker, Git, GitHub Actions, SQL, PostgreSQL, CI/CD, Linux
    """

    res = client.post("/resume/parse", json={"resume_text": rich_resume})
    assert res.status_code == 200
    body = res.json()
    assert 0 <= body["ats_score"] <= 100
    assert body["ats_score"] >= 50
    assert "python" in body["skills"]
    assert "docker" in body["skills"]
    assert "ats_breakdown" in body
    assert body["raw_json"]["ats_score"] == body["ats_score"]
    assert body["feedback"].startswith("[mock-llm response]")


def test_resume_skill_extraction_word_boundaries():
    skills = extract_skills("Experienced in Go and R programming, plus Docker and Git.")
    assert "go" in skills
    assert "r" in skills
    assert "docker" in skills
    assert "git" in skills
    # Ensure partial word does not match short skill "r" or "go" falsely
    false_skills = extract_skills("Strong verbal communication skills")
    assert "r" not in false_skills
    assert "go" not in false_skills


def test_ats_score_orders_rich_above_minimal():
    minimal = "Looking for a job."
    minimal_score, _ = compute_ats_score(minimal, extract_skills(minimal))

    strong = (
        "dev@example.com | +91 9876543210 | linkedin.com/in/dev\n"
        "Summary Experience Education Skills Projects Achievements\n"
        "- Built Docker and Python APIs reducing latency by 35% in 2025.\n"
        "- Automated CI/CD pipelines across 12 services and 4 servers.\n"
        "- Led migration to PostgreSQL and Kubernetes.\n"
    )
    strong_score, _ = compute_ats_score(strong, extract_skills(strong))
    assert strong_score > minimal_score


def test_mentor_chat_stores_and_recalls_memory(client):
    first = client.post(
        "/mentor/message",
        json={
            "profile_id": "student-ci-1",
            "message": "How should I learn Docker and Kubernetes?",
            "career_context": {
                "targetRole": "DevOps Engineer",
                "detectedSkills": ["python", "git"],
                "missingSkills": ["docker", "kubernetes"],
                "readinessScore": 65,
            },
        },
    )
    assert first.status_code == 200
    assert first.json()["reply"].startswith("[mock-llm response]")

    second = client.post(
        "/mentor/message",
        json={
            "profile_id": "student-ci-1",
            "message": "Tell me more about Docker",
        },
    )
    assert second.status_code == 200
    recalled = second.json()["retrieved_context"]
    assert len(recalled) >= 1
    assert "Docker" in recalled[0]


def test_skill_gap_and_study_material(client, monkeypatch):
    skill_gap_payload = {
        "targetRole": "DevOps Engineer",
        "readinessScore": 55,
        "detectedSkills": ["git", "linux"],
        "matchedSkills": ["git", "linux"],
        "transferableSkills": [],
        "missingSkills": [
            {"name": "Docker", "priority": "critical", "category": "Infrastructure"},
            {"name": "Kubernetes", "priority": "high", "category": "Orchestration"},
        ],
        "categories": [{"name": "Infrastructure", "matched": 1, "required": 3, "percentage": 33}],
        "prioritySkills": ["Docker", "Kubernetes"],
        "roadmap": [
            {
                "title": "Container Foundations",
                "subtasks": [
                    {
                        "title": "Learn Docker",
                        "description": "Write multi-stage Dockerfiles",
                        "estimatedTime": "1 week",
                        "skills": ["Docker"],
                        "resources": ["https://docs.docker.com/"],
                    }
                ],
            }
        ],
        "insight": "Focus on containerization first.",
    }
    monkeypatch.setattr(
        "app.services.skill_gap_service.get_llm_provider",
        lambda: StubJsonLLMProvider(skill_gap_payload),
    )

    res = client.post(
        "/skill-gap/analyze",
        json={
            "profile_id": "student-ci-1",
            "current_skills": ["git", "linux"],
            "target_role": "DevOps Engineer",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["missing_skills"] == ["Docker", "Kubernetes"]
    assert len(json.loads(body["roadmap"])) == 1

    study_payload = {
        "title": "Docker Multi-Stage Builds",
        "estimatedStudyTime": "45 minutes",
        "overview": "Build smaller and safer production images.",
        "concepts": [{"title": "Layer caching", "explanation": "Order instructions carefully."}],
        "example": "FROM node:20-slim AS builder",
        "practiceTask": "Containerize a REST API.",
    }
    monkeypatch.setattr(
        "app.services.skill_gap_service.get_llm_provider",
        lambda: StubJsonLLMProvider(study_payload),
    )

    study_res = client.post(
        "/skill-gap/study-material",
        json={
            "target_role": "DevOps Engineer",
            "phase_title": "Container Foundations",
            "milestone_title": "Learn Docker",
            "milestone_description": "Write multi-stage Dockerfiles",
            "skills": ["Docker"],
        },
    )
    assert study_res.status_code == 200
    assert study_res.json()["material"]["title"] == "Docker Multi-Stage Builds"


def test_skill_gap_invalid_llm_output_returns_502(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.skill_gap_service.get_llm_provider",
        lambda: StubJsonLLMProvider("not-valid-json"),
    )
    res = client.post(
        "/skill-gap/analyze",
        json={"profile_id": "p1", "current_skills": ["git"], "target_role": "DevOps Engineer"},
    )
    assert res.status_code == 502


def test_mock_interview_portfolio_and_daily_challenge(client, monkeypatch):
    monkeypatch.setattr(
        "app.services.mock_interview_service.get_llm_provider",
        lambda: StubJsonLLMProvider({"questions": ["Explain multi-stage Docker builds."]}),
    )
    gen_res = client.post("/mock-interview/generate", json={"target_role": "DevOps Engineer"})
    assert gen_res.status_code == 200
    assert len(gen_res.json()["questions"]) == 1

    monkeypatch.setattr(
        "app.services.mock_interview_service.get_llm_provider",
        lambda: StubJsonLLMProvider({
            "score": 120,  # should clamp to 100
            "confidence_score": 88,
            "communication_feedback": "Clear structure.",
            "feedback": "Strong technical depth.",
        }),
    )
    eval_res = client.post(
        "/mock-interview/evaluate",
        json={
            "target_role": "DevOps Engineer",
            "qa_pairs": [{"question": "Q1", "answer": "A1"}],
        },
    )
    assert eval_res.status_code == 200
    assert eval_res.json()["score"] == 100

    monkeypatch.setattr(
        "app.services.portfolio_service.get_llm_provider",
        lambda: StubJsonLLMProvider({
            "score": 82,
            "strengths": ["Clean CI/CD repos"],
            "weaknesses": ["Missing tests"],
            "suggestions": ["Add GitHub Actions"],
        }),
    )
    port_res = client.post(
        "/portfolio/analyze",
        json={"github_username": "octocat", "repos": [{"name": "careeros", "language": "TypeScript", "stargazers_count": 5}]},
    )
    assert port_res.status_code == 200
    assert port_res.json()["score"] == 82

    monkeypatch.setattr(
        "app.services.challenge_service.get_llm_provider",
        lambda: StubJsonLLMProvider({
            "questions": [
                {
                    "question": "Which command deploys Prisma migrations in CI?",
                    "options": ["migrate dev", "migrate deploy", "db seed", "init"],
                    "correct_answer_index": 1,
                    "explanation": "migrate deploy applies pending migrations non-interactively.",
                }
            ]
        }),
    )
    ch_res = client.post(
        "/daily-challenge/generate",
        json={"target_role": "DevOps Engineer", "focus_skills": ["CI/CD"]},
    )
    assert ch_res.status_code == 200
    assert len(ch_res.json()["questions"]) == 1
