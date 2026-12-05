# ProShop: Deployment Guide

Everything needed to put ProShop on AWS, run it and take it down again. Commands run from this folder
(`proshop_django/`).

## 1. What gets built

```
Browser ──HTTPS──> Route 53 ──> CloudFront ──┬──> S3, private        the site (Next.js, static files)
                                             ├──> S3, private        product photos   /images/*
                                             └──> Load balancer ──┬──> ECS Fargate: Django     /api/*, /django-admin/*
                  AWS WAF: per-visitor limits     CloudFront only └──> ECS Fargate: advisor    /api/chat
                                                                       (each 1 to N copies, added and removed by load)
Django ──> RDS PostgreSQL (private subnet) · S3 photos · Amazon SES · Stripe
Advisor ──> Qdrant Cloud · OpenAI · the store's public API
```

- The CloudFront address (`https://dxxxx.cloudfront.net`) answers every request with a **301 redirect to
  `https://<APP_SUBDOMAIN>.<DOMAIN_NAME>`**, keeping the path and query string. A CloudFront Function does
  this at the edge, before any other work.
- Customers only ever talk to CloudFront. The load balancer accepts CloudFront's addresses only, and only
  requests carrying a secret header that this distribution adds.
- The database lives in subnets with no internet route; only the API's security group may reach it, over TLS
  that is verified against Amazon's certificate authority.
- Both services scale automatically with traffic; see [Scaling](#8-scaling).

## 2. One-time setup

| Tool | Check | Install (Windows) |
|---|---|---|
| AWS CLI v2 | `aws --version` | https://aws.amazon.com/cli/ |
| Terraform 1.9+ | `terraform -version` | `winget install Hashicorp.Terraform` |
| Docker, running | `docker info` | Docker Desktop |
| Node.js 20+ | `node -v` | https://nodejs.org/ |

**Accounts:** Stripe (test or live keys), Qdrant Cloud (the cluster in `.env`), optionally OpenAI.

**AWS permissions:** the keys in `.env` must be able to manage S3, ECR, ECS, IAM roles, EC2 networking,
Elastic Load Balancing, Application Auto Scaling, RDS, CloudFront, WAF, CloudWatch, SNS, SSM Parameter Store,
ACM, Route 53 and SES.
`AdministratorAccess` on your own account is the simple choice.

**Domain:** `DOMAIN_NAME` must be a public hosted zone in the same account's Route 53. Bought elsewhere?
Create the hosted zone, then give your registrar its four `NS` records (copy any existing `MX`/`TXT`
records first, or email for that domain stops working).

## 3. Configure

Every key goes in one file: `.env` in this folder, next to `manage.py` (copy [`.env.example`](.env.example),
which lists every setting). No other file holds a key; git and the container images never include it.

| Setting | |
|---|---|
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_ACCOUNT_ID` | the scripts refuse to run against any other account |
| `USE_CUSTOM_DOMAIN=true`, `DOMAIN_NAME`, `APP_SUBDOMAIN` | the shop at `https://proshop.rifatai.com` |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` | both test, or both live |
| `QDRANT_URL`, `QDRANT_API_KEY`, `OPENAI_API_KEY` | the advisor |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | optional: the first deploy asks for the email and generates a password |

Nothing else is needed: the database password, Django's secret key and the origin secret are generated,
and the Stripe webhook is registered by the deploy script.

## 4. Deploy

```powershell
.\scripts\deploy.ps1                    # environment "dev"
.\scripts\deploy.ps1 -Environment prod
.\scripts\deploy.ps1 -FrontendOnly      # only the website, about 2 minutes
```
```bash
./scripts/deploy.sh                     # or: ./scripts/deploy.sh prod
./scripts/deploy.sh --frontend-only     # only the website, about 2 minutes
```

**Changed only the website?** `-FrontendOnly` / `--frontend-only` builds and uploads the site, refreshes
CloudFront's list of pages if you added one, and checks the live site. The servers, images and database
are left exactly as they are, so it needs no Docker. Run the full deploy once before using it, and whenever
the API, the advisor or the infrastructure changed.

What happens:

1. Checks the tools, Docker, the settings and that the AWS keys belong to `AWS_ACCOUNT_ID`.
2. Builds the website (static pages, with a per-page security policy).
3. Builds both container images (on the latest OS patches) and pushes them to ECR with a timestamp tag.
4. Registers the Stripe webhook (once; its secret is kept in Parameter Store).
5. `terraform apply`: network, database, buckets, certificates, DNS, SES, CloudFront and both services.
   Containers start on the new images; a release that never becomes healthy is rolled back automatically.
6. Uploads the website (scripts first, pages last) and the starter product photos, then refreshes CloudFront.
7. Waits until both services are healthy (and shows their last log lines if not).
8. Checks the live site, including that the CloudFront address redirects to your domain.

The first deployment takes 15 to 25 minutes (the database and CloudFront are the slow parts); later ones
about 5. On first start the API creates its tables, loads the starter catalog and creates the admin
account. The first time you open the admin dashboard it asks you to set up two-step sign-in: scan the QR code
with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password...) and keep the ten
recovery codes it shows. From then on every admin sign-in, including `/django-admin/`, asks for a code. The advisor indexes the catalog into Qdrant by itself and keeps it in step with the store every
minute, so new products, prices and stock reach the chat without any extra step.

