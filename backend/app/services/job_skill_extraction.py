"""Extract job skill requirements from employer-provided descriptions.

This is intentionally deterministic and dependency-free. It only returns known
skills that appear in requirements-like language or sections; job titles are
never used to invent requirements.
"""
from __future__ import annotations

import re
import hashlib
from dataclasses import dataclass
from functools import lru_cache


@dataclass(frozen=True)
class SkillDefinition:
    name: str
    category: str
    aliases: tuple[str, ...] = ()


@dataclass(frozen=True)
class JobRequirement:
    skill: str
    level: int | None
    importance: str


SKILLS = (
    SkillDefinition("JavaScript", "Languages", ("JS", "ECMAScript")),
    SkillDefinition("TypeScript", "Languages", ("TS",)),
    SkillDefinition("Python", "Languages"), SkillDefinition("Java", "Languages"),
    SkillDefinition("Golang", "Languages", ("Go language",)), SkillDefinition("Rust", "Languages"),
    SkillDefinition("C++", "Languages"),
    SkillDefinition("C#", "Languages"), SkillDefinition("Ruby", "Languages"),
    SkillDefinition("PHP", "Languages"), SkillDefinition("Kotlin", "Languages"),
    SkillDefinition("Swift", "Languages"), SkillDefinition("Scala", "Languages"),
    SkillDefinition("R", "Languages"), SkillDefinition("SQL", "Databases"),
    SkillDefinition("React", "Frameworks", ("React.js", "ReactJS")),
    SkillDefinition("Angular", "Frameworks", ("AngularJS",)), SkillDefinition("Vue.js", "Frameworks", ("Vue", "VueJS")),
    SkillDefinition("Svelte", "Frameworks"), SkillDefinition("Next.js", "Frameworks", ("NextJS",)),
    SkillDefinition("Node.js", "Frameworks", ("Node", "NodeJS")), SkillDefinition("Express.js", "Frameworks", ("Express",)),
    SkillDefinition("NestJS", "Frameworks", ("Nest.js",)), SkillDefinition("FastAPI", "Frameworks"),
    SkillDefinition("Django", "Frameworks"), SkillDefinition("Flask", "Frameworks"),
    SkillDefinition("Spring Boot", "Frameworks"), SkillDefinition(".NET", "Frameworks", ("ASP.NET", "Dotnet")),
    SkillDefinition("Ruby on Rails", "Frameworks", ("Rails",)), SkillDefinition("Laravel", "Frameworks"),
    SkillDefinition("React Native", "Frameworks"), SkillDefinition("Flutter", "Frameworks"),
    SkillDefinition("PostgreSQL", "Databases", ("Postgres",)), SkillDefinition("MySQL", "Databases"),
    SkillDefinition("SQLite", "Databases"), SkillDefinition("MongoDB", "Databases"),
    SkillDefinition("Redis", "Databases"), SkillDefinition("Elasticsearch", "Databases", ("ElasticSearch",)),
    SkillDefinition("DynamoDB", "Databases"), SkillDefinition("Oracle Database", "Databases", ("Oracle DB",)),
    SkillDefinition("GraphQL", "APIs and Architecture"), SkillDefinition("REST APIs", "APIs and Architecture", ("RESTful APIs", "REST API")),
    SkillDefinition("Microservices", "APIs and Architecture"), SkillDefinition("System Design", "APIs and Architecture"),
    SkillDefinition("Distributed Systems", "APIs and Architecture"),
    SkillDefinition("Docker", "Cloud and DevOps"), SkillDefinition("Kubernetes", "Cloud and DevOps", ("K8s",)),
    SkillDefinition("AWS", "Cloud and DevOps", ("Amazon Web Services",)),
    SkillDefinition("Microsoft Azure", "Cloud and DevOps", ("Azure",)),
    SkillDefinition("Google Cloud", "Cloud and DevOps", ("GCP", "Google Cloud Platform")),
    SkillDefinition("Terraform", "Cloud and DevOps"), SkillDefinition("CI/CD", "Cloud and DevOps", ("continuous integration", "continuous delivery")),
    SkillDefinition("Git", "Developer Tools"), SkillDefinition("GitHub Actions", "Developer Tools"),
    SkillDefinition("Jenkins", "Developer Tools"), SkillDefinition("Linux", "Developer Tools"),
    SkillDefinition("Apache Kafka", "Data and Messaging", ("Kafka",)), SkillDefinition("Apache Spark", "Data and Messaging", ("Spark",)),
    SkillDefinition("Airflow", "Data and Messaging", ("Apache Airflow",)),
    SkillDefinition("Automated Testing", "Quality", ("unit testing", "integration testing", "test automation")),
    SkillDefinition("Accessibility", "Quality", ("accessibility", "a11y")),
    SkillDefinition("Data Structures", "Computer Science"), SkillDefinition("Algorithms", "Computer Science"),
    SkillDefinition("Machine Learning", "Data and AI", ("ML",)), SkillDefinition("Deep Learning", "Data and AI"),
    SkillDefinition("Natural Language Processing", "Data and AI", ("NLP",)),
    SkillDefinition("Data Analysis", "Data and AI"), SkillDefinition("Data Visualization", "Data and AI"),
    SkillDefinition("Product Management", "Product"), SkillDefinition("Technical Writing", "Supporting Skills"),
    SkillDefinition("Communication", "Supporting Skills"),
)

