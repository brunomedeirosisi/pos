# POS Starter (Web + API + Agent) – DBF Migration Ready

A minimal, production-lean starter for a **POS Web** with:
- **Backend**: Node.js + Express + TypeScript + `pg` (PostgreSQL)
- **Frontend**: React + TypeScript + Vite (PWA-ready)
- **Windows print agent**: outbound HTTPS worker for store installations; legacy loopback HTTP stub available for development
- **Infra**: Docker Compose (Caddy reverse proxy with internal TLS, API, Postgres, Redis)

Phase-zero controls, confirmed business rules, test evidence and upgrade/rollback notes: [implementation record](docs/technical-audit/06-contexto-e-fase-zero.md).

Docker validation and checkout settlement fixes: [test guide](docs/testing-docker.md) and [follow-up evidence](docs/technical-audit/20-validacao-docker-e-correcoes.md).

Concurrent HTTP measurements with synthetic disposable data: [phase-six implementation and remaining work](docs/technical-audit/18-fase-seis-primeiro-corte.md) and [reproduction guide](docs/performance/phase6-http-benchmark.md).

Effective lint and controlled failures: [phase-five implementation and remaining work](docs/technical-audit/16-fase-cinco-primeiro-corte.md).

Complete payment history reports: [phase-four implementation and remaining work](docs/technical-audit/14-fase-quatro-primeiro-corte.md).

Checkout money and quantity precision: [phase-three implementation and remaining work](docs/technical-audit/12-fase-tres-primeiro-corte.md).

Sale date selection, validation and calendar/timezone rules: [sale date guide](docs/sale-date.md).

Chronological sales/payment histories, automatic synchronization across sessions, stable pagination, PT-BR/EN and deployment: [history synchronization](docs/history-synchronization.md).

Automatic checkout seller and individual user links inside permission roles: [user seller guide](docs/user-sellers.md).

Legacy import isolation: [phase-two implementation and remaining work](docs/technical-audit/10-fase-dois-primeiro-corte.md).

Backup durability and coordination: [phase-one implementation](docs/technical-audit/08-fase-um-primeiro-corte.md) and [operational runbook](docs/backup-restore-runbook.md).

## Instalação em loja Windows (2 caixas / impressoras por caixa)

O instalador oferece **Nuvem**, com ou sem impressora Windows, para conectar os caixas a um servidor HTTPS já publicado. O pacote leve POS-Nuvem dispensa Docker na loja; veja [o guia de Nuvem](docs/instalacao/NUVEM.md). Para hospedar os serviços dentro da loja, há os modos: **Principal** (serviços Docker, banco, HTTPS e agente Windows) e **Terminal** (navegador e pareamento). As imagens prontas e o runtime estão no pacote; a loja não compila código nem executa seeds demonstrativos.

- [Modo Nuvem: servidor externo, instalação dos caixas e migração](docs/instalacao/NUVEM.md)
- [Publicar o localhost na internet para testes: Windows, túnel HTTPS e solução de erros](docs/instalacao/TESTE-INTERNET.md)
- [Guia completo de instalação e operação](docs/instalacao/USO.md)
- [Impressora por caixa, pareamento e manutenção](docs/instalacao/IMPRESSORAS.md)
- [Arquitetura, build, segurança, atualização e recuperação assistida](docs/instalacao/TECNICO.md)
- [Checklist de homologação física e operacional](docs/instalacao/HOMOLOGACAO.md)
- [Registro do instalador inicial](docs/technical-audit/22-instalador-windows.md)
- [Impressoras por caixa e evidências da evolução](docs/technical-audit/24-impressoras-por-caixa.md)
- [Implementação e evidências do Modo Nuvem](docs/technical-audit/26-instalador-nuvem.md)
- [Pacotes store.5: estoque, atualização e evidências](docs/technical-audit/29-atualizacao-instaladores-store5.md)
- [Pacotes store.6: históricos, pagamentos e evidências](docs/technical-audit/30-atualizacao-instaladores-store6.md)

Para gerar o pacote no Windows com Docker Linux/amd64:

```powershell
./infra/installer/Build-Installer.ps1 -Version '1.0.0-store.6' -CompatibleFrom '1.0.0-store.5'
# Cliente Nuvem: Windows, sem Docker no build ou nos caixas
./infra/installer/Build-CloudInstaller.ps1 -Version '1.0.0-store.6'
```

