"""Settings. Environment variables win over the project's .env, which holds every key."""
import os
from pathlib import Path


def _read(path: Path) -> dict[str, str]:
    values = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            key, sep, value = line.partition("=")
            value = value.strip().strip("'\"")
            if sep and value and not line.lstrip().startswith("#"):
                values[key.strip()] = value
    return values


# proshop_django/.env, one folder up. The container has no such file.
_FILE = _read(Path(__file__).resolve().parent.parent / ".env")


def env(name: str, default: str = "") -> str:
    return os.environ.get(name) or _FILE.get(name) or default


# The live catalog comes from Django's public API, never straight from its database.
CATALOG_URL = env("CATALOG_URL", "http://127.0.0.1:8000/api/products/all/")
SYNC_SECONDS = int(env("CATALOG_SYNC_SECONDS", "60"))

QDRANT_URL = env("QDRANT_URL")
QDRANT_API_KEY = env("QDRANT_API_KEY")
LOCAL_QDRANT = Path(__file__).parent / ".qdrant"  # only used when QDRANT_URL is empty
COLLECTION = env("QDRANT_COLLECTION", "proshop-products")
MODEL = "BAAI/bge-small-en-v1.5"

OPENAI_API_KEY = env("OPENAI_API_KEY")
OPENAI_MODEL = env("OPENAI_MODEL", "gpt-4o-mini")

# Guards against someone running up the OpenAI bill.
PER_MINUTE = int(env("ADVISOR_PER_MINUTE", "15"))
PER_DAY = int(env("ADVISOR_PER_DAY", "200"))
LLM_PER_DAY = int(env("ADVISOR_LLM_PER_DAY", "3000"))

# Proxies in front of this service (CloudFront + load balancer = 2).
TRUSTED_PROXIES = int(env("TRUSTED_PROXIES", "0"))
