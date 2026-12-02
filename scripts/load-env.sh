#!/bin/bash
# Sourced by deploy.sh and destroy.sh. Loads .env for the AWS CLI, Docker and Terraform.
#
# Every key lives in one .env, next to manage.py.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/.env"
export MSYS_NO_PATHCONV=1 # Git Bash on Windows must not "translate" /ecs/... into a file path
export AWS_PAGER=""

stop() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
warn() { printf '\033[33m%s\033[0m\n' "$*"; }
step() { printf '\n\033[36m== %s\033[0m\n' "$*"; }

[ -f "$ENV_FILE" ] || stop "No .env found at $ENV_FILE. Copy .env.example to .env and fill in the values."

# read_env NAME [DEFAULT]: the last non-empty value in .env.
read_env() {
  local value
  value=$(sed -n "s/^[[:space:]]*$1=//p" "$ENV_FILE" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/" | grep -v '^$' | tail -n 1)
  printf '%s' "${value:-${2:-}}"
}

# Adds a value to .env, so the next deployment finds it there.
save_env() {
  printf '\n%s=%s\n' "$1" "$2" >> "$ENV_FILE"
}

# --- AWS credentials and region ----------------------------------------------------
# Left alone when empty, so an "aws configure" profile works too.
for name in AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN; do
  value=$(read_env "$name")
  [ -n "$value" ] && export "$name=$value"
done
REGION=$(read_env AWS_REGION ap-south-1)
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"

# --- Terraform variables -------------------------------------------------------------
# Terraform reads TF_VAR_<name> by itself, so no secret is ever written to a file or
# shown on a command line. Anything missing falls back to terraform/variables.tf.
PROJECT_NAME=$(read_env PROJECT_NAME proshop)
USE_DOMAIN=$(read_env USE_CUSTOM_DOMAIN false | tr '[:upper:]' '[:lower:]')
export TF_VAR_project_name="$PROJECT_NAME" TF_VAR_use_custom_domain="$USE_DOMAIN"
for name in DOMAIN_NAME APP_SUBDOMAIN CONTAINER_CPU CONTAINER_MEMORY ADVISOR_CPU ADVISOR_MEMORY \
  API_MIN_TASKS API_MAX_TASKS ADVISOR_MIN_TASKS ADVISOR_MAX_TASKS USE_FARGATE_SPOT DB_INSTANCE_CLASS \
  ENABLE_WAF CHAT_PER_MINUTE ADVISOR_LLM_PER_DAY ALARM_EMAIL ADMIN_EMAIL ADMIN_PASSWORD STRIPE_SECRET_KEY \
  OPENAI_API_KEY OPENAI_MODEL QDRANT_URL QDRANT_API_KEY; do
  value=$(read_env "$name")
  [ -n "$value" ] && export "TF_VAR_$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]')=$value"
done

need() { command -v "$1" >/dev/null 2>&1 || stop "$1 is not installed. $2"; }

# The credentials must work and belong to the expected account.
check_aws_account() {
  local account expected
  account=$(aws sts get-caller-identity --query Account --output text 2>/dev/null | tr -d '\r') \
    || stop "AWS rejected the credentials. Check AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY in .env, and that the account is active."
  [ -n "$account" ] || stop "AWS rejected the credentials. Check AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY in .env, and that the account is active."
  expected=$(read_env AWS_ACCOUNT_ID)
  if [ -n "$expected" ] && [ "$account" != "$expected" ]; then
    stop "Wrong AWS account: these credentials belong to $account but .env sets AWS_ACCOUNT_ID=$expected."
  fi
}

tf() { terraform -chdir=terraform "$@"; }
tf_output() { tf output -raw "$1" | tr -d '\r'; }

select_workspace() {
  tf init -input=false >/dev/null || stop "FAILED: terraform init"
  tf workspace select "$1" >/dev/null 2>&1
}

# --- Stripe webhook --------------------------------------------------------------------
# Lets Stripe report a payment even if the customer closes the tab. The signing secret is
# only shown when the webhook is created, so it is kept in SSM Parameter Store.

# The key goes through a config on stdin, never on the command line.
stripe() { printf 'user = "%s:"\n' "$(read_env STRIPE_SECRET_KEY)" | curl -sS --fail --max-time 30 -K - "$@"; }

remove_stripe_webhook() {
  [ -n "$(read_env STRIPE_SECRET_KEY)" ] || return 0
  local list id
  list=$(stripe "https://api.stripe.com/v1/webhook_endpoints?limit=100") || return 1
  for id in $(printf '%s' "$list" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        for (const h of JSON.parse(s).data) if (h.url === process.argv[1]) console.log(h.id);
      });' "$1/api/orders/stripe-webhook/"); do
    stripe -X DELETE "https://api.stripe.com/v1/webhook_endpoints/$id" >/dev/null || return 1
  done
}

stripe_webhook_secret() {
  local saved hook
  saved=$(aws ssm get-parameter --name "/$PROJECT_NAME/$2/STRIPE_WEBHOOK_SECRET" --with-decryption --query Parameter.Value --output text 2>/dev/null | tr -d '\r')
  if [ -n "$saved" ]; then printf '%s' "$saved"; return; fi
  if remove_stripe_webhook "$1" && hook=$(stripe -d "url=$1/api/orders/stripe-webhook/" -d "enabled_events[0]=payment_intent.succeeded" \
      -d "description=$PROJECT_NAME-$2" "https://api.stripe.com/v1/webhook_endpoints"); then
    printf '%s' "$hook" | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => process.stdout.write(JSON.parse(s).secret));'
  else
    warn "  Could not register the Stripe webhook. Payments still work; only payments whose tab is closed early need it." >&2
  fi
}
