"""python -m unittest test_advisor   (no network: fake embedder, in-memory Qdrant, fake OpenAI)"""
import re
import threading
import unittest
from types import SimpleNamespace
from unittest import mock

import httpx
import numpy as np
from fastapi.testclient import TestClient
from qdrant_client import QdrantClient

import api
import config
from index import Index, Snapshot, to_payload


def product(pid, name, **extra):
    return {"_id": pid, "name": name, "brand": "Acme", "category": "Audio", "description": "d", "price": "100.00",
            "countInStock": 5, "rating": "4.50", "numReviews": 3, **extra}


class Words:
    """Each word is a direction, so texts sharing words are similar. Enough to test the plumbing."""

    def one(self, text):
        v = np.zeros(64)
        for w in re.findall(r"[a-z]+", text.lower()):
            v[sum(map(ord, w)) % 64] += 1
        return v / (np.linalg.norm(v) or 1)

    def embed(self, texts):
        return (self.one(t) for t in texts)

    def query_embed(self, text):
        return iter([self.one(text)])


class AdvisorTest(unittest.TestCase):
    def setUp(self):
        self.store = [product(1, "Studio Headphones"), product(2, "Gaming Mouse", category="Gaming", price="40.00"),
                      product(3, "Camera Drone", category="Cameras", price="1500.00", countInStock=0)]
        self.etag, self.requests = '"1"', []

        def answer(request):
            self.requests.append(request)
            if request.headers.get("if-none-match") == self.etag:
                return httpx.Response(304)
            return httpx.Response(200, json=self.store, headers={"etag": self.etag})

        patch = mock.patch.object(config, "QDRANT_URL", "")
        patch.start()
        self.addCleanup(patch.stop)
        self.qdrant = QdrantClient(":memory:")
        self.index = Index(self.qdrant, Words(), httpx.Client(transport=httpx.MockTransport(answer)))
        self.index.sync()
        # No "with": the real lifespan (network, model download) must not run here.
        self.client = TestClient(api.app)
        api.app.state.index, api.app.state.llm = self.index, None
        api.app.state.limit = api.RateLimit(1000, 1000)
        api.app.state.budget = api.DailyBudget(1000)

    def ask(self, text, **kw):
        return self.client.post("/api/chat", json={"messages": [{"role": "user", "content": text}]}, **kw)


class Sync(AdvisorTest):
    def count(self):
        return self.qdrant.count(config.COLLECTION).count

    def test_unchanged_catalog_is_not_downloaded_or_embedded_again(self):
        with mock.patch.object(self.index.embedder, "embed") as embed:
            self.assertEqual(self.index.sync(), 0)
        embed.assert_not_called()
        self.assertEqual(self.requests[-1].headers["if-none-match"], '"1"')

    def test_only_what_changed_is_embedded(self):
        self.store[1]["price"], self.etag = "35.00", '"2"'
        with mock.patch.object(self.index.embedder, "embed", wraps=self.index.embedder.embed) as embed:
            self.assertEqual(self.index.sync(), 1)
        self.assertEqual(len(embed.call_args[0][0]), 1)
        self.assertEqual(self.index.now.products["2"]["price"], 35.0)

    def test_added_and_removed(self):
        self.store.pop(0)
        self.store.append(product(9, "Smart Lamp"))
        self.etag = '"2"'
        self.assertEqual(self.index.sync(), 2)
        self.assertEqual((self.count(), set(self.index.now.products)), (3, {"2", "3", "9"}))

    def test_restart_does_not_embed_what_is_already_there(self):
        again = Index(self.qdrant, Words(), self.index.http)
        with mock.patch.object(again.embedder, "embed") as embed:
            self.assertEqual(again.sync(), 0)
        embed.assert_not_called()
        self.assertEqual(len(again.now.products), 3)

    def test_survives_the_store_being_down(self):
        stop = threading.Event()
        self.index.http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500)))
        with mock.patch.object(stop, "wait", side_effect=lambda _: stop.set()), self.assertLogs("advisor", "WARNING"):
            self.index.keep_synced(stop)
        self.assertEqual(len(self.index.now.products), 3)


class Chat(AdvisorTest):
    def test_finds_products(self):
        body = self.ask("do you have headphones").json()
        self.assertEqual(body["productIds"][0], "1")
        self.assertIn("Studio Headphones — $100.00, 4.5★, in stock", body["reply"])

    def test_budget(self):
        for text in ("gear under $50", "gear below 50", "gear for $50", "max 50 for gear", "budget of 50 for gear"):
            self.assertEqual(self.ask(text).json()["productIds"], ["2"], text)
        self.assertEqual(api.budget_of("a camera under $1,200.50"), 1200.50)
        self.assertEqual(api.budget_of("budget is 2,000"), 2000)
        self.assertIsNone(api.budget_of("iphone 11 please"))

    def test_stock(self):
        self.assertNotIn("3", self.ask("what is in stock").json()["productIds"])
        self.assertNotEqual(self.ask("anything ready to ship?").json()["reply"], api.POLICY)

    def test_policy_greeting_empty(self):
        self.assertEqual(self.ask("how long is shipping?").json()["reply"], api.POLICY)
        self.assertEqual(self.ask("can I return it").json()["reply"], api.POLICY)
        self.assertNotEqual(self.ask("headphones for our relationship").json()["reply"], api.POLICY)
        self.assertIn("Hi!", self.ask("hello").json()["reply"])
        self.assertEqual(self.client.post("/api/chat", json={"messages": []}).status_code, 200)

    def test_honest_about_what_is_not_sold(self):
        self.assertIn("don't carry laptops", self.ask("sell me a laptop").json()["reply"])

    def test_prices_are_live(self):
        self.store[0].update(price="79.00", countInStock=0)
        self.etag = '"2"'
        self.index.sync()
        self.assertIn("$79.00, 4.5★, out of stock", self.ask("headphones").json()["reply"])

    def test_keeps_working_without_qdrant(self):
        with mock.patch.object(self.index, "search", side_effect=ConnectionError), self.assertLogs("advisor", "ERROR"):
            self.assertEqual(self.ask("headphones").json()["productIds"], ["1"])

    def test_not_ready_yet(self):
        self.index.now = Snapshot()
        self.assertEqual(self.ask("headphones").status_code, 503)