Distribua o ZIP inteiro de `artifacts/POS-Loja-<versão>.zip` por canal confiável com seu SHA256. Extraia e abra `Instalar-POS.exe` no Caixa 1. O instalador gera `Terminal-POS` para o Caixa 2. A inicialização automática ocorre após login na conta Windows da instalação. Consulte os guias para os pré-requisitos de rede, Docker, impressora e backup externo e os gates de produto ainda pendentes antes de vendas reais.

## Quickstart (desenvolvimento)

```bash
# 1) Node 24.21.0: generate unique local credentials without printing them
node infra/setup-dev-env.mjs

# 2) docker compose up (first build takes a bit)
docker compose up --build
```

Then open: `https://pos.localhost/`

Para compartilhar essa instalação temporariamente pela internet, siga [o roteiro de teste com Cloudflare Tunnel](docs/instalacao/TESTE-INTERNET.md). Ele cobre duas janelas PowerShell, CA local, URL pública, CORS, diagnóstico e encerramento; usa o Compose de desenvolvimento da raiz.

> The initial certs are generated by **Caddy** with **internal TLS**. Your browser may require trusting the local CA on first run.

### Local HTTPS Without Cost

For `https://pos.localhost`, a public/free CA certificate is **not** viable because `localhost` is not a publicly validated domain.
The supported approach in this project is:

1. Start the stack:
```bash
docker compose up -d reverse-proxy
```
2. Trust the local Caddy development CA on Windows:
```powershell
powershell -ExecutionPolicy Bypass -File .\infra\install-dev-certificate.ps1
```

This installs the generated Caddy root certificate into `Cert:\CurrentUser\Root`, which removes `NET::ERR_CERT_AUTHORITY_INVALID` for `https://pos.localhost`.

To remove it later:
```powershell
powershell -ExecutionPolicy Bypass -File .\infra\remove-dev-certificate.ps1
```

### Services

- **reverse-proxy**: Caddy at `https://pos.localhost`
- **api**: Node/Express at `http://api:8080` (proxied by Caddy)
- **frontend**: unprivileged Nginx at `http://frontend:8080` (proxied by Caddy)
- **db**: PostgreSQL 16 with initial schema (`sql/init.sql`)
- **redis**: Redis 7 (required by the legacy import worker embedded in the API)
- **agent**: local peripherals stub (runs on host or separate machine; not in compose by default).

### Endpoints

- `GET /api/v1/health` – health check
- `GET /api/v1/metrics` – Prometheus metrics (`METRICS_TOKEN` is mandatory in production; send it as `x-metrics-token`)
- `GET /api/v1/products` – list products
- `POST /api/v1/products` – create product
- `GET /api/v1/products/:id` – get product
- `PATCH /api/v1/products/:id` – update product

### Generated Product and Customer Codes

- New products and customers no longer expose a manually entered legacy identifier in the creation flow.
- The API generates a unique incremental numeric code automatically from the current database state.
- For compatibility with existing imports and reports, the generated value is still persisted in `legacy_code`.

### Authentication Bootstrap

- Fresh databases no longer create a predictable default administrator account.
- To create the first administrator safely, set these three env vars together before starting the API:
  - `BOOTSTRAP_ADMIN_EMAIL`
  - `BOOTSTRAP_ADMIN_PASSWORD`
  - `BOOTSTRAP_ADMIN_FULL_NAME`
- The API will create that admin user once if the email does not exist yet.
- After the first successful start, remove those env vars from the environment or `.env`.

### Browser Authentication

- The web application now uses an `HttpOnly` session cookie instead of persisting the JWT in `localStorage`.
- Browser requests keep using `credentials: include`; the frontend no longer needs to attach `Authorization` manually.
- The backend still accepts `Bearer` tokens for non-browser clients and automated tests.
- Cookie settings are configurable through:
  - `AUTH_COOKIE_NAME`
  - `AUTH_COOKIE_MAX_AGE_SECONDS`

### Observability

- Each request now receives an `x-request-id` correlation id (reused when client sends one).
- API logs are structured (JSON via `pino`) and include request id, route template, latency, and status code.
- Prometheus metrics are exposed on `/api/v1/metrics` with default process/runtime counters plus HTTP request metrics.
- In production, set `METRICS_TOKEN` and send it through header `x-metrics-token`.

### Customer Payment & Debt Management

- Global customer payment history with date, receiving-user and customer filters, receipt viewing/printing and audited cancellation restricted to Admin/Manager: [operation and API guide](docs/payment-history.md).
- Register customer payments with balance validation, view history with filters/sorting, and print receipts or full history reports from the frontend.
- API additions:
  - `GET /api/v1/customers/{id}/payments` – history + summary (supports `start_date`, `end_date`, `method`, `sort`)
  - `POST /api/v1/customers/{id}/payments` – registers payment and returns updated balances
  - `GET /api/v1/customers/{id}/payments/report` – printable history with totals/company header
  - `GET /api/v1/customers/{customerId}/payments/{paymentId}/receipt` – receipt payload with previous/new balance
