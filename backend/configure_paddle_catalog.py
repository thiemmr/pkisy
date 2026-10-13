"""Configure Piksy's catalog in an explicitly selected environment; never log credentials."""

import argparse
import json
import logging
import os
import re
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import httpx
from dotenv import load_dotenv, set_key

ROOT = Path(__file__).resolve().parents[1]
BASE_URL = "https://api.paddle.com"
BASE_URLS = {"production": BASE_URL, "sandbox": "https://sandbox-api.paddle.com"}


class CatalogError(Exception):
    pass


@dataclass(frozen=True)
class Plan:
    kind: str
    product_name: str
    description: str
    price_name: str
    amount: str
    cycle: dict | None
    product_var: str
    price_var: str


PLANS = (
    Plan(
        "game_pack",
        "Piksy Game Pack",
        "10 additional game creations for Piksy.",
        "10 Games",
        "499",
        None,
        "PADDLE_GAME_PACK_PRODUCT_ID",
        "PADDLE_GAME_PACK_PRICE_ID",
    ),
    Plan(
        "plus",
        "Piksy Plus",
        "Unlimited game creation while your Piksy Plus subscription is active.",
        "Piksy Plus Monthly",
        "999",
        {"interval": "month", "frequency": 1},
        "PADDLE_PLUS_PRODUCT_ID",
        "PADDLE_PLUS_MONTHLY_PRICE_ID",
    ),
)


def normalized(value):
    return re.sub(r"[^a-z0-9]+", "", (value or "").casefold())


def validate_key(key, environment):
    if environment not in BASE_URLS:
        raise CatalogError("Select production or sandbox explicitly.")
    if not key:
        raise CatalogError(
            "PADDLE_API_KEY is empty. Set an API key in the environment or project .env."
        )
    prefix = "pdl_sdbx_" if environment == "sandbox" else "pdl_live_"
    if not key.startswith(prefix):
        raise CatalogError(
            f"PADDLE_API_KEY does not match the selected {environment} environment. No API requests were sent."
        )


def validate_live_key(key):
    validate_key(key, "production")


class CatalogClient:
    def __init__(self, key, *, environment="production", transport=None, direct=False):
        validate_key(key, environment)
        self.environment = environment
        self.base_url = BASE_URLS[environment]
        # Suppress debug HTTP traces, which can contain Authorization headers.
        for name in ("httpx", "httpcore"):
            logging.getLogger(name).setLevel(logging.WARNING)
        self.client = httpx.Client(
            base_url=self.base_url,
            transport=transport,
            timeout=30,
            trust_env=not direct,
            headers={"Authorization": "Bearer " + key, "Paddle-Version": "1"},
            follow_redirects=False,
        )

    def close(self):
        self.client.close()

    def call(self, method, path, body=None, params=None):
        url = urljoin(self.base_url + "/", path)
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.netloc != urlsplit(self.base_url).netloc:
            raise CatalogError(
                "Refusing to send credentials outside the selected Paddle API environment."
            )
        try:
            response = self.client.request(method, url, json=body, params=params)
        except httpx.HTTPError:
            # A POST timeout has an unknown outcome. Never automatically repeat it.
            raise CatalogError(
                f"Paddle {method} {parts.path} connection failed. Rerun to inspect the catalog before any creation."
            ) from None
        if not response.is_success:
            try:
                code = response.json().get("error", {}).get("code", "unknown")
            except (ValueError, AttributeError):
                code = "unknown"
            if not isinstance(code, str) or not re.fullmatch(
                r"[a-zA-Z0-9_]{1,80}", code
            ):
                code = "unknown"
            raise CatalogError(
                f"Paddle {method} {parts.path} returned HTTP {response.status_code} ({code})."
            )
        try:
            result = response.json()
        except ValueError:
            raise CatalogError("Paddle returned invalid JSON.") from None
        if not isinstance(result, dict) or "data" not in result:
            raise CatalogError(
                "Paddle returned an unexpected response; no further writes will be made."
            )
        return result

    def listing(self, resource):
        # Include archived entries: silently recreating an archived plan is unsafe.
        page = self.call(
            "GET", "/" + resource, params={"per_page": 200, "status": "active,archived"}
        )
        entries, seen = [], set()
        while True:
            if not isinstance(page["data"], list):
                raise CatalogError("Paddle catalog pagination is invalid.")
            entries.extend(page["data"])
            pagination = page.get("meta", {}).get("pagination", {})
            if not pagination.get("has_more"):
                return entries
            next_url = pagination.get("next")
            if not next_url or next_url in seen:
                raise CatalogError(
                    "Paddle catalog pagination is incomplete; refusing creation."
                )
            seen.add(next_url)
            page = self.call("GET", next_url)


def same_purpose(product, plan):
    name = normalized(product.get("name"))
    description = normalized(product.get("description"))
    meta = product.get("custom_data") or {}
    marker = normalized(
        str(meta.get("piksy_plan") or meta.get("plan") or meta.get("kind") or "")
    )
    text = name + description
    return (
        name == normalized(plan.product_name)
        or description == normalized(plan.description)
        or (
            "piksy" in text
            and (
                marker == normalized(plan.kind)
                or (
                    plan.kind == "game_pack"
                    and ("gamepack" in text or "10games" in text)
                )
                or (plan.kind == "plus" and ("plus" in text or "unlimited" in text))
            )
        )
    )