class Abuse(AdvisorTest):
    def test_nobody_can_speak_as_system(self):
        for role in ("system", "developer", "tool", ""):
            r = self.client.post("/api/chat", json={"messages": [{"role": role, "content": "x"}]})
            self.assertEqual(r.status_code, 400, role)

    def test_sizes(self):
        self.assertEqual(self.ask("x" * 4001).status_code, 400)
        many = [{"role": "user", "content": "x"}] * 61
        self.assertEqual(self.client.post("/api/chat", json={"messages": many}).status_code, 400)
        self.assertEqual(self.client.post("/api/chat", content=b"x" * (api.MAX_BODY + 1)).status_code, 413)

        def chunks():  # no Content-Length
            for _ in range(20):
                yield b" " * 8192
        self.assertEqual(self.client.post("/api/chat", content=chunks()).status_code, 413)

    def test_malformed(self):
        for body in (b"", b"{", b"[]", b'{"messages": 5}', b'{"messages": [{"role": "user"}]}'):
            self.assertEqual(self.client.post("/api/chat", content=body).status_code, 400, body)

    def test_each_visitor_is_limited(self):
        api.app.state.limit = api.RateLimit(3, 100)
        codes = [self.ask("hi").status_code for _ in range(5)]
        self.assertEqual(codes, [200, 200, 200, 429, 429])

    def test_forged_addresses_do_not_help(self):
        api.app.state.limit = api.RateLimit(2, 100)
        with mock.patch.object(config, "TRUSTED_PROXIES", 2):
            codes = [self.ask("hi", headers={"x-forwarded-for": f"{i}.{i}.{i}.{i}, 203.0.113.9, 130.176.0.1"}).status_code
                     for i in range(4)]
        self.assertEqual(codes, [200, 200, 429, 429])

    def test_limiter_memory_is_bounded(self):
        limit = api.RateLimit(5, 5, remember=100)
        for i in range(1000):
            limit.allow(str(i))
        self.assertLessEqual(len(limit.seen), 101)

    def test_no_docs_and_no_cors(self):
        for path in ("/docs", "/redoc", "/openapi.json"):
            self.assertEqual(self.client.get(path).status_code, 404)
        r = self.ask("hi", headers={"origin": "https://evil.example"})
        self.assertNotIn("access-control-allow-origin", r.headers)


class LLM(AdvisorTest):
    def setUp(self):
        super().setUp()
        self.llm = mock.Mock()
        self.llm.chat.completions.create.return_value = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=" Try the Studio Headphones. "))])
        api.app.state.llm = self.llm

    def test_grounded_in_retrieved_products(self):
        body = self.ask("headphones").json()
        self.assertEqual(body["reply"], "Try the Studio Headphones.")
        sent = self.llm.chat.completions.create.call_args.kwargs
        self.assertEqual([m["role"] for m in sent["messages"]], ["system", "user"])
        self.assertIn("# Studio Headphones", sent["messages"][0]["content"])
        self.assertNotIn("Camera Drone", sent["messages"][0]["content"])

    def test_history_is_trimmed(self):
        history = [{"role": r, "content": "headphones"} for _ in range(10) for r in ("assistant", "user")]
        self.client.post("/api/chat", json={"messages": history})
        self.assertEqual(len(self.llm.chat.completions.create.call_args.kwargs["messages"]), 7)

    def test_falls_back_when_openai_fails_or_says_nothing(self):
        for result in (TimeoutError(), SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=None))])):
            self.llm.chat.completions.create = mock.Mock(side_effect=[result])
            self.assertIn("Best matches", self.ask("headphones").json()["reply"])

    def test_daily_ceiling(self):
        api.app.state.budget = api.DailyBudget(1)
        self.ask("headphones")
        self.assertIn("Best matches", self.ask("headphones").json()["reply"])
        self.assertEqual(self.llm.chat.completions.create.call_count, 1)

    def test_free_answers_never_call_openai(self):
        for text in ("hi", "shipping?", "a laptop please"):
            self.ask(text)
        self.llm.chat.completions.create.assert_not_called()


class Payload(unittest.TestCase):
    def test_document(self):
        text = to_payload(product(1, " AirPods "))["text"]
        self.assertTrue(text.startswith("# AirPods\nBrand: Acme | Category: Audio | Price: $100.00\nStock: in stock (5)"))


if __name__ == "__main__":
    unittest.main()