- Configure company header on receipts/reports via `COMPANY_NAME`, `COMPANY_ADDRESS`, `COMPANY_TAX_ID` in your environment.

### Product Stock

Admin and Manager profiles with `stock:adjust` can make audited manual stock adjustments with a required reason, explicit confirmation, conflict detection and immutable history in PT-BR/EN. New quantities and opening stock use whole units. Other profiles retain their existing stock-read access through product details/history. See [manual stock adjustments](docs/manual-stock-adjustments.md) for permissions, concurrency, API and deployment.

The product catalog list and its existing modal display **Estoque atual / Current stock** in PT-BR and EN, with localized separators and up to three decimal places. Product creation accepts an initial quantity, defaulting to zero, and atomically saves its operational stock entry with the product; existing-product editing shows the computed quantity as read-only. Imported products start from `PRODUTO.DBF.ESTO_PROD`; historical movements are reconciled to avoid counting them twice, and subsequent operational movements retain their effect. The quantity uses the same calculation as the critical-stock dashboard. Native products without movements show zero. See [product stock](docs/product-stock.md) for creation, the import migration, repair of existing imports and tests. No seed change is required.

### Automatic Backup Scheduling

Backup & Restore supports a persisted daily schedule, a fixed 24-hour picker, the store database time zone, and paginated manual/automatic execution history in PT-BR/EN. Scheduling starts disabled; configuration requires `system:backup:schedule` or `*`. The backend catches up once after downtime and reuses managed backup locks, integrity, replica and retention controls across instances. Installation preferences and automatic execution receipts survive business-data restore. See [backup scheduling](docs/backup-scheduling.md).

### Sales Receipt Printing

- `PRINT_MODE=browser` opens the existing receipt page and native browser print dialog, without a local agent or queue job. `direct` and `queue` remain available for their existing integrations.

- POS checkout now collects payment method, amount paid, and change before saving the sale.
- Checkout starts without a payment method selected and keeps base prices until the operator chooses one. Confirmation requires a selection. The UI and receipts support PT-BR and EN.
- Sale persistence no longer trusts browser-submitted item prices or totals:
  - the API recalculates each item price from the product catalog before saving;
  - product cards and the cart use `product.price_base`; selecting **À vista / Cash** (`cash`) at checkout uses `product.price_cash`;
  - card, bank transfer, other, credit, and credit with down payment use `price_base`; when the preferred price is missing, the other configured price is used (zero remains a valid price);
  - whenever the other price is used, the cart/checkout shows a persistent PT-BR/EN notice with the product, missing price, price used and amount per unit;
  - changing the payment method recalculates item prices, subtotal, total, amount paid, change, and outstanding balance while preserving the entered discount;
  - subtotal, total, pending amount, and change are normalized on the server.
- Completed sales now write aggregated `stock_movement` rows per product with `type = 'venda'`.
- Cancelling a sale writes the inverse `stock_movement` entries with `type = 'entrada'`, keeping operational stock and the critical-stock dashboard consistent.
- Cancelling a sale is now blocked when it would leave a customer with credit balance from prior on-account payments, preserving receivables consistency.
- Role discount limits are enforced as percentages of the recalculated subtotal, matching the admin UI label.
- The checkout order number remains optional; leaving it blank no longer blocks the sale submission.
- Customer checkout shows debt after the sale. Only credit sales add unpaid amounts; immediate payments and change leave previous debt intact.
- The confirmed customer balance is saved atomically and printed in PT-BR/EN. Reprints retain that snapshot; older sales without a snapshot show it as unavailable.
- Completed sales can print a receipt immediately or finish without printing.
- Reprinting is available from sales history and sale details.
- A matrix-friendly plain-text receipt endpoint is available at:
  - `GET /api/v1/sales/{id}/receipt`
  - `POST /api/v1/sales/{id}/receipt/print`
- Operational details: `docs/sales-receipts.md`
- For Docker deployments, the API expects a host print agent by default:
  - `PRINT_AGENT_URL=http://host.docker.internal:9222/print`

### Legacy Import (Phase 5)