_REQUIRED_HEADING = re.compile(r"\b(requirements?|minimum qualifications?|qualifications?|what you bring|what we're looking for|your background|you have|must[- ]haves?)\b", re.I)
_PREFERRED_HEADING = re.compile(r"\b(preferred qualifications?|preferred skills?|nice to have|bonus|good to have)\b", re.I)
_NON_REQUIREMENT_HEADING = re.compile(r"^(about\b|our (?:mission|company|values|culture|benefits)\b|who we are\b)|\b(about us|about the company|benefits|what we offer|equal opportunity|how to apply|what you'll do|what you will do|responsibilities|the role)\b", re.I)
_PREFERRED_CUE = re.compile(r"\b(preferred|preferably|ideally|nice to have|good to have|bonus|a plus)\b", re.I)
_DIRECT_CUE = re.compile(r"\b(strong|expert|proficient|proficiency|expertise|experience with|experience in|hands[- ]on|knowledge of|familiar with|skilled in|ability to use|must have|required)\b", re.I)
_ANY_REQUIREMENT_CUE = re.compile(r"\b(requirements?|qualifications?|experience|proficient|expertise|knowledge|familiar|skills?|must have|hands[- ]on|ability to)\b", re.I)
_NOT_ALL_CAVEAT = re.compile(r"not expected to have experience with everything|not all .* required|you don't need .* listed", re.I)


def _pattern(term: str) -> re.Pattern[str]:
    escaped = re.escape(term)
    # Do not match shorthand such as JS inside suffixes like React.js.
    return re.compile(r"(?<![\w.])" + escaped + r"(?![\w])", re.I)


@lru_cache(maxsize=8)
def _candidate_patterns(catalog_names: tuple[str, ...]) -> tuple[tuple[SkillDefinition, re.Pattern[str]], ...]:
    definitions = list(SKILLS)
    known = {d.name.casefold() for d in definitions}
    for name in catalog_names:
        if name and name.casefold() not in known:
            definitions.append(SkillDefinition(name.strip(), "Core"))
            known.add(name.casefold())
    return tuple(
        (definition, _pattern(term.strip()))
        for definition in definitions
        for term in (definition.name, *definition.aliases)
        if term.strip()
    )


