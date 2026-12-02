# ProShop: Deployment Guide

Everything needed to put ProShop on AWS, run it and take it down again. Commands run from this folder
(`proshop_django/`).

## 1. What gets built

```
Browser ──HTTPS──> Route 53 ──> CloudFront ──┬──> S3, private        the site (Next.js, static files)
                                             ├──> S3, private        product photos   /images/*
                                             └──> Load balancer ──┬──> ECS Fargate: Django     /api/*, /django-admin/*
                                                  CloudFront only └──> ECS Fargate: advisor    /api/chat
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

## 2. One-time setup

| Tool | Check | Install (Windows) |
|---|---|---|
| AWS CLI v2 | `aws --version` | https://aws.amazon.com/cli/ |
| Terraform 1.9+ | `terraform -version` | `winget install Hashicorp.Terraform` |
| Docker, running | `docker info` | Docker Desktop |
| Node.js 20+ | `node -v` | https://nodejs.org/ |

**Accounts:** Stripe (test or live keys), Qdrant Cloud (the cluster in `.env`), optionally OpenAI.

**AWS permissions:** the keys in `.env` must be able to manage S3, ECR, ECS, IAM roles, EC2 networking,
Elastic Load Balancing, RDS, CloudFront, CloudWatch Logs, SSM Parameter Store, ACM, Route 53 and SES.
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
```
```bash
./scripts/deploy.sh                     # or: ./scripts/deploy.sh prod
```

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
account. The advisor indexes the catalog into Qdrant by itself and keeps it in step with the store every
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
| Release a change | run the deploy script again |
| Logs | `aws logs tail /ecs/proshop-dev-api --follow` (or `-advisor`) |
| More capacity | raise `DESIRED_COUNT`, `CONTAINER_CPU`, `CONTAINER_MEMORY` in `.env`, deploy |
| Another admin | promote a user in the admin dashboard (Users → edit → Admin access) |
| Rotate a key | change it in `.env`, deploy |

## 8. Costs

Roughly, one environment in `ap-south-1` running all month:

| | per month |
|---|---|
| Load balancer | about $18 |
| Two Fargate tasks (0.25 vCPU each; 0.5 and 1 GB) | about $21 |
| RDS `db.t4g.micro` with 20 GB | about $15 |
| Public IPv4 addresses (load balancer and tasks) | about $15 |
| CloudFront, S3, SES, Parameter Store, logs, ECR | a few dollars at shop-demo traffic |
| **Total** | **about $70**, plus OpenAI and Qdrant usage |

Destroy `dev` and `test` when you aren't using them.

## 9. Troubleshooting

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
