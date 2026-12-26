"""What somebody who puts this online types in, and what we make of it."""

import httpx2
import pytest

from smileos.core.config import Settings
from smileos.core.errors import BadRequest, EnoughForToday
from smileos.core.security import TokenVerifier, visitor_sub
from smileos.llm.client import Rationed
from smileos.llm.providers import HOSTS, AIs, Choice, own_provider
from smileos.observability.usage import MemoryUsageRecorder
from tests.conftest import FakeChatModel

SECRET = "a-long-random-secret-for-the-tests-0123456789"


def _online(**more) -> Settings:
    return Settings(_env_file=None, env="production", jwt_secret=SECRET, **{"visitors": "own", **more})


@pytest.mark.parametrize(
    ("pasted", "ours"),
    [
        (
            "postgresql://me:pw@ep-x-1-pooler.ap-southeast-1.aws.neon.tech/db?sslmode=require&channel_binding=require",
            "postgresql+asyncpg://me:pw@ep-x-1.ap-southeast-1.aws.neon.tech/db?ssl=require",
        ),
        ("postgres://me:p%40w@db:5432/smileos\n", "postgresql+asyncpg://me:p%40w@db:5432/smileos"),
    ],
)
def test_a_database_address_works_the_way_its_shown(pasted, ours):
    settings = _online(database_url=pasted)
    assert settings.database_url == ours
    assert settings.psycopg_url == ours.replace("+asyncpg", "").replace("?ssl=", "?sslmode=")


def test_production_never_shares_everybodys_photos():
    with pytest.raises(ValueError, match="everybody's photos"):
        _online(visitors="shared")
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(_env_file=None, env="production")


def test_a_real_clinic_never_sees_visitors_who_were_not_asked():
    with pytest.raises(ValueError, match="agreed"):
        _online(supabase_url="https://x.supabase.co")
    assert _online(supabase_url="https://x.supabase.co", visitors="off").jwks_url  # everybody has an account there


async def test_a_visitors_clinic_side_is_about_themselves():
    verifier = TokenVerifier(_online())
    claims = await verifier.verify(verifier.visitor_token("v" * 32, "dentist", "demo-andheri", own=True))
    assert claims["app_metadata"]["smileos_only"] == visitor_sub("v" * 32, "patient")
    assert claims["sub"] != claims["app_metadata"]["smileos_only"]


def test_a_key_is_enough_for_an_ai_of_its_own():
    [own] = own_provider(_online(ai_key="k" * 20, ai_provider="google"))
    assert own.base_url == HOSTS["google"].base_url and own.vision_model
    assert own_provider(_online()) == own_provider(_online(ai_key="")) == []


async def test_without_a_key_nobody_picks_a_dearer_model_on_ours():
    settings = _online(ai_key="k" * 20)
    settings = settings.model_copy(update={"llm_providers": own_provider(settings)})
    async with httpx2.AsyncClient() as http:
        ais = AIs(settings, MemoryUsageRecorder(), http)
        with pytest.raises(BadRequest):
            ais.model(Choice.of("local", "the-dearest-one", None, None))
        assert ais.model(Choice.of("local", settings.llm_providers[0].vision_model, None, None))


async def test_the_free_ai_has_an_end_every_day():
    asked = 0

    async def today() -> int:
        return asked

    model = Rationed(FakeChatModel(stream_text="Hello"), 2, today)
    assert [w async for w in model.stream(operation="chat", system="", messages=[])]
    asked = 2
    with pytest.raises(EnoughForToday):
        [w async for w in model.stream(operation="chat", system="", messages=[])]
    with pytest.raises(EnoughForToday):
        await model.structured(operation="x", system="", user="", schema=Settings)
