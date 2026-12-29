# Hotel Rate Comparator (Temporal Workflows)

A full-stack, responsive **Hotel Rate Comparator** orchestrated with **Temporal TypeScript SDK**. It queries two mock hotel suppliers (`Supplier A` and `Supplier B`) **in parallel**, handles transient failures with retries, cancels slow suppliers after **5 seconds**, supports mid-flight **user cancellation**, and deterministically selects the cheapest rate per hotel and overall.

---

## Architecture

```text
hotel-rate-comparator/
├── packages/shared/     # Shared types, deterministic rate comparator, validation, presets
├── apps/api/            # Express API (/api/search-hotels, cancel, status) + Mock Suppliers A & B
├── apps/worker/         # Temporal Worker (workflows.ts + abort-aware activities.ts)
├── apps/web/            # Responsive React + TypeScript + Vite UI
├── tests/
│   ├── unit/            # Rate comparison, tie-breaking, validation tests
│   ├── api/             # Mock supplier & Express REST API tests
│   └── workflow/        # Temporal TestWorkflowEnvironment tests (basic + advanced)
└── docker-compose.yml   # Local Temporal server + PostgreSQL + Temporal Web UI
```

---

## Prerequisites

- **Node.js** `>= 20` (tested on Node `v22.20.0`)
- **npm** `>= 10`
- **Temporal Server** (either via **Docker Compose** or the **Temporal CLI**)

---

## Setup & Local Run

### 1. Install dependencies & configure environment

```bash
npm install
cp .env.example .env
```

*(On Windows PowerShell: `Copy-Item .env.example .env`)*

### 2. Start Temporal Server (choose one)

**Option A — Docker Compose (recommended):**
```bash
docker compose up -d
```
- Temporal gRPC: `localhost:7233`
- Temporal Web UI: `http://localhost:8080`

**Option B — Temporal CLI:**
```bash
temporal server start-dev
```

### 3. Build shared package (first run)

```bash
npm run build:shared
```

### 4. Run Frontend, Backend, and Temporal Worker

**All at once:**
```bash
npm run dev
```

**Or individually in separate terminals:**
```bash
npm run dev:api      # Express API + Mock Suppliers on http://localhost:4000
npm run dev:worker   # Temporal Worker on task queue "hotel-rate-comparator"
npm run dev:web      # React + Vite frontend on http://localhost:5173
```

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/search-hotels` | Starts & executes `hotelRateComparisonWorkflow`. Body: `{ city, checkIn, checkOut, workflowId?, simulationMode? }`. |
| `POST` | `/api/search-hotels/:workflowId/cancel` | Requests graceful cancellation of an in-flight workflow. |
| `GET` | `/api/search-hotels/:workflowId/status` | Returns execution status and live `getProgress` query output. |
| `GET/POST` | `/supplierA/hotels` | Mock Supplier A returning `{ hotelId, name, price }[]`. |
| `GET/POST` | `/supplierB/hotels` | Mock Supplier B returning `{ hotelId, name, price }[]`. |
| `POST` | `/api/simulations/reset` | Resets transient failure counters used for retry simulations. |
| `GET` | `/health` | API and Temporal connection health check. |

### Mock Supplier Simulation Parameters
Both supplier endpoints accept query or JSON body parameters:
- `simulationMode`: `normal`, `supplierA_cheaper`, `supplierB_cheaper`, `same_rate`, `supplierA_fails`, `both_fail`, `supplierA_empty`, `supplierB_empty`, `both_empty`, `supplierA_slow`, `supplierB_slow`, `both_slow`, `supplierA_timeout`, `supplierA_flaky_retry`
- Overrides: `delayMs`, `shouldTimeout`, `empty`, `alwaysFail`, `failCount`, `flatPrice`, `priceMultiplier`, `priceOffset`, `errorStatus`, `errorMessage`

---

## Scripts & Testing

```bash
npm run typecheck      # Type-check all workspaces
npm run build          # Build shared, api, worker, and web
npm test               # Run all Jest tests (unit + API + Temporal workflows)
npm run test:unit      # Unit tests only
npm run test:api       # Express API & mock supplier tests
npm run test:workflow  # Temporal TestWorkflowEnvironment tests
```

### Test Coverage Summary

| Suite | Scenarios Covered |
| --- | --- |
| **Unit (`tests/unit/compare.test.ts`)** | A cheaper, B cheaper, tie-break to A, single empty/null, both empty, multi-hotel sorting, duplicate ID deduping, request validation, INR formatting |
| **API (`tests/api/api.test.ts`)** | GET/POST mock suppliers, empty/5xx/delay simulations, transient fail 2x then succeed, validation 400, Temporal execution, cancel endpoint, Temporal unavailable 503 |
| **Workflow (`tests/workflow/workflow.test.ts`)** | Supplier A cheaper, Supplier B cheaper, same-rate deterministic tie-break (A), A fails / B succeeds, both fail, one empty, both empty (`"No hotels found"`), slow supplier `>5s` cancelled & fast result returned, A fails 2x then succeeds via retry policy, user cancels mid-way (`CANCELLED`) |

---

## Known Limitations & Assumptions

1. **Mock Catalog & Currency:** Hotel catalogs are deterministic in-memory datasets priced in INR (`₹`). Unknown cities receive generated placeholder properties so any city query works.
2. **Tie-Breaking Rule:** When both suppliers return the exact same price for a hotel, `supplierA` is selected deterministically.
3. **Slow Supplier Cancellation:** The default per-supplier workflow deadline is `5000ms` (`SUPPLIER_TIMEOUT_MS`). Activity `startToCloseTimeout` is set higher (`15s`) so the workflow explicitly cancels slow activities via Temporal `CancellationScope` + `AbortSignal` at `5s`.
4. **Retry Policy:** Activities retry up to `3` attempts (`initialInterval: 200ms`, `backoffCoefficient: 2`, `maximumInterval: 1s`), allowing 2 transient failures to recover well inside the `5s` deadline.
5. **Temporal Requirement:** `/api/search-hotels` always executes against a real Temporal server (no fake in-memory bypass). If Temporal is stopped, the API responds with HTTP `503` and setup instructions.
6. **In-Memory Failure Counters:** The mock suppliers store transient `failCount` attempts in memory; restart the API or call `POST /api/simulations/reset` to clear them.



---

## Submission Notes

- Keep git history clean with meaningful commits (do **not** commit `.env` or secrets):
  ```bash
  git init
  git add .
  git commit -m "feat: implement hotel rate comparator with Temporal workflows"
  ```
