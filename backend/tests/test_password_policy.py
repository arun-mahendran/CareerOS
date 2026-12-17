import os

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["JWT_SECRET_KEY"] = "password-policy-tests-only-not-a-production-secret"

import bcrypt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core import security
from app.main import app
from app.routers.auth import ResetIn
from app.schemas.auth import RegisterIn
from app.services import auth_service


@pytest.mark.parametrize("password", ["password!", "PASSWORD1", "Abcdefg1", "abcdefg!"])
def test_password_policy_rejects_missing_requirement(password):
    with pytest.raises(ValueError):
        security.validate_password(password)


@pytest.mark.parametrize("password", ["PASSWORD!", "Abcdefg!", "\u00c4bcdefg\U0001F49A"])
def test_password_policy_accepts_required_policy_without_extra_character_classes(password):
    assert security.validate_password(password) == password


def test_password_schemas_enforce_same_policy():
    with pytest.raises(ValidationError):
        RegisterIn(name="Candidate", email="candidate@example.com", password="password!")
    with pytest.raises(ValidationError):
        ResetIn(token="a" * 24, password="Abcdefg1")
    assert RegisterIn(name="Candidate", email="candidate@example.com", password="PASSWORD!")
    assert ResetIn(token="a" * 24, password="PASSWORD!")


def test_auth_api_rejects_invalid_direct_registration_and_reset_requests():
    client = TestClient(app)
    register = client.post(
        "/api/v1/auth/register",
        json={"name": "Candidate", "email": "candidate@example.com", "password": "password!"},
    )
    reset = client.post(
        "/api/v1/auth/reset-password",
        json={"token": "a" * 24, "password": "Abcdefg1"},
    )
    assert register.status_code == 422
    assert reset.status_code == 422


def test_service_rejects_invalid_password_before_database_access():
    class UnusedDatabase:
        def __getattr__(self, _name):
            raise AssertionError("Invalid password reached database operations")

    with pytest.raises(HTTPException) as register_error:
        auth_service.register(UnusedDatabase(), "Candidate", "candidate@example.com", "password!")
    assert register_error.value.status_code == 422

    with pytest.raises(HTTPException) as reset_error:
        auth_service.reset_password(UnusedDatabase(), "unused-reset-token", "Abcdefg1")
    assert reset_error.value.status_code == 422


def test_hashing_supports_full_declared_length_and_keeps_legacy_hashes_valid():
    password = "A" + "x" * 126 + "!"
    hashed = security.hash_password(password)
    assert security.verify_password(password, hashed)
    assert not security.verify_password(password[:-1] + "?", hashed)

    legacy = bcrypt.hashpw(b"ExistingPassword!", bcrypt.gensalt()).decode()
    assert security.verify_password("ExistingPassword!", legacy)
