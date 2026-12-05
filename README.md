<div align="center">

<img src="docs/screenshots/home.webp" alt="ProShop storefront home page" width="100%" />

# ProShop

**A production-grade e-commerce platform for electronics, with an AI shopping advisor built in.**

Customers browse a fast, animated storefront, pay securely with Stripe, save items to their account and ask
an AI advisor for recommendations in plain English. Every answer comes from the store's live catalog, with
real prices and stock, so it never suggests something the shop doesn't sell. The whole platform goes to AWS
with one command and comes down with another.

<p>
  <a href="https://github.com/rifatislamzeemshaurov/proshop/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/rifatislamzeemshaurov/proshop/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Python" src="https://img.shields.io/badge/Python-3.14-3776AB?logo=python&logoColor=white" />
  <img alt="Django" src="https://img.shields.io/badge/Django-6.1-092E20?logo=django&logoColor=white" />
  <img alt="Django REST Framework" src="https://img.shields.io/badge/DRF-3.18-A30000?logo=django&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white" />
  <img alt="Stripe" src="https://img.shields.io/badge/Stripe-payments-635BFF?logo=stripe&logoColor=white" />
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white" />
  <img alt="Qdrant" src="https://img.shields.io/badge/Qdrant-vector%20search-DC244C?logo=qdrant&logoColor=white" />
  <img alt="OpenAI" src="https://img.shields.io/badge/OpenAI-gpt--4o--mini-412991?logo=openai&logoColor=white" />
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white" />
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white" />
  <img alt="AWS ECS Fargate" src="https://img.shields.io/badge/AWS-ECS%20Fargate-FF9900?logo=amazonecs&logoColor=white" />
  <img alt="Amazon RDS" src="https://img.shields.io/badge/Amazon-RDS-527FFF?logo=amazonrds&logoColor=white" />
  <img alt="CloudFront" src="https://img.shields.io/badge/CloudFront-8C4FFF?logo=amazonaws&logoColor=white" />
  <img alt="Terraform" src="https://img.shields.io/badge/Terraform-844FBA?logo=terraform&logoColor=white" />
