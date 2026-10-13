import copy
import json
import secrets

import httpx
import pytest
from configure_paddle_catalog import (
    PLANS,
    CatalogClient,
    CatalogError,
    configure,
    local_run_lock,
    save_mapping,
    validate_key,
    validate_live_key,
)


class FakeCatalog:
    def __init__(self, *, paginated=False):
        self.products, self.prices, self.requests = [], [], []
        self.paginated = paginated
        self.gets = []

    def handle(self, request):
        self.requests.append(request)
        path = request.url.path
        if request.method == "GET" and path in {"/products", "/prices"}:
            items = self.products if path == "/products" else self.prices
            if (
                self.paginated
                and len(items) > 1
                and not request.url.params.get("after")
            ):
                return httpx.Response(
                    200,
                    json={
                        "data": copy.deepcopy(items[:1]),
                        "meta": {
                            "pagination": {
                                "has_more": True,
                                "next": f"https://api.paddle.com{path}?after=next&status=active,archived",
                            }
                        },
                    },
                )
            result = items[1:] if request.url.params.get("after") else items
            return httpx.Response(
                200,
                json={
                    "data": copy.deepcopy(result),
                    "meta": {"pagination": {"has_more": False}},
                },
            )
        if request.method == "GET":
            resource, entity_id = path.strip("/").split("/")
            items = self.products if resource == "products" else self.prices
            self.gets.append(path)
            return httpx.Response(
                200,
                json={
                    "data": copy.deepcopy(
                        next(i for i in items if i["id"] == entity_id)
                    )
                },
            )
        assert request.method == "POST"
        body = json.loads(request.content)
        items = self.products if path == "/products" else self.prices
        prefix = "pro_" if path == "/products" else "pri_"
        data = {
            "id": prefix + str(len(items) + 1).zfill(26),
            "status": "active",
            "type": "standard",
            **body,
        }
        if path == "/prices":
            data.setdefault("billing_cycle", None)
            data.setdefault("trial_period", None)
            data.setdefault("unit_price_overrides", [])
        items.append(data)
        return httpx.Response(201, json={"data": copy.deepcopy(data)})

    def client(self):
        return CatalogClient(
            "pdl_live_" + secrets.token_urlsafe(30),
            transport=httpx.MockTransport(self.handle),
        )


def test_exact_two_plans_create_then_reuse_and_verify_fresh_gets(tmp_path):
    fake = FakeCatalog(paginated=True)
    client = fake.client()
    try:
        first = configure(client)
        assert len(fake.products) == len(fake.prices) == 2
        assert {p["name"] for p in fake.products} == {p.product_name for p in PLANS}
        assert [p["unit_price"]["amount"] for p in fake.prices] == ["499", "999"]
        writes = [r for r in fake.requests if r.method == "POST"]
        assert len(writes) == 4
        bodies = [json.loads(r.content) for r in writes if r.url.path == "/prices"]
        assert "billing_cycle" not in bodies[0]
        assert all("trial_period" not in b for b in bodies)
        assert bodies[1]["billing_cycle"] == {"interval": "month", "frequency": 1}
        assert all(b["quantity"] == {"minimum": 1, "maximum": 1} for b in bodies)
        assert len(fake.gets) == 4
        assert all(r.headers["Paddle-Version"] == "1" for r in fake.requests)
        assert [r.url.path for r in fake.requests[:2]] == ["/products", "/prices"]
        second = configure(client)
        assert all(r["product_action"] == r["price_action"] == "reused" for r in second)
        assert [(r["product_id"], r["price_id"]) for r in first] == [
            (r["product_id"], r["price_id"]) for r in second
        ]
        assert len([r for r in fake.requests if r.method == "POST"]) == 4
        save_mapping(second, tmp_path)
        mapping = json.loads((tmp_path / "paddle-product-map.json").read_text())
        assert mapping["environment"] == "production"
        assert all(p.product_var in mapping and p.price_var in mapping for p in PLANS)
        assert "PADDLE_API_KEY" not in mapping
        assert (
            "Paddle LIVE catalog configured"
            in (tmp_path / "paddle-product-map.md").read_text()
        )
    finally:
        client.close()


