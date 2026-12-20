"""Resume import security and owner-scoped persistence tests."""
from io import BytesIO
from types import SimpleNamespace
import zipfile

import pytest
from docx import Document
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen import canvas
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session

from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models import ResumeDocument, User
from app.routers import data as data_router
from app.services.resume_import_service import MAX_FILE_BYTES


def pdf_bytes(text: str) -> bytes:
    stream = BytesIO()
    page = canvas.Canvas(stream)
    lines = text.splitlines()
    for index, line in enumerate(lines):
        page.drawString(40, 800 - index * 18, line)
    if not lines:
        page.showPage()
    page.save()
    return stream.getvalue()


def docx_bytes(text: str) -> bytes:
    document = Document()
    for line in text.splitlines():
        document.add_paragraph(line)
    stream = BytesIO()
    document.save(stream)
    return stream.getvalue()


def docx_bytes_at_size(text: str, size: int) -> bytes:
    stream = BytesIO(docx_bytes(text))
    base_size = len(stream.getvalue())
    padding_name = "careeros-padding.bin"
    padding_overhead = 30 + len(padding_name.encode()) + 46 + len(padding_name.encode())
    with zipfile.ZipFile(stream, "a", compression=zipfile.ZIP_STORED) as archive:
        archive.writestr(padding_name, b"x" * (size - base_size - padding_overhead))
    result = stream.getvalue()
    assert len(result) == size
    return result


@pytest.fixture
def ctx(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'resume-import.sqlite'}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine, tables=[User.__table__, ResumeDocument.__table__])
    with Session(engine, expire_on_commit=False) as db:
        owner = User(email="owner@example.com", password_hash="test-hash")
        db.add(owner)
        db.commit()
        app = FastAPI()
        app.include_router(data_router.router, prefix="/api/v1")

        def db_dependency():
            with Session(engine, expire_on_commit=False) as request_db:
                yield request_db

        app.dependency_overrides[get_db] = db_dependency
        current_user = SimpleNamespace(id=owner.id)
        app.dependency_overrides[get_current_user] = lambda: current_user
        with TestClient(app) as client:
            yield SimpleNamespace(client=client, current_user=current_user, owner=owner, engine=engine)
    engine.dispose()


def test_text_pdf_extracts_resume_fields_and_retains_source(ctx):
    source = """Asha Nair
Backend Engineer
asha@example.test | +91 98765 43210 | https://github.com/asha
SUMMARY
Backend engineer focused on reliable APIs.
SKILLS
Python, FastAPI, PostgreSQL
EDUCATION
B.Tech | Example University
EXPERIENCE
Software Engineer | Example Labs | 2022-01 - Present
- Built reliable APIs used by customers.
PROJECTS
Job Tracker
- Added saved search and reminder features.
"""
    response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("resume.pdf", pdf_bytes(source), "application/pdf")})
    assert response.status_code == 200
    payload = response.json()
    assert payload["data"]["personal"]["name"] == "Asha Nair"
    assert payload["data"]["personal"]["email"] == "asha@example.test"
    assert payload["data"]["skills"][0]["skills"] == ["Python", "FastAPI", "PostgreSQL"]
    assert payload["data"]["experience"][0]["title"] == "Software Engineer"
    assert payload["data"]["experience"][0]["bullets"] == ["Built reliable APIs used by customers."]
    assert payload["data"]["projects"][0]["name"] == "Job Tracker"
    assert payload["data"]["projects"][0]["bullets"] == ["Added saved search and reminder features."]
    assert payload["unmapped_content"].startswith("Asha Nair")


def test_docx_extracts_content_without_external_upload_storage(ctx):
    response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("resume.docx", docx_bytes("Mira Shah\nSkills\nTypeScript, React"), "application/octet-stream")})
    assert response.status_code == 200
    assert response.json()["data"]["personal"]["name"] == "Mira Shah"
    assert response.json()["data"]["skills"][0]["skills"] == ["TypeScript", "React"]


@pytest.mark.parametrize(("filename", "contents", "message"), [
    ("resume.txt", b"not a resume", "Choose a PDF or DOCX file."),
    ("resume.pdf", b"not a pdf", "This file is not a valid PDF document."),
    ("resume.docx", b"PK\x03\x04broken", "This DOCX is damaged or cannot be read. Try exporting it again."),
])
def test_unsupported_and_corrupt_documents_are_rejected(ctx, filename, contents, message):
    response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": (filename, contents, "application/octet-stream")})
    assert response.status_code == 422
    assert message in response.text