def extract_job_requirements(description: str, catalog_names: list[str] | None = None) -> list[JobRequirement]:
    """Return unique skills explicitly supported by requirement context.

    Requirement levels are left unspecified unless an explicit structured level
    is supplied elsewhere. This extractor never guesses proficiency from a title.
    """
    text = (description or "")[:30000]
    if not text.strip():
        return []
    candidates = _candidate_patterns(tuple(catalog_names or ()))
    found: dict[str, JobRequirement] = {}
    section = "none"
    caveat = bool(_NOT_ALL_CAVEAT.search(text))
    for raw in text.splitlines():
        line = raw.strip(" \t-*•\u2022")
        if not line:
            continue
        if len(line) < 120 and not re.search(r"[.!?]$", line):
            if _PREFERRED_HEADING.search(line):
                section = "preferred"
                continue
            if _REQUIRED_HEADING.search(line):
                section = "required"
                continue
            if _NON_REQUIREMENT_HEADING.search(line):
                section = "none"
                continue
            is_skill_heading = any(pattern.fullmatch(line.rstrip(":")) for _, pattern in candidates)
            if (line.endswith(":") and not is_skill_heading) or (line.isupper() and 1 < len(line.split()) <= 10):
                section = "none"
        if section not in {"required", "preferred"} and not _ANY_REQUIREMENT_CUE.search(line):
            continue
        for definition, pattern in candidates:
            matches = list(pattern.finditer(line))
            if not matches:
                continue
            for match in matches:
                # Keep requirement cues close to the skill mention. Listings
                # often place employer and product boilerplate after the
                # qualifications section, on lines that also mention generic
                # words such as "experience" or "skills".
                context = line[max(0, match.start() - 48):min(len(line), match.end() + 48)]
                nearby = context
                if section not in {"required", "preferred"} and not _ANY_REQUIREMENT_CUE.search(nearby):
                    continue
                # Avoid treating an incidental stack mention as mandatory when
                # the description says candidates need not know everything.
                local_required = bool(_DIRECT_CUE.search(context))
                if _PREFERRED_CUE.search(nearby) or section == "preferred":
                    importance = "PREFERRED"
                elif (section == "required" or local_required) and not (caveat and not local_required):
                    importance = "REQUIRED"
                else:
                    importance = "UNSPECIFIED"
                key = definition.name.casefold()
                previous = found.get(key)
                if previous is None or (previous.importance == "UNSPECIFIED" and importance != "UNSPECIFIED"):
                    found[key] = JobRequirement(definition.name, None, importance)
    return list(found.values())


EXTRACTION_VERSION = 1


def extraction_fingerprint(description: str | None, requirements: str | None = None) -> str:
    """Hash only employer requirement text, not unrelated listing metadata."""
    text = "\n".join(part.strip() for part in (description, requirements) if part and part.strip())
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def extract_mentioned_skill_names(description: str, catalog_names: list[str] | None = None) -> set[str]:
    """Known skill names evidenced anywhere in a description, for Gemini grounding validation."""
    text = (description or "")[:30000]
    names = {d.name.casefold(): d.name for d in SKILLS}
    for name in catalog_names or []:
        if name:
            names[name.casefold()] = name
    result: set[str] = set()
    for definition in SKILLS:
        if any(_pattern(term).search(text) for term in (definition.name, *definition.aliases)):
            result.add(definition.name.casefold())
    for name in catalog_names or []:
        if name and _pattern(name).search(text):
            result.add(name.casefold())
    return result


def canonical_skill_category(name: str) -> str | None:
    key = name.strip().casefold()
    for definition in SKILLS:
        if key == definition.name.casefold() or key in {alias.casefold() for alias in definition.aliases}:
            return definition.category
    return None


def category_for_skill(name: str) -> str:
    category = canonical_skill_category(name)
    if category is not None:
        return category
    return "Core"


def canonical_skill_name(name: str, catalog_names: list[str] | None = None) -> str | None:
    candidate = name.strip().casefold()
    for definition in SKILLS:
        if candidate == definition.name.casefold() or candidate in {alias.casefold() for alias in definition.aliases}:
            return definition.name
    for known in catalog_names or []:
        if candidate == known.casefold():
            return known
    return None