@pytest.mark.parametrize(
    "change", ["amount", "currency", "cycle", "trial", "archived", "duplicate", "tax"]
)
def test_conflicts_stop_all_creations_before_writing(change):
    fake = FakeCatalog()
    client = fake.client()
    try:
        configure(client)
        # If Plus is conflicting while Pack is absent, Pack must not be created.
        fake.products = fake.products[1:]
        fake.prices = fake.prices[1:]
        fake.requests.clear()
        price = fake.prices[0]
        if change == "amount":
            price["unit_price"]["amount"] = "1299"
        elif change == "currency":
            price["unit_price"]["currency_code"] = "EUR"
        elif change == "cycle":
            price["billing_cycle"]["frequency"] = 2
        elif change == "trial":
            price["trial_period"] = {"interval": "day", "frequency": 14}
        elif change == "archived":
            fake.products[0]["status"] = "archived"
        elif change == "duplicate":
            duplicate = copy.deepcopy(fake.products[0])
            duplicate["id"] = "pro_" + "9" * 26
            fake.products.append(duplicate)
        else:
            fake.products[0]["tax_category"] = "standard"
        with pytest.raises(CatalogError, match="conflict"):
            configure(client)
        assert all(r.method == "GET" for r in fake.requests)
    finally:
        client.close()


def test_partial_run_reuses_product_and_only_creates_missing_resources():
    fake = FakeCatalog()
    client = fake.client()
    try:
        configure(client)
        fake.products = fake.products[:1]
        fake.prices.clear()
        fake.requests.clear()
        records = configure(client)
        assert records[0]["product_action"] == "reused"
        assert records[0]["price_action"] == "created"
        assert len([r for r in fake.requests if r.method == "POST"]) == 3
    finally:
        client.close()


def test_read_only_never_writes():
    fake = FakeCatalog()
    client = fake.client()
    try:
        assert configure(client, read_only=True) is None
        assert all(r.method == "GET" for r in fake.requests)
    finally:
        client.close()


def test_sandbox_endpoint_key_and_saved_mapping_are_consistent(tmp_path):
    fake = FakeCatalog()
    key = "pdl_sdbx_" + secrets.token_urlsafe(30)
    client = CatalogClient(
        key, environment="sandbox", transport=httpx.MockTransport(fake.handle)
    )
    try:
        records = configure(client)
        assert all(r.url.host == "sandbox-api.paddle.com" for r in fake.requests)
        save_mapping(records, tmp_path, environment="sandbox")
        mapping = json.loads((tmp_path / "paddle-product-map.json").read_text())
        assert mapping["environment"] == "sandbox"
        assert mapping["api_base_url"] == "https://sandbox-api.paddle.com"
        assert (
            "Paddle SANDBOX catalog configured"
            in (tmp_path / "paddle-product-map.md").read_text()
        )
        with pytest.raises(CatalogError, match="environment"):
            validate_key("pdl_live_" + secrets.token_urlsafe(30), "sandbox")
        with pytest.raises(CatalogError, match="outside"):
            client.call("GET", "https://api.paddle.com/products")
    finally:
        client.close()


def test_missing_or_sandbox_keys_are_rejected_without_revealing_values():
    with pytest.raises(CatalogError, match="empty"):
        validate_live_key("")
    key = "pdl_sdbx_" + secrets.token_urlsafe(30)
    with pytest.raises(CatalogError) as error:
        CatalogClient(key)
    assert key not in str(error.value)


def test_pagination_cannot_leak_credentials_to_another_host():
    def respond(request):
        return httpx.Response(
            200,
            json={
                "data": [],
                "meta": {
                    "pagination": {
                        "has_more": True,
                        "next": "https://untrusted.example/products",
                    }
                },
            },
        )

    client = CatalogClient(
        "pdl_live_" + secrets.token_urlsafe(30), transport=httpx.MockTransport(respond)
    )
    try:
        with pytest.raises(CatalogError, match="outside"):
            client.listing("products")
    finally:
        client.close()


def test_post_timeout_does_not_trigger_a_duplicate_write():
    calls = []

    def respond(request):
        calls.append(request)
        raise httpx.ReadTimeout(
            "sensitive exception must not be logged", request=request
        )

    client = CatalogClient(
        "pdl_live_" + secrets.token_urlsafe(30), transport=httpx.MockTransport(respond)
    )
    try:
        with pytest.raises(CatalogError) as error:
            client.call("POST", "/products", {"name": "Piksy"})
        assert "sensitive exception" not in str(error.value)
        assert len(calls) == 1
    finally:
        client.close()


def test_parallel_local_runs_are_locked(tmp_path):
    path = tmp_path / "catalog.lock"
    with (
        local_run_lock(path),
        pytest.raises(CatalogError, match="Another"),
        local_run_lock(path),
    ):
        pytest.fail("Concurrent catalog process acquired the lock")
