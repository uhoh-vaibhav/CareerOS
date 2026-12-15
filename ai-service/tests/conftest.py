import os
import sys
from pathlib import Path

# Ensure deterministic zero-key test execution regardless of local .env values
os.environ["LLM_PROVIDER"] = "mock"
os.environ["VECTOR_STORE"] = "mock"
os.environ["ENVIRONMENT"] = "test"

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.adapters.llm.factory import get_llm_provider
from app.adapters.vector.factory import get_vector_store
from app.main import app


@pytest.fixture(autouse=True)
def force_mock_providers():
    """Force mock LLM and vector adapters for every test case."""
    orig_llm = settings.llm_provider
    orig_vec = settings.vector_store
    settings.llm_provider = "mock"
    settings.vector_store = "mock"
    get_llm_provider.cache_clear()
    get_vector_store.cache_clear()
    try:
        yield
    finally:
        settings.llm_provider = orig_llm
        settings.vector_store = orig_vec
        get_llm_provider.cache_clear()
        get_vector_store.cache_clear()


@pytest.fixture()
def client() -> TestClient:
    return TestClient(app)