- Supports DBF/DBT files and ZIP/ARJ archives, including ARJ content with a `.zip` filename. API images bundle a pinned 7-Zip decoder; extraction keeps the existing archive limits and overwrite gate. See [formats and operation](docs/legacy-import-phase5.md).
- Queue is persistent (`Redis + BullMQ`) with retry and DLQ.
- Import status now includes stage checkpoints.
- The import screen provides PT-BR/EN upload activity, live stage progress, automatic retry feedback and a persistent final result with record counts, discrepancy warnings and a reconciliation download. Status connection errors preserve progress and allow retrying the check. See [operation and feedback details](docs/legacy-import-phase5.md).
- Versioned reconciliation reports:
  - `GET /api/v1/admin/import/legacy/{sessionId}/report` (CSV)
  - `GET /api/v1/admin/import/legacy/{sessionId}/report.json` (JSON v1)
- Legacy import schema must be applied via versioned migrations (`backend/sql/migrations`), not by runtime table creation.

### Executive Dashboard KPIs

- New management dashboard API under `GET /api/v1/dashboard/*` with global filters and widget-oriented endpoints.
- Includes summary KPIs, customer KPIs, critical stock, top product, categories, sales-by-day, peak hours, seller ranking, and product ABC.
- The critical stock widget now reflects POS checkout and sale cancellation flows because those operations persist stock movements automatically.
- Implementation and formulas documented in:
  - `docs/dashboard-executive-kpis.md`

### PWA & Offline

This starter registers a basic service worker and includes a `manifest.webmanifest`. Extend `src/sw.ts` and caching strategy.

### Visual Design System

- The application now follows the Magazine Medeiros visual baseline (sidebar/topbar shell, brand palette, Inter typography, standardized UI primitives).
- Reference implementation details: `docs/design-system-visual-remodel.md`.
- Brand assets in use:
  - `frontend/public/assets/branding/logo.png`
  - `frontend/public/favicon.svg`


### Migration (DBF → Staging → Core)

- Place your **staging CSVs** in `backend/sql/staging/` and craft `backend/sql/migrate_staging.sql`.
- Use `backend/scripts/etl.ts` as the starting point for pipeline steps (CSV→staging→core).

---

## Scripts

```bash
# backend
cd backend
npm i
npm run dev          # local dev outside docker
npm run db:init      # apply init.sql to local DB (requires POSTGRES_* envs)
npm run migrate      # apply versioned migrations from backend/sql/migrations

# frontend
cd frontend
npm i
npm run dev
```

---

## Notes

- This is a **starter**. You will add authentication (JWT/refresh), RBAC, more entities, tests, and robust printing/TEF integrations.
- For local printing, run the **agent** on the PDV machine:
  ```bash
  cd agent
  npm i
  npm start
  ```
  By default, Docker Compose points the API container to `http://host.docker.internal:9222/print`.

### Validation with Docker

Use Node 24.21.0 and Docker Compose (verified with 5.5.1). This command runs backend, frontend, agent, integration/regression suites, measurement controls, lint/typechecks/builds, synthetic seed checks, image smoke and backup recovery:

```powershell
node infra/test-disposable.mjs --docker --images --backups --seeds
```

Test dependencies are installed from the lockfiles inside dedicated Docker images; no local npm installation or node_modules is needed. The harness recreates only `pos-phase0-tests` and, with `--seeds`, `pos-seed-tests`. Their PostgreSQL data uses tmpfs, published ports use dynamic loopback bindings, and the harness removes their containers, networks and volumes afterward. [Test guide and scope](docs/testing-docker.md).

The original host-runner mode remains available without `--docker` and requires local test dependencies and `NPM_CLI` pointing to npm/bin/npm-cli.js. Restore and legacy overwrite remain disabled by default pending recovery validation. Applying the authentication migration invalidates previous stateless sessions; operators must sign in again.

A paginação compartilhada das listagens, os contratos de leitura e o inventário de telas estão em [docs/pagination.md](docs/pagination.md).

Seletores de registros usam busca e rolagem infinita em PT-BR/EN, com lotes configuráveis e seleções preservadas: [comportamento, inventário e limites](docs/infinite-selects.md). A paginação de tabelas e históricos permanece independente.

A página de clientes apresenta indicadores globais da carteira e saldo devedor por cliente para Admin/Gerente, reutilizando a fonte financeira dos detalhes: [regras, acesso e atualização](docs/customer-portfolio.md).

O Dashboard possui uma aba **Pagamentos / Payments** com recebimentos, estornos por data, gráficos, rankings, posição atual da carteira e exportação Excel: [regras financeiras, acesso, migração e limitações](docs/dashboard-payments.md).

O PDV aceita somente quantidades inteiras positivas em novas vendas: [quantidades de venda](docs/sales-quantities.md).
