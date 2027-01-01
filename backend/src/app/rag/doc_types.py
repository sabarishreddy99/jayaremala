"""Every document type in the knowledge base, with the heading Avocado's prompt
shows its chunks under. Sections appear in the prompt in this order.

Ingest tags each document with one of these. A knowledge file with no builder
of its own is ingested under its file stem (spotlights.json → "spotlights"), so
it needs a row here too; tests/test_chat_context.py fails until it has one.
"""
from enum import StrEnum


class DocType(StrEnum):
    label: str

    def __new__(cls, value: str, label: str):
        member = str.__new__(cls, value)
        member._value_ = value
        member.label = label
        return member

    FAQ = "faq", "Key Facts"
    PROFILE = "profile", "Profile"
    EXPERIENCE = "experience", "Work Experience"
    PROJECT = "project", "Projects"
    CASE_STUDY = "case_study", "Case Studies"
    EDUCATION = "education", "Education"
    SKILLS = "skills", "Skills"
    TESTIMONIAL = "testimonial", "Testimonials"
    APP = "app", "Hosted Apps"
    BLOG = "blog", "Blog Posts"
    LAB = "lab", "Lab / System Design"
    SITE = "site", "Site Pages"
    QUOTE = "quote", "Quotes"
    GALLERY = "gallery", "Gallery"
    SPOTLIGHTS = "spotlights", "Spotlights"


def label(doc_type: str) -> str:
    """The prompt heading for a type. One not registered yet still renders,
    under its own name."""
    try:
        return DocType(doc_type).label
    except ValueError:
        return doc_type.replace("_", " ").title()
