"""Bounded, local text extraction and conservative resume field mapping."""

from __future__ import annotations

import asyncio
import io
import re
import threading
import zipfile
from dataclasses import dataclass
from xml.etree import ElementTree

from docx import Document
from pypdf import PdfReader

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_TEXT_CHARS = 100_000
MAX_PDF_PAGES = 30
MAX_DOCX_ENTRIES = 500
MAX_DOCX_UNCOMPRESSED = 25 * 1024 * 1024
MAX_DOCX_ENTRY = 8 * 1024 * 1024
MAX_PARSE_SECONDS = 10
_parse_slots = threading.BoundedSemaphore(2)


class ResumeImportError(ValueError):
    """An expected validation/extraction failure safe to show to the user."""


@dataclass
class ParsedResume:
    data: dict
    warnings: list[str]
    unmapped_content: str


def _read_pdf(payload: bytes) -> str:
    if not payload.startswith(b"%PDF-"):
        raise ResumeImportError("This file is not a valid PDF document.")
    try:
        reader = PdfReader(io.BytesIO(payload), strict=True)
        if reader.is_encrypted:
            raise ResumeImportError("This PDF is encrypted. Upload an unencrypted copy.")
        if not 1 <= len(reader.pages) <= MAX_PDF_PAGES:
            raise ResumeImportError("This PDF must contain between 1 and 30 pages.")
        pieces: list[str] = []
        total = 0
        for page in reader.pages:
            text = page.extract_text() or ""
            total += len(text)
            if total > MAX_TEXT_CHARS:
                raise ResumeImportError("This document contains too much text to import safely.")
            pieces.append(text)
        return "\n".join(pieces)
    except ResumeImportError:
        raise
    except Exception as exc:
        raise ResumeImportError("This PDF is damaged or cannot be read. Try exporting it again.") from exc


def _validate_docx_zip(payload: bytes) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            items = archive.infolist()
            names = {item.filename for item in items}
            if len(items) > MAX_DOCX_ENTRIES or "[Content_Types].xml" not in names or "word/document.xml" not in names:
                raise ResumeImportError("This DOCX document has an unsupported or invalid structure.")
            total = 0
            for item in items:
                normalized = item.filename.replace("\\", "/").lower()
                if item.flag_bits & 1:
                    raise ResumeImportError("Encrypted DOCX files are not supported.")
                if normalized.startswith("/") or "../" in normalized or "..\\" in normalized:
                    raise ResumeImportError("This DOCX document has an invalid structure.")
                if any(token in normalized for token in ("/embeddings/", "vbaproject", "/activex/", "/oleobject")):
                    raise ResumeImportError("DOCX files with embedded content or macros are not supported.")
                if item.file_size > MAX_DOCX_ENTRY:
                    raise ResumeImportError("This DOCX document contains an oversized embedded item.")
                total += item.file_size
                if total > MAX_DOCX_UNCOMPRESSED:
                    raise ResumeImportError("This DOCX document expands beyond the supported size.")
                if item.file_size > 1024 * 1024 and item.compress_size and item.file_size / item.compress_size > 100:
                    raise ResumeImportError("This DOCX document uses an unsupported compression ratio.")
            for item in items:
                if item.filename.endswith(".rels"):
                    rels = ElementTree.fromstring(archive.read(item))
                    if any(rel.attrib.get("TargetMode", "").lower() == "external" for rel in rels):
                        raise ResumeImportError("DOCX files with external references are not supported.")
    except ResumeImportError:
        raise
    except Exception as exc:
        raise ResumeImportError("This DOCX is damaged or cannot be read. Try exporting it again.") from exc


def _read_docx(payload: bytes) -> str:
    if not payload.startswith(b"PK\x03\x04"):
        raise ResumeImportError("This file is not a valid DOCX document.")
    _validate_docx_zip(payload)
    try:
        document = Document(io.BytesIO(payload))
        pieces = [paragraph.text for paragraph in document.paragraphs]
        for table in document.tables:
            for row in table.rows:
                pieces.append(" | ".join(cell.text for cell in row.cells))
        text = "\n".join(pieces)
        if len(text) > MAX_TEXT_CHARS:
            raise ResumeImportError("This document contains too much text to import safely.")
        return text
    except ResumeImportError:
        raise
    except Exception as exc:
        raise ResumeImportError("This DOCX is damaged or cannot be read. Try exporting it again.") from exc


