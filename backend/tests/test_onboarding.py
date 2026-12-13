from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.models import Profile, Role
from app.routers.users import complete_onboarding
from app.schemas.user import OnboardingCompleteIn


class ProfileSession:
    def __init__(self, profile):
        self.profile = profile
        self.commits = 0

    def scalar(self, _query):
        return self.profile

    def commit(self):
        self.commits += 1

    def refresh(self, _row):
        pass


def test_onboarding_saves_role_and_completion_in_one_commit():
    profile = Profile(id="profile", user_id="candidate", full_name="Candidate", target_role=None, onboarded=False)
    db = ProfileSession(profile)
    user = SimpleNamespace(id="candidate", role=Role.CANDIDATE)

    result = complete_onboarding(OnboardingCompleteIn(target_role="Backend Engineer"), user, db)

    assert result.target_role == "Backend Engineer"
    assert result.onboarded is True
    assert db.commits == 1


def test_onboarding_rejects_unsupported_target_roles_without_writing():
    profile = Profile(id="profile", user_id="candidate", full_name="Candidate", target_role=None, onboarded=False)
    db = ProfileSession(profile)
    user = SimpleNamespace(id="candidate", role=Role.CANDIDATE)

    with pytest.raises(HTTPException) as error:
        complete_onboarding(OnboardingCompleteIn(target_role="Chief Wizard"), user, db)

    assert error.value.status_code == 422
    assert profile.target_role is None
    assert profile.onboarded is False
    assert db.commits == 0


def test_admin_cannot_complete_candidate_onboarding():
    profile = Profile(id="profile", user_id="admin", full_name="Admin", target_role=None, onboarded=True)
    db = ProfileSession(profile)
    user = SimpleNamespace(id="admin", role=Role.ADMIN)

    with pytest.raises(HTTPException) as error:
        complete_onboarding(OnboardingCompleteIn(target_role="Backend Engineer"), user, db)

    assert error.value.status_code == 403
    assert profile.onboarded is True
    assert db.commits == 0
