from app.services.job_skill_extraction import extract_job_requirements


def test_extracts_required_preferred_aliases_and_unspecified_levels():
    description = """Requirements
- Strong React and React.js fundamentals.
The employer's stack includes Node, GraphQL, and PostgreSQL.
This stack reflects our systems. You're not expected to have experience with everything listed.
Preferred qualifications
- Nice to have exposure to AWS and Docker.
"""

    result = {item.skill: item for item in extract_job_requirements(description)}

    assert set(result) == {"React", "Node.js", "GraphQL", "PostgreSQL", "AWS", "Docker"}
    assert result["React"].importance == "REQUIRED"
    assert result["Node.js"].importance == "UNSPECIFIED"
    assert result["GraphQL"].importance == "UNSPECIFIED"
    assert result["PostgreSQL"].importance == "UNSPECIFIED"
    assert result["AWS"].importance == result["Docker"].importance == "PREFERRED"
    assert all(item.level is None for item in result.values())


def test_ignores_incidental_mentions_and_does_not_infer_from_title():
    description = """About the team
We use React, TypeScript and PostgreSQL in our stack.
Benefits
We provide training in Docker and AWS.
"""

    assert extract_job_requirements(description) == []


def test_extracts_unclassified_requirement_list_without_inventing_importance():
    description = """Required qualifications
- Python
- SQL
- REST APIs
"""
    result = {item.skill: item for item in extract_job_requirements(description)}
    assert set(result) == {"Python", "SQL", "REST APIs"}
    assert all(item.importance == "REQUIRED" and item.level is None for item in result.values())


def test_company_about_section_does_not_turn_product_mentions_into_requirements():
    description = """Requirements
- Strong Python and SQL skills.
About MongoDB
MongoDB Atlas runs across AWS, Google Cloud, and Microsoft Azure.
"""

    result = {item.skill: item for item in extract_job_requirements(description)}

    assert set(result) == {"Python", "SQL"}


def test_requirement_cues_far_from_a_skill_do_not_make_it_a_requirement():
    description = """About Example
The company makes a product called MongoDB. It is available for enterprise customers across many regions.
Compensation is based on several factors including skill set, experience, qualifications, and location.
"""

    assert extract_job_requirements(description) == []
