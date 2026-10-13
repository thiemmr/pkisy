# Configure Piksy's Paddle Sandbox catalog

Status: Paddle SANDBOX catalog configured. Two products and two prices were created and verified through fresh API reads. A second execution reused all four resources without creating duplicates. Verified IDs are saved in `paddle-product-map.md`, `paddle-product-map.json`, and the project's existing configuration.

The existing application stores creation entitlements in `BillingWallet` and `BillingSubscription`. This setup does not alter those rules, create a Free product, or treat Paddle quantity as a games balance.

| Product | Price | Currency | Amount in minor units | Billing cycle | Trial |
|---|---|---|---|---|---|
| Piksy Game Pack | 10 Games | USD | `"499"` | None (one-time) | None |
| Piksy Plus | Piksy Plus Monthly | USD | `"999"` | 1 month | None |

Both products use the `saas` tax category and the exact descriptions specified for Piksy. No annual plan or other product is created.

## Run

Set a Sandbox API key in `PADDLE_API_KEY`, either in the process environment or the project root `.env`. Do not paste keys into commands, code, logs, documentation, or `.env.example`. The commands below explicitly select `https://sandbox-api.paddle.com`, with `Authorization: Bearer` and `Paddle-Version: 1` headers. A key from a different environment is rejected before sending any request.

Read-only preflight:

```powershell
.venv/Scripts/python.exe backend/configure_paddle_catalog.py --environment sandbox --read-only
```

Create missing resources, verify them with fresh GET requests, and save IDs:

```powershell
.venv/Scripts/python.exe backend/configure_paddle_catalog.py --environment sandbox --update-env
```

The script lists all Products and Prices, including archived entries and every pagination page, before the first write. Same-name or same-purpose products with different settings, archived matches, conflicting prices, and ambiguous duplicates stop creation without updating, deleting, or archiving anything. Exact matches are reused. A local process lock prevents simultaneous setup runs. A failed POST is not automatically retried; a subsequent run first reads the catalog to recover any already-created resource.

If an environment HTTP proxy is unavailable, `--direct` bypasses it for this run only.

Only after successful API verification, these files are generated:

- `docs/paddle-product-map.md`: product/price IDs, billing type, amount, and created/reused outcomes.
- `docs/paddle-product-map.json`: environment, verification time, and the four real Paddle IDs.

`--update-env` writes only non-secret IDs and `PADDLE_ENV=sandbox` to the existing project `.env`. It also supplies the existing application's `PADDLE_PACK_PRICE_ID` and `PADDLE_PLUS_PRICE_ID` aliases. It never writes `PADDLE_API_KEY`, client tokens, or webhook secrets. Completing the catalog does not by itself configure the client-side checkout or a webhook notification destination.

API references: [Products](https://developer.paddle.com/api-reference/products/list-products/), [Prices](https://developer.paddle.com/api-reference/prices/list-prices/), [Create product](https://developer.paddle.com/api-reference/products/create-product/), [Create price](https://developer.paddle.com/api-reference/prices/create-price/).