**Resources** (`proshop-dev-*`): VPC with 2 public and 2 private subnets; load balancer; ECS cluster with
services `api` and `advisor`; RDS PostgreSQL 17 (`db.t4g.micro`, encrypted); S3 buckets `frontend` and
`media`; ECR repositories `api` and `advisor`; CloudFront distribution and function; ACM certificates; Route 53
records (site, origin, SES DKIM/SPF/DMARC); SES domain identity; SSM parameters; CloudWatch log groups
(14 days); IAM roles.

## 5. Email (Amazon SES)

Activation, password-reset and email-change messages come from `no-reply@<your shop's domain>`, signed with
DKIM, with SPF and DMARC records, so they reach inboxes.

New AWS accounts start in the **SES sandbox**: mail only reaches addresses confirmed in SES. The deploy
script notices, asks AWS to confirm your `ADMIN_EMAIL` (click the link AWS sends you, to test with it), and
prints the one command that asks AWS to lift the sandbox for everyone. Until then, sign-up still works for
confirmed addresses, and you can activate any account by ticking **Active** in Django's admin
(`/django-admin/` → Users).

## 6. Destroy

```powershell
.\scripts\destroy.ps1 -Environment dev          # asks you to type the name; -Force skips that
```
```bash
./scripts/destroy.sh dev                        # --force skips the question
```

Deletes everything above, including the database and photos, and removes the Stripe webhook. For `prod` a
final database snapshot is kept in RDS. Your hosted zone and the Qdrant catalog are never touched.

## 7. Day-to-day

| Task | How |
|---|---|
| Release a change | run the deploy script again (website only: add `-FrontendOnly` / `--frontend-only`) |
| Logs | `aws logs tail /ecs/proshop-dev-api --follow` (or `-advisor`) |
| What it's doing | the CloudWatch dashboard (`terraform output dashboard_url`, also printed by the deploy) |
| More capacity | it scales by itself; to allow more, raise `API_MAX_TASKS` / `ADVISOR_MAX_TASKS` in `.env`, deploy |
| Another admin | promote a user in the admin dashboard (Users → edit → Admin access); they set up two-step sign-in at their next visit |
| Admin lost their phone | sign in with a recovery code, then make new codes (dashboard → Recovery codes). No codes left: another superuser deletes their entry under `/django-admin/` → Two-step sign-in, and they set it up again |
| Rotate a key | change it in `.env`, deploy |

## 8. Scaling

Nobody needs to touch anything when traffic rises or falls.