</p>

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Security](#security) · [Getting started](#getting-started) · [Testing](#testing) · [Deploy](#deployment) · [Architecture guide](docs/ARCHITECTURE.md) · [Deployment guide](DEPLOYMENT.md)

</div>

---

<table align="center">
  <tr>
    <td align="center" width="20%">💳<br/>Payments<br/><b>Stripe, verified server-side</b></td>
    <td align="center" width="20%">🤖<br/>AI advisor<br/><b>Answers from the live catalog</b></td>
    <td align="center" width="20%">🔐<br/>Security<br/><b>Argon2id, JWT, CSP, rate limits</b></td>
    <td align="center" width="20%">🚀<br/>Deploy / teardown<br/><b>1 command each</b></td>
    <td align="center" width="20%">✅<br/>Tests<br/><b>168 automated, in CI</b></td>
  </tr>
</table>

## Features

| | |
|---|---|
| 🛍️ **Full storefront** | Live catalog with categories, search and pagination; product pages with reviews that load a few at a time; a bag that survives reloads; order history. |
| 💳 **Stripe checkout** | Prices always come from the database. An order is marked paid only after Stripe confirms the exact amount (by API or signed webhook), and a payment for an item that sold out meanwhile is refunded automatically. |
| 🤖 **AI shopping advisor** | Retrieval-augmented chat: vector search in Qdrant with budget and in-stock filters, plus keyword matching, then a grounded reply that may only mention the products it was given. Falls back to a template answer if the LLM is unavailable. |
| ❤️ **Save for later** | Saved items live on the customer's account and sync across devices; one click moves them back to the bag. |
| 👤 **Accounts** | Sign-up with emailed activation, sign-in, password reset by email, and profile changes (a new email address is confirmed before it takes effect). |
| 📊 **Admin dashboard** | Revenue, orders to deliver, low stock, product management with photo upload, and user management. Django's admin remains at `/django-admin/`. |
| 🔐 **Security first** | Two-step sign-in (authenticator app) for admins, Argon2id passwords, 15-minute in-memory access tokens with an HttpOnly refresh cookie, per-page Content-Security-Policy, account lockout, scoped rate limits and signed single-use email links. |
| ⚡ **Fast by design** | Every page is pre-rendered and served from CloudFront; responsive WebP images; CSS-only animations that run off the main thread, with a lighter mode for devices without a GPU. |
| ☁️ **Production AWS stack** | CloudFront, S3, ALB, ECS Fargate, RDS PostgreSQL in private subnets, SES email, secrets in SSM, all in Terraform and tested offline. |
| 📈 **Scales with traffic** | Both services add and remove copies automatically (CPU and requests per copy), extra copies on Fargate Spot, per-visitor limits at the edge with AWS WAF, a database connection budget checked at plan time, CloudWatch alarms and a dashboard. |
| 🚀 **One-command deploy and teardown** | Builds the site and both container images, applies Terraform, uploads, waits for healthy services (with automatic rollback) and smoke-tests the live domain. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/catalog.webp" alt="Catalog with category filters and product cards" /></td>
    <td width="50%"><img src="docs/screenshots/product.webp" alt="Product page with rating, price and add to bag" /></td>
  </tr>
  <tr>
    <td align="center"><b>Shop everything.</b> Live catalog, category filters, stock badges.</td>
    <td align="center"><b>Product pages.</b> Reviews, ratings, save for later, add to bag.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/advisor.webp" alt="AI advisor recommending headphones under a budget" /></td>
    <td width="50%"><img src="docs/screenshots/bag.webp" alt="Bag drawer with items, quantities and checkout" /></td>
  </tr>
  <tr>
    <td align="center"><b>AI advisor.</b> Plain-English questions, real products and prices, one-click add.</td>
    <td align="center"><b>The bag.</b> Quantities checked against live stock, save for later, Stripe checkout.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/admin.webp" alt="Admin dashboard with revenue, orders and low stock" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Admin dashboard.</b> Revenue, recent orders, low stock, products and users in one place.</td>
  </tr>
</table>

## Architecture

```mermaid
flowchart LR
    U([Browser]) -->|HTTPS| CF[CloudFront<br/>+ edge function + WAF]
    CF -->|static pages| S3F[(S3<br/>storefront)]
    CF -->|/images/*| S3M[(S3<br/>product photos)]
    CF -->|/api/*, /django-admin/*| ALB[Application<br/>Load Balancer]
    ALB --> API[Django API<br/>ECS Fargate, autoscaled]
    ALB -->|/api/chat| ADV[AI advisor<br/>ECS Fargate, autoscaled]
    API --> RDS[(RDS PostgreSQL<br/>private subnets)]
    API --> S3M
    API --> SES[Amazon SES]
    API <--> STRIPE[Stripe]
    ADV -->|catalog sync| API
    ADV --> Q[(Qdrant Cloud)]
    ADV --> LLM[LLM API]
```

- **Single origin.** CloudFront serves the site and routes the API, so there is no CORS surface. The
  `*.cloudfront.net` hostname 301-redirects to the custom domain at the edge.
- **No frontend server.** Every page is pre-rendered and served from the CDN; dynamic data comes from the API.
- **Private backend.** The load balancer accepts only CloudFront's address ranges *and* a secret origin header;
  the database has no route to the internet.

Request flows (checkout, authentication, the advisor's retrieval pipeline), the data model and the design
decisions behind them are in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Tech stack

| Layer | Technologies |
|---|---|
| Storefront | Next.js 16 (App Router, static export), React 19 + React Compiler, TypeScript, Tailwind CSS 4, Stripe Elements |
| API | Python 3.14, Django 6.1, Django REST Framework, SimpleJWT, psycopg 3 (connection pool), Pillow, boto3 |
| AI advisor | FastAPI, Qdrant, FastEmbed (`BAAI/bge-small-en-v1.5`, ONNX), OpenAI-compatible chat completions |
| Data | PostgreSQL 17 (RDS, encrypted), S3 (photos), Qdrant Cloud (vectors) |
| Infrastructure | Terraform, AWS: CloudFront, CloudFront Functions, WAF, S3, ALB, ECS Fargate (+ Spot), Application Auto Scaling, ECR, RDS, SES, ACM, Route 53, SSM, CloudWatch, SNS |
| Delivery | Docker (multi-stage, non-root), GitHub Actions, PowerShell + Bash deploy scripts |

## Security

- **Passwords:** Argon2id at OWASP parameters; Django's validators (length, common, numeric, similarity).
- **Admin two-step sign-in:** every admin signs in with a TOTP code (RFC 6238, any authenticator app) or a
  single-use recovery code, on the dashboard and `/django-admin/`. Codes can't be replayed, wrong codes lock
  the account for 15 minutes, and admin access is checked against the current authenticator on every request,
  so resetting it ends that admin's sessions at once.
- **Sessions:** 15-minute access token held only in memory; refresh token in an `HttpOnly`, `Secure`,
  `SameSite=Strict` cookie. Sign-out revokes it server-side; a password change signs out every device.
- **Abuse limits:** per-account lockout after repeated failed sign-ins, scoped rate limits on every sensitive
  endpoint, and a cap of 4 emails per mailbox per hour.
- **Email links:** signed, expiring (30 min for resets), single-use, with the token after `#` so it never
  reaches server logs or `Referer` headers. Sign-up and reset never reveal whether an account exists.
- **Payments:** prices always come from the database; an order is marked paid only after Stripe confirms
  the exact amount (via API or signed webhook); payments for items that sold out meanwhile are refunded.
- **Uploads:** only real JPEG/PNG/WebP images, re-encoded to WebP under a random name, stripping anything
  embedded in the original.
- **Browser:** a per-page Content-Security-Policy listing the exact script hashes, plus HSTS, frame denial and
  `nosniff`.
- **AWS:** secrets in encrypted SSM Parameter Store (never in images or task definitions); containers run
  as a non-root user with all Linux capabilities dropped; private, encrypted buckets and database.

## Getting started

**Prerequisites:** [uv](https://docs.astral.sh/uv/) (it installs Python 3.14 for you) and Node.js 20+.

### 1. Configure

All configuration lives in a single `.env` next to `manage.py`. [`.env.example`](.env.example) documents every
setting; nothing else holds a key, and the file never enters git or a container image.

```bash
git clone https://github.com/rifatislamzeemshaurov/proshop.git
cd proshop
cp .env.example .env
```

Then fill in `.env`:

| Setting | Needed locally? | |
|---|---|---|
| `DJANGO_SECRET_KEY` | **yes** | generate one: `python -c "import secrets; print(secrets.token_urlsafe(64))"` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | recommended | the first run creates this admin account (dashboard at `/admin`) |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` | for checkout | Stripe **test** keys; without them checkout explains that payments are unavailable |
| `OPENAI_API_KEY` | optional | without it the advisor answers with grounded template replies |
| `QDRANT_URL`, `QDRANT_API_KEY` | optional | without them the advisor uses an embedded local vector store |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | optional | without them activation and reset emails are printed in Django's terminal |

`DJANGO_DEBUG=True` is already set in the template for local development.

### 2. Run (three terminals, each starting from the project root)

```bash
# API on http://127.0.0.1:8000
uv venv --python 3.14 .venv
uv pip install -r requirements.txt
.venv/bin/python manage.py bootstrap      # database, starter catalog, admin account  (Windows: .venv\Scripts\python)
.venv/bin/python manage.py runserver
```

```bash
# AI advisor on http://127.0.0.1:8001 (the first start downloads a small embedding model)
cd advisor
uv venv --python 3.14 .venv && uv pip install -r requirements.txt
.venv/bin/python -m uvicorn api:app --port 8001
```

```bash
# Storefront on http://localhost:3000
cd frontend-next
npm install
npm run dev
```

Open http://localhost:3000. The dev server proxies `/api` and `/images` to Django and `/api/chat` to the
advisor, mirroring CloudFront's routing in production. `npm run build && npm start` serves the production
build exactly the way AWS does.

## Testing

```bash
.venv/bin/python manage.py test base                  # 137 API tests (SQLite, or PostgreSQL with DB_HOST set)
cd advisor && .venv/bin/python -m unittest test_advisor   # 26 advisor tests (no network)
cd frontend-next && npx tsc --noEmit && npm run lint && npm run build
cd terraform && terraform test                         # full stack against a mocked AWS provider
```

[GitHub Actions](.github/workflows/ci.yml) runs all four suites on every push and pull request, with the API
tests against a real PostgreSQL 17 service.

## Deployment

```bash
./scripts/deploy.sh            # or .\scripts\deploy.ps1 on Windows
./scripts/destroy.sh dev       # tears the environment down
```

The deploy script verifies the AWS account, builds the static site and both container images, pushes them to
ECR, registers the Stripe webhook, runs `terraform apply`, uploads the site, waits for both services to become
healthy (ECS rolls back a release that never does) and smoke-tests the live domain. A website-only change
deploys in about 2 minutes with `--frontend-only`. See
**[DEPLOYMENT.md](DEPLOYMENT.md)** for setup, email (SES), [scaling](DEPLOYMENT.md#8-scaling), operations and costs.

## Project structure

```
├── backend/            Django project: settings, URL routing, WSGI/ASGI
├── base/               the shop domain: models, serializers, API views, auth, emails, throttling, tests
├── advisor/            AI advisor service (FastAPI): catalog sync, vector index, chat endpoint, tests
├── frontend-next/      storefront (Next.js): app routes, components, client state, build scripts
├── terraform/          AWS infrastructure + offline tests
├── scripts/            one-command deploy / destroy (PowerShell and Bash)
├── docs/               architecture documentation and screenshots
├── media/              starter product photos
├── frontend.md         design system and UI specification
└── .github/workflows/  continuous integration
```

## Acknowledgements

The project began from the open-source ProShop tutorial (Django + React) by Dennis Ivy. The storefront,
payments, accounts, AI advisor, security model, infrastructure and test suites have since been rebuilt.