def extract_text(payload: bytes, filename: str) -> str:
    if not payload:
        raise ResumeImportError("Choose a PDF or DOCX file to import.")
    if len(payload) > MAX_FILE_BYTES:
        raise ResumeImportError("The file is larger than the 5 MB limit.")
    suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if suffix not in {"pdf", "docx"}:
        raise ResumeImportError("Choose a PDF or DOCX file.")
    if not _parse_slots.acquire(blocking=False):
        raise ResumeImportError("Resume import is busy. Please try again shortly.")

    def parse() -> str:
        try:
            return _read_pdf(payload) if suffix == "pdf" else _read_docx(payload)
        finally:
            _parse_slots.release()

    try:
        text = asyncio.run(asyncio.wait_for(asyncio.to_thread(parse), timeout=MAX_PARSE_SECONDS))
    except asyncio.TimeoutError as exc:
        raise ResumeImportError("Document processing took too long. Try a simpler or smaller file.") from exc
    if not text.strip():
        if suffix == "pdf":
            raise ResumeImportError("This PDF has no extractable text. Upload a text-based PDF or DOCX; OCR is not available.")
        raise ResumeImportError("No readable text was found in this DOCX.")
    return text[:MAX_TEXT_CHARS]


_HEADINGS = {
    "summary": {"summary", "professional summary", "profile", "about me", "objective", "career objective"},
    "experience": {"experience", "work experience", "employment", "professional experience", "internships", "internship experience"},
    "education": {"education", "academic background", "qualifications"},
    "skills": {"skills", "technical skills", "core skills", "technologies", "technical expertise"},
    "projects": {"projects", "personal projects", "academic projects", "selected projects"},
    "certifications": {"certifications", "certificates", "licenses & certifications", "licenses and certifications"},
    "achievements": {"achievements", "awards", "honors", "accomplishments"},
}
_EMAIL = re.compile(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b")
_PHONE = re.compile(r"(?<!\w)(?:\+?\d[\d ()-]{7,}\d)(?!\w)")
_URL = re.compile(r"(?i)\b(?:https?://|www\.)[^\s<>]+")
_DATE_RANGE = re.compile(r"(?i)(\b(?:19|20)\d{2}(?:[-/](?:0?[1-9]|1[0-2]))?\b)\s*(?:–|-|to)\s*(present|current|\b(?:19|20)\d{2}(?:[-/](?:0?[1-9]|1[0-2]))?\b)")


def _clean_line(line: str) -> str:
    return re.sub(r"^\s*(?:[•●▪◦*-]|\d+[.)])\s*", "", line).strip()


def _is_bullet(line: str) -> bool:
    return bool(re.match(r"^\s*(?:[•●▪◦*-]|\d+[.)])\s+", line))


def _month(value: str) -> str:
    value = value.replace("/", "-")
    if re.fullmatch(r"\d{4}-\d{1,2}", value):
        year, month = value.split("-")
        return f"{year}-{int(month):02d}"
    return value if re.fullmatch(r"\d{4}", value) else ""


def map_resume(text: str) -> ParsedResume:
    """Map recognizable sections only; keep uncertain blocks for user review."""
    def empty_resume_data() -> dict:
        return {
            "personal": {"name": "", "title": "", "email": "", "phone": "", "location": "", "linkedin": "", "github": "", "portfolio": ""},
            "summary": "", "experience": [], "projects": [], "skills": [], "education": [],
            "certifications": [], "achievements": [],
            "order": ["summary", "experience", "projects", "skills", "education", "certifications", "achievements"],
            "hidden": ["certifications", "achievements"],
        }

    lines = [line.strip() for line in text.replace("\r", "\n").split("\n") if line.strip()]
    sections: dict[str, list[str]] = {key: [] for key in _HEADINGS}
    section: str | None = None
    body: list[str] = []
    for line in lines:
        key = next((key for key, labels in _HEADINGS.items() if re.sub(r"[:\s]+$", "", line).lower() in labels), None)
        if key:
            section = key
            continue
        (sections[section] if section else body).append(line)

    data = empty_resume_data()
    flat = "\n".join(body)
    name_line = next((line for line in body[:5] if not _EMAIL.search(line) and not _URL.search(line) and not _PHONE.search(line) and len(line) < 100), "")
    data["personal"]["name"] = _clean_line(name_line)
    remaining_body = [line for line in body if line != name_line]
    if remaining_body and len(remaining_body[0]) < 100 and not _EMAIL.search(remaining_body[0]):
        data["personal"]["title"] = _clean_line(remaining_body[0])
    match = _EMAIL.search(flat)
    if match:
        data["personal"]["email"] = match.group(0)
    match = _PHONE.search(flat)
    if match:
        data["personal"]["phone"] = match.group(0).strip()
    urls = [url.rstrip(".,;)") for url in _URL.findall(flat)]
    for url in urls:
        lowered = url.lower()
        if "linkedin.com" in lowered and not data["personal"]["linkedin"]:
            data["personal"]["linkedin"] = url if url.startswith("http") else f"https://{url}"
        elif "github.com" in lowered and not data["personal"]["github"]:
            data["personal"]["github"] = url if url.startswith("http") else f"https://{url}"
        elif not data["personal"]["portfolio"]:
            data["personal"]["portfolio"] = url if url.startswith("http") else f"https://{url}"

    data["summary"] = "\n".join(sections["summary"]).strip()
    warnings: list[str] = []
    warnings.append("Please review dates, locations, employer names, and section placement before saving; these details are not always reliably extracted.")
    mapped_skills: list[str] = []
    for raw in sections["skills"]:
        skills = [skill.strip() for skill in re.split(r"[,;|•]", _clean_line(raw)) if skill.strip()]
        mapped_skills.extend(skills)
    if mapped_skills:
        data["skills"] = [{"id": "skills-1", "category": "Skills", "skills": mapped_skills}]

    for raw in sections["education"]:
        line = _clean_line(raw)
        if not line:
            continue
        institution = next((part.strip() for part in re.split(r"\s+[|,]\s+", line) if re.search(r"(?i)university|college|institute|school", part)), "")
        degree = line.replace(institution, "").strip(" ,|-") if institution else line
        data["education"].append({"id": f"edu-{len(data['education']) + 1}", "degree": degree, "institution": institution, "field": "", "start": "", "end": "", "grade": ""})

    for raw in sections["experience"]:
        line = _clean_line(raw)
        if not line:
            continue
        if _is_bullet(raw) and data["experience"]:
            data["experience"][-1]["bullets"].append(line)
            continue
        dates = _DATE_RANGE.search(line)
        start = _month(dates.group(1)) if dates else ""
        end_raw = dates.group(2) if dates else ""
        current = end_raw.lower() in {"present", "current"}
        end = "" if current else _month(end_raw)
        title_company = _DATE_RANGE.sub("", line).strip(" ,|–-")
        parts = [part.strip() for part in re.split(r"\s+[|@]\s+", title_company) if part.strip()]
        data["experience"].append({"id": f"exp-{len(data['experience']) + 1}", "title": parts[0] if parts else "", "company": parts[1] if len(parts) > 1 else "", "type": "Internship" if "intern" in title_company.lower() else "", "start": start, "end": end, "current": current, "location": "", "bullets": [], "achievements": []})

    for raw in sections["projects"]:
        line = _clean_line(raw)
        if line and _is_bullet(raw) and data["projects"]:
            data["projects"][-1]["bullets"].append(line)
        elif line:
            data["projects"].append({"id": f"project-{len(data['projects']) + 1}", "name": line, "description": "", "tech": "", "repo": "", "demo": "", "bullets": []})
    for raw in sections["certifications"]:
        line = _clean_line(raw)
        if line:
            data["certifications"].append({"id": f"cert-{len(data['certifications']) + 1}", "name": line, "issuer": "", "date": "", "url": ""})
    for raw in sections["achievements"]:
        line = _clean_line(raw)
        if line:
            data["achievements"].append({"id": f"achievement-{len(data['achievements']) + 1}", "title": line, "issuer": "", "date": "", "description": ""})

    if not data["personal"]["name"]:
        warnings.append("Name could not be identified reliably.")
    if not data["personal"]["title"]:
        warnings.append("Professional title could not be identified reliably.")
    for key, label in (("experience", "work experience"), ("education", "education"), ("projects", "projects"), ("skills", "skills")):
        if not data[key]:
            warnings.append(f"No {label} section was identified. Review and add it if needed.")
    # Keep the complete local extraction as editable source text so content that did not
    # fit the conservative mapper remains available after review and save.
    unmapped = text[:MAX_TEXT_CHARS].strip()
    data["imported_unmapped"] = unmapped
    return ParsedResume(data=data, warnings=warnings, unmapped_content=unmapped)


async def parse_resume(payload: bytes, filename: str) -> ParsedResume:
    text = await asyncio.to_thread(extract_text, payload, filename)
    return map_resume(text)