@pytest.mark.parametrize(("filename", "payload"), [
    ("resume.pdf", lambda: pdf_bytes("Asha Example\nSoftware Engineer")),
    ("resume.docx", lambda: docx_bytes_at_size("Asha Example\nSoftware Engineer", MAX_FILE_BYTES)),
])
def test_document_at_exact_3_mib_limit_is_accepted(ctx, filename, payload):
    contents = payload()
    assert len(contents) <= MAX_FILE_BYTES
    if filename.endswith(".pdf"):
        contents += b" " * (MAX_FILE_BYTES - len(contents))
    response = ctx.client.post(
        "/api/v1/data/resumes/import/parse",
        files={"upload": (filename, contents, "application/octet-stream")},
    )
    assert response.status_code == 200


@pytest.mark.parametrize("filename", ["resume.pdf", "resume.docx"])
def test_oversized_document_is_rejected_before_extraction(ctx, monkeypatch, filename):
    async def fail_if_extracted(*_args, **_kwargs):
        raise AssertionError("oversized document must be rejected before extraction")

    monkeypatch.setattr(data_router, "parse_resume", fail_if_extracted)
    response = ctx.client.post(
        "/api/v1/data/resumes/import/parse",
        files={"upload": (filename, b"x" * (MAX_FILE_BYTES + 1), "application/octet-stream")},
    )
    assert response.status_code == 413
    assert "3 MB limit" in response.text


def test_import_rate_limit_is_technical_and_per_authenticated_user(ctx):
    for _ in range(6):
        response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("resume.txt", b"text", "text/plain")})
        assert response.status_code == 422
    limited = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("resume.txt", b"text", "text/plain")})
    assert limited.status_code == 429


def test_scanned_pdf_with_no_text_gets_actionable_message(ctx):
    response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("scan.pdf", pdf_bytes(""), "application/pdf")})
    assert response.status_code == 422
    assert "OCR is not available" in response.text


def test_encrypted_pdf_is_rejected(ctx):
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("secret")
    stream = BytesIO()
    writer.write(stream)
    response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("locked.pdf", stream.getvalue(), "application/pdf")})
    assert response.status_code == 422
    assert "encrypted" in response.text.lower()


def test_docx_zip_bomb_ratio_is_rejected(ctx):
    source = BytesIO(docx_bytes("Asha Nair"))
    packed = BytesIO()
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(packed, "w", compression=zipfile.ZIP_DEFLATED) as output:
        for item in original.infolist():
            output.writestr(item.filename, original.read(item.filename))
        output.writestr("word/media/oversized.bin", b"0" * (2 * 1024 * 1024))
    response = ctx.client.post("/api/v1/data/resumes/import/parse", files={"upload": ("resume.docx", packed.getvalue(), "application/octet-stream")})
    assert response.status_code == 422
    assert "compression ratio" in response.text.lower()


def test_save_waits_for_confirmation_and_retries_are_idempotent_and_owner_scoped(ctx):
    request_id = "3951bb9a-a410-42cb-8c2e-2054a0e2cbb4"
    data = {"personal": {"name": "Asha"}, "summary": "Original imported text", "imported_unmapped": "Original imported text"}
    with Session(ctx.engine) as db:
        assert db.scalar(select(ResumeDocument.id)) is None
    body = {"id": request_id, "target_role": "Backend Engineer", "data": data}
    existing = ctx.client.post("/api/v1/data/resumes", json={"rows": [{"title": "Backend Engineer Resume", "target_role": "Backend Engineer"}]})
    assert existing.status_code == 201
    first = ctx.client.post("/api/v1/data/resumes/import/save", json=body)
    second = ctx.client.post("/api/v1/data/resumes/import/save", json=body)
    assert first.status_code == second.status_code == 201
    assert first.json()[0]["id"] == second.json()[0]["id"] == request_id
    assert first.json()[0]["title"] == "Backend Engineer Resume (2)"
    with Session(ctx.engine) as db:
        other = User(email="other@example.test", password_hash="test-hash")
        db.add(other)
        db.commit()
        other_id = other.id
    ctx.current_user.id = other_id
    cross_owner_retry = ctx.client.post("/api/v1/data/resumes/import/save", json=body)
    assert cross_owner_retry.status_code == 409
    with Session(ctx.engine) as db:
        rows = db.scalars(select(ResumeDocument)).all()
        assert len(rows) == 2
        imported = next(row for row in rows if row.id == request_id)
        assert imported.data["imported_unmapped"] == "Original imported text"


def test_import_parse_requires_authentication(tmp_path):
    app = FastAPI()
    app.include_router(data_router.router, prefix="/api/v1")
    with TestClient(app) as client:
        response = client.post("/api/v1/data/resumes/import/parse", files={"upload": ("resume.pdf", pdf_bytes("Asha"), "application/pdf")})
    assert response.status_code == 401