| Part | Share of the work | How it scales |
|---|---|---|
| Pages, scripts, photos | almost every request | CloudFront and S3, without limit |
| Catalog API (`/api/products/*`) | most API reads | cached at CloudFront for up to 5 minutes |
| Django API | sign-in, bag, orders, admin | **1 to 6 copies** (2 minimum in prod); more when CPU > 60% or > 600 requests a minute per copy |
| AI advisor | chat | **1 to 4 copies** (2 minimum in prod); more when CPU > 50% or > 120 questions a minute per copy |
| PostgreSQL | API only | fixed size; storage grows by itself from 20 to 100 GB |

- **Growing** takes 1 to 3 minutes; **shrinking** waits 5 quiet minutes. A release starts the new copies before
  stopping the old ones, and never resets the number that is running.
- **Copies added under load run on Fargate Spot** (`USE_FARGATE_SPOT`), about 70% cheaper. AWS may take one back
  with two minutes' notice; the minimum always runs on regular Fargate, so the site stays up.
- **Limits hold at any size.** Each copy counts its own limits, so per-visitor limits are counted once for the
  whole site by AWS WAF at CloudFront (`CHAT_PER_MINUTE` advisor messages a minute, 3,000 API requests per
  five minutes), and the advisor's daily OpenAI ceiling (`ADVISOR_LLM_PER_DAY`) is shared out between the most
  copies that can run, so all of them together can never spend more.
- **The database has a connection budget.** Every API copy keeps up to 8 connections open. If `API_MAX_TASKS`
  could use more than 80% of what `DB_INSTANCE_CLASS` allows, the deploy stops and says which to change
  (`db.t4g.micro`: up to 6 API copies; `db.t4g.small`: up to 16).
- **Alarms** email `ALARM_EMAIL` (or `ADMIN_EMAIL`) when a service has sat at its maximum for 15 minutes, more
  than 2% of requests fail, responses get slow, a copy is unhealthy, or the database runs short of CPU,
  connections or storage, or keeps using more CPU than its size includes (which AWS charges extra for). Click the confirmation link AWS sends first.

To see it work, put load on a **test** environment (never prod, and never with a live OpenAI key), for example
with [k6](https://k6.io/), and watch "Copies running" on the dashboard.

## 9. Costs

Roughly, one environment in `ap-south-1` running all month at quiet traffic:

| | dev / test | prod |
|---|---|---|
| Load balancer | about $18 | about $18 |
| Fargate at the minimum (0.5 vCPU, 1 GB per copy) | 2 copies, about $38 | 4 copies, about $76 |
| RDS `db.t4g.micro` with 20 GB | about $15 | about $15 |
| Public IPv4 addresses (load balancer and copies) | about $15 | about $22 |
| AWS WAF | about $8 | about $8 |
| CloudWatch alarms and dashboard | about $4 | about $4 |
| CloudFront, S3, SES, Parameter Store, logs, ECR | a few dollars | a few dollars |
| **Total** | **about $100** | **about $145** |

Plus OpenAI and Qdrant usage. An extra copy during a busy spell costs about 1.3 cents an hour on Spot (3 cents
on regular Fargate), only while it runs. Destroy `dev` and `test` when you aren't using them.

## 10. Troubleshooting

**"AWS rejected the credentials"**: the keys are wrong, deactivated, or the account is suspended
(for example over an unpaid bill). Create new keys in IAM once the account is active again.

**"Docker isn't running"**: start Docker Desktop and wait until it says it is running.

**The domain doesn't open right after the first deploy**: new DNS names can take a few minutes. Your
computer may have cached the "not found" answer: `ipconfig /flushdns`.

**A CNAME is already associated with another CloudFront distribution**: another environment uses the same
`APP_SUBDOMAIN`. Pick another one, or destroy the other environment first.

**Activation emails don't arrive**: SES is still in its sandbox (section 5), or the message is in spam.

**The services did not become healthy**: the script prints the last log lines. The usual causes are a
missing setting in `.env` or an expired Qdrant key.