def product_errors(product, plan):
    wanted = {
        "name": plan.product_name,
        "description": plan.description,
        "tax_category": "saas",
        "status": "active",
        "type": "standard",
    }
    return [
        f"{field}: existing={product.get(field)!r}, required={value!r}"
        for field, value in wanted.items()
        if product.get(field) != value
    ]


def price_errors(price, plan, product_id):
    wanted = {
        "name": plan.price_name,
        "product_id": product_id,
        "unit_price": {"amount": plan.amount, "currency_code": "USD"},
        "billing_cycle": plan.cycle,
        "trial_period": None,
        "status": "active",
        "type": "standard",
    }
    errors = [
        f"{field}: existing={price.get(field)!r}, required={value!r}"
        for field, value in wanted.items()
        if price.get(field) != value
    ]
    if price.get("unit_price_overrides"):
        errors.append("unit_price_overrides: unexpected regional prices")
    return errors


def inspect_catalog(products, prices):
    selected, conflicts = {}, []
    for plan in PLANS:
        candidates = [p for p in products if same_purpose(p, plan)]
        if len(candidates) > 1:
            conflicts.append(
                f"{plan.product_name}: multiple matching products {[p['id'] for p in candidates]}"
            )
            continue
        product = candidates[0] if candidates else None
        if product:
            errors = product_errors(product, plan)
            if errors:
                conflicts.append(
                    f"{plan.product_name} Product {product['id']}: " + "; ".join(errors)
                )
        linked = [p for p in prices if product and p.get("product_id") == product["id"]]
        # A specifically branded price on another product is also a conflict.
        wrong_parent = [
            p
            for p in prices
            if "piksy" in normalized(plan.price_name)
            and normalized(p.get("name")) == normalized(plan.price_name)
            and (not product or p.get("product_id") != product["id"])
        ]
        if wrong_parent:
            conflicts.append(
                f"{plan.price_name}: matching price attached to another product {[p['id'] for p in wrong_parent]}"
            )
        if len(linked) > 1:
            conflicts.append(
                f"{plan.product_name}: multiple existing prices {[p['id'] for p in linked]}"
            )
        for price in linked:
            errors = price_errors(price, plan, product["id"])
            if errors:
                conflicts.append(
                    f"{plan.price_name} Price {price['id']}: " + "; ".join(errors)
                )
        selected[plan.kind] = (product, linked[0] if linked else None)
    if conflicts:
        raise CatalogError(
            "Catalog conflicts; no overwrite, deletion, or archival performed:\n"
            + "\n".join(conflicts)
        )
    return selected


def configure(client, *, read_only=False):
    products = client.listing("products")
    prices = client.listing("prices")
    label = "LIVE" if client.environment == "production" else "SANDBOX"
    print(f"Read {label} catalog: {len(products)} products, {len(prices)} prices.")
    initial = inspect_catalog(products, prices)
    if read_only:
        for plan in PLANS:
            product, price = initial[plan.kind]
            print(
                f"{plan.product_name}: Product {'reuse ' + product['id'] if product else 'create'}; Price {'reuse ' + price['id'] if price else 'create'}"
            )
        return None
    records = []
    for plan in PLANS:
        # Recheck before each plan to recover prior partial runs without duplication.
        selected = inspect_catalog(client.listing("products"), client.listing("prices"))
        product, price = selected[plan.kind]
        product_action, price_action = "reused", "reused"
        if product is None:
            product = client.call(
                "POST",
                "/products",
                {
                    "name": plan.product_name,
                    "description": plan.description,
                    "tax_category": "saas",
                },
            )["data"]
            product_action = "created"
            print(f"Created Product: {plan.product_name} ({product['id']}).")
        if product_errors(product, plan):
            raise CatalogError(
                f"Product {product['id']} failed verification; stopped before price creation."
            )
        if price is None:
            # Read prices again after a product write; never blindly repeat a POST.
            selected = inspect_catalog(
                client.listing("products"), client.listing("prices")
            )
            _, price = selected[plan.kind]
        if price is None:
            body = {
                "product_id": product["id"],
                "name": plan.price_name,
                "description": plan.price_name,
                "unit_price": {"amount": plan.amount, "currency_code": "USD"},
                "quantity": {"minimum": 1, "maximum": 1},
            }
            if plan.cycle:
                body["billing_cycle"] = plan.cycle
            # One-time omits billing_cycle; both prices omit trial_period.
            price = client.call("POST", "/prices", body)["data"]
            price_action = "created"
            print(f"Created Price: {plan.price_name} ({price['id']}).")
        records.append(
            {
                "plan": plan,
                "product_id": product["id"],
                "price_id": price["id"],
                "product_action": product_action,
                "price_action": price_action,
            }
        )
    # Authoritative verification uses fresh GETs, not the POST responses.
    for record in records:
        plan = record["plan"]
        product = client.call("GET", "/products/" + record["product_id"])["data"]
        price = client.call("GET", "/prices/" + record["price_id"])["data"]
        errors = product_errors(product, plan) + price_errors(
            price, plan, product["id"]
        )
        if errors:
            raise CatalogError(
                f"Final verification failed for {plan.product_name}: "
                + "; ".join(errors)
            )
    # Detect any competing catalog edits before saving the mappings.
    inspect_catalog(client.listing("products"), client.listing("prices"))
    return records


