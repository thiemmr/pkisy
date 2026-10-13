# Piksy Paddle SANDBOX catalog

Paddle SANDBOX catalog configured

| Product | Product ID | Price | Price ID | Billing type | Amount | Product / Price |
|---|---|---|---|---|---|---|
| Piksy Game Pack | pro_01m3semvfwrmffyxwp87t63f4a | 10 Games | pri_01m3semwv92tr7t1qs0937jb3t | One-time | USD 4.99 | reused / reused |
| Piksy Plus | pro_01m3semyac1g76kqff79yc33pz | Piksy Plus Monthly | pri_01m3sen0f8t2s900h13pb4scjt | Monthly (1 month) | USD 9.99 | reused / reused |

```text
PADDLE_GAME_PACK_PRODUCT_ID=pro_01m3semvfwrmffyxwp87t63f4a
PADDLE_GAME_PACK_PRICE_ID=pri_01m3semwv92tr7t1qs0937jb3t
PADDLE_PLUS_PRODUCT_ID=pro_01m3semyac1g76kqff79yc33pz
PADDLE_PLUS_MONTHLY_PRICE_ID=pri_01m3sen0f8t2s900h13pb4scjt
```

Free offers 1 guest game, then 2 additional games upon Google account creation, for a lifetime account total of 3 including claimed guest usage. No free Paddle product exists. Game Pack credits 10 games in the application database. Plus enables unlimited creation only while active. Joining, history, and existing results remain independent of paid status. Quantity is a checkout unit, never a games balance.

Rerun: `.venv/Scripts/python.exe backend/configure_paddle_catalog.py --environment sandbox --update-env`. The script reads both active and archived catalog entries before writing, rejects conflicts, reuses exact matches, and verifies through fresh GETs. A failed/uncertain POST is never blindly retried.
