"""The searchable catalog: live products from Django, vectors in Qdrant."""
import logging
import re
import threading
from dataclasses import dataclass, field

import httpx
import onnxruntime
from fastembed import TextEmbedding
from qdrant_client import QdrantClient, models

import config
from catalog import EXTRA

log = logging.getLogger("advisor")
onnxruntime.disable_telemetry_events()  # it reports usage to its vendor unless told not to


def norm(word: str) -> str:
    word = word.lower()
    return word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith("ss") else word


def words(text: str) -> set[str]:
    return {norm(w) for w in re.findall(r"[a-zA-Z0-9]+", text)}


def to_doc(p: dict) -> str:
    x = EXTRA.get(p["_id"], {})
    stock = f"in stock ({p['countInStock']})" if p["countInStock"] else "out of stock"
    return "\n".join([
        f"# {p['name'].strip()}",
        f"Brand: {p['brand']} | Category: {p['category']} | Price: ${float(p['price']):.2f}",
        f"Stock: {stock} | Rating: {float(p['rating'] or 0):.1f}/5 ({p['numReviews']} reviews)",
        f"Description: {p['description']}",
        f"Specs: {x.get('specs', 'n/a')}",
        f"Best for: {x.get('use_cases', 'n/a')}",
        f"Solves: {x.get('problems', 'n/a')}",
        f"Keywords: {x.get('hints', '')}",
    ])


def to_payload(p: dict) -> dict:
    return {
        "product_id": str(p["_id"]), "name": p["name"].strip(), "brand": p["brand"], "category": p["category"],
        "price": float(p["price"]), "in_stock": p["countInStock"] > 0, "rating": float(p["rating"] or 0),
        "text": to_doc(p),
    }


@dataclass(frozen=True)
class Snapshot:
    """One consistent view of the catalog. Replaced as a whole, never edited."""
    products: dict[str, dict] = field(default_factory=dict)
    terms: dict[str, set[str]] = field(default_factory=dict)

    @classmethod
    def of(cls, payloads: list[dict]) -> Snapshot:
        return cls(
            {p["product_id"]: p for p in payloads},
            {p["product_id"]: words(" ".join([p["name"], p["brand"], p["category"], p["text"].split("Keywords:")[-1]]))
             for p in payloads},
        )


def connect() -> QdrantClient:
    if config.QDRANT_URL:
        return QdrantClient(url=config.QDRANT_URL, api_key=config.QDRANT_API_KEY or None, timeout=10)
    return QdrantClient(path=str(config.LOCAL_QDRANT))


class Index:
    def __init__(self, client: QdrantClient, embedder: TextEmbedding, http: httpx.Client | None = None):
        self.client, self.embedder = client, embedder
        self.http = http or httpx.Client(timeout=15, follow_redirects=True)
        self.now = Snapshot()
        self._stored: dict[int, dict] | None = None  # what Qdrant holds
        self._etag = ""
        self._lock = threading.Lock()

    # --- keeping up with the store ---

    def _load_stored(self) -> dict[int, dict]:
        if not self.client.collection_exists(config.COLLECTION):
            size = len(next(self.embedder.query_embed("size")))
            self.client.create_collection(config.COLLECTION, vectors_config=models.VectorParams(
                size=size, distance=models.Distance.COSINE))
            if config.QDRANT_URL:  # Qdrant Cloud refuses to filter on fields without an index
                for name, kind in (("price", models.PayloadSchemaType.FLOAT), ("in_stock", models.PayloadSchemaType.BOOL)):
                    self.client.create_payload_index(config.COLLECTION, name, kind, wait=True)
            return {}
        points, offset = [], None
        while True:
            batch, offset = self.client.scroll(config.COLLECTION, limit=256, offset=offset, with_payload=True)
            points += batch
            if offset is None:
                return {p.id: p.payload for p in points}

    def sync(self) -> int:
        """Bring the index in line with the store. Returns how many products changed."""
        with self._lock:
            response = self.http.get(config.CATALOG_URL, headers={"If-None-Match": self._etag} if self._etag else {})
            if response.status_code == 304:
                return 0
            response.raise_for_status()
            fresh = {p["_id"]: to_payload(p) for p in response.json()}
            self.now = Snapshot.of(list(fresh.values()))  # prices and stock are live even if Qdrant is down

            if self._stored is None:
                self._stored = self._load_stored()
            changed = [pid for pid, payload in fresh.items() if self._stored.get(pid) != payload]
            gone = [pid for pid in self._stored if pid not in fresh]
            if changed:
                vectors = self.embedder.embed([fresh[pid]["text"] for pid in changed])
                self.client.upsert(config.COLLECTION, [
                    models.PointStruct(id=pid, vector=v.tolist(), payload=fresh[pid])
                    for pid, v in zip(changed, vectors, strict=True)], wait=True)
            if gone:
                self.client.delete(config.COLLECTION, models.PointIdsList(points=gone), wait=True)
            self._stored = fresh
            self._etag = response.headers.get("etag", "")
            return len(changed) + len(gone)

    def keep_synced(self, stop: threading.Event) -> None:
        while not stop.is_set():
            try:
                if n := self.sync():
                    log.info("catalog synced, %d product(s) changed", n)
                delay = config.SYNC_SECONDS
            except Exception as exc:  # the store or Qdrant may be briefly away; keep trying
                log.warning("catalog sync failed: %s: %s", type(exc).__name__, str(exc)[:200])
                delay = 10 if not self.now.products else config.SYNC_SECONDS
            stop.wait(delay)

    # --- searching ---

    def search(self, query: str, budget: float | None, stock_only: bool, k: int = 50) -> list[tuple[str, float]]:
        """(product id, score) pairs, best first."""
        must = []
        if budget:
            must.append(models.FieldCondition(key="price", range=models.Range(lte=budget)))
        if stock_only:
            must.append(models.FieldCondition(key="in_stock", match=models.MatchValue(value=True)))
        vector = next(self.embedder.query_embed(query)).tolist()
        points = self.client.query_points(
            config.COLLECTION, query=vector, limit=k, with_payload=False,
            query_filter=models.Filter(must=must) if must else None).points
        return [(str(p.id), p.score) for p in points if str(p.id) in self.now.products]