def save_mapping(records, directory, *, update_env=False, environment="production"):
    label = "LIVE" if environment == "production" else "SANDBOX"
    values, rows = {}, []
    for record in records:
        plan = record["plan"]
        values[plan.product_var] = record["product_id"]
        values[plan.price_var] = record["price_id"]
        billing = "Monthly (1 month)" if plan.cycle else "One-time"
        rows.append(
            f"| {plan.product_name} | {record['product_id']} | {plan.price_name} | {record['price_id']} | {billing} | USD {int(plan.amount) / 100:.2f} | {record['product_action']} / {record['price_action']} |"
        )
    table = (
        "| Product | Product ID | Price | Price ID | Billing type | Amount | Product / Price |\n|---|---|---|---|---|---|---|\n"
        + "\n".join(rows)
    )
    directory.mkdir(parents=True, exist_ok=True)
    mapping = {
        "environment": environment,
        "api_base_url": BASE_URLS[environment],
        "verified_at": datetime.now(timezone.utc).isoformat(),
        **values,
    }
    (directory / "paddle-product-map.json").write_text(
        json.dumps(mapping, indent=2) + "\n", encoding="utf-8"
    )
    content = (
        f"# Piksy Paddle {label} catalog\n\nPaddle {label} catalog configured\n\n"
        + table
        + "\n\n```text\n"
        + "\n".join(f"{k}={v}" for k, v in values.items())
        + "\n```\n\n"
    )
    content += "Free grants 3 games internally; no free Paddle product exists. Game Pack credits 10 games in the application database. Plus enables unlimited creation only while active. Joining, history, and existing results remain independent of paid status. Quantity is a checkout unit, never a games balance.\n\n"
    content += f"Rerun: `.venv/Scripts/python.exe backend/configure_paddle_catalog.py --environment {environment} --update-env`. The script reads both active and archived catalog entries before writing, rejects conflicts, reuses exact matches, and verifies through fresh GETs. A failed/uncertain POST is never blindly retried.\n"
    (directory / "paddle-product-map.md").write_text(content, encoding="utf-8")
    if update_env:
        env_values = {
            **values,
            "PADDLE_PACK_PRICE_ID": values["PADDLE_GAME_PACK_PRICE_ID"],
            "PADDLE_PLUS_PRICE_ID": values["PADDLE_PLUS_MONTHLY_PRICE_ID"],
            "PADDLE_ENV": environment,
        }
        for name, value in env_values.items():
            # Only non-secret IDs and environment are updated. Never set the API key.
            set_key(ROOT / ".env", name, value, quote_mode="never")
    print(f"Paddle {label} catalog configured\n\n" + table)


@contextmanager
def local_run_lock(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as lock:
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise CatalogError(
                "Another catalog setup is running; no API requests were sent."
            ) from None
        try:
            yield
        finally:
            lock.seek(0)
            if os.name == "nt":
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--environment", choices=tuple(BASE_URLS), default="production")
    parser.add_argument("--read-only", action="store_true")
    parser.add_argument(
        "--update-env",
        action="store_true",
        help="Save verified IDs to existing project configuration; never write a key",
    )
    parser.add_argument(
        "--direct",
        action="store_true",
        help="Bypass environment HTTP proxies for this execution only",
    )
    args = parser.parse_args()
    load_dotenv(ROOT / ".env", encoding="utf-8-sig")
    key = os.environ.get("PADDLE_API_KEY", "").strip()
    client = None
    try:
        validate_key(key, args.environment)
        with local_run_lock(ROOT / "artifacts" / "paddle-catalog.lock"):
            client = CatalogClient(
                key, environment=args.environment, direct=args.direct
            )
            records = configure(client, read_only=args.read_only)
            if records:
                save_mapping(
                    records,
                    ROOT / "docs",
                    update_env=args.update_env,
                    environment=args.environment,
                )
        return 0
    except CatalogError as error:
        # Redact even if remote catalog metadata happens to contain the key.
        print(
            f"Paddle {args.environment} catalog NOT configured: "
            + (str(error).replace(key, "[redacted]") if key else str(error))
        )
        return 1
    except Exception as error:  # noqa: BLE001 -- Raw exceptions can embed credentials.
        print(
            f"Paddle {args.environment} catalog NOT configured: unexpected {type(error).__name__}; rerun after checking configuration. No raw exception or credentials logged."
        )
        return 1
    finally:
        if client:
            client.close()


if __name__ == "__main__":
    raise SystemExit(main())
