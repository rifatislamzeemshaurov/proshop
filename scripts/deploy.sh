#!/bin/bash
# Builds everything and puts it on AWS. Run it again at any time to release a new version.
#
#   ./scripts/deploy.sh                   (the "dev" environment)
#   ./scripts/deploy.sh prod
#   ./scripts/deploy.sh --frontend-only   (only the website: about 2 minutes, servers untouched)
set -euo pipefail

ENVIRONMENT=dev
FRONTEND_ONLY=false
for arg in "$@"; do
  case "$arg" in --frontend-only) FRONTEND_ONLY=true ;; *) ENVIRONMENT=$arg ;; esac
done
source "$(dirname "$0")/load-env.sh"
cd "$ROOT"
case "$ENVIRONMENT" in dev | test | prod) ;; *) stop "Environment must be one of: dev, test, prod." ;; esac
SECONDS=0

# --- 1. Is everything in place? ------------------------------------------------------
step "Checking tools, settings and the AWS account"
need aws "Get it from https://aws.amazon.com/cli/"
need terraform "Get it from https://developer.hashicorp.com/terraform/install"
need node "Get it from https://nodejs.org/"
if [ "$FRONTEND_ONLY" = false ]; then
  need docker "Get it from https://www.docker.com/"
  docker info >/dev/null 2>&1 || stop "Docker isn't running. Start it, wait until it is ready, then run this again."
fi

if [ -z "$(read_env ADMIN_EMAIL)" ]; then
  read -r -p "Email address for your admin account on the live site: " email
  [[ "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || stop "That doesn't look like an email address."
  save_env ADMIN_EMAIL "$(printf '%s' "$email" | tr '[:upper:]' '[:lower:]')"
fi
if [ -z "$(read_env ADMIN_PASSWORD)" ]; then
  save_env ADMIN_PASSWORD "$(head -c 24 /dev/urandom | base64 | tr '+/' 'xy')" # 24 bytes: no "=" padding
  echo "  Generated an admin password and saved it in .env (ADMIN_PASSWORD)."
fi
TF_VAR_admin_email=$(read_env ADMIN_EMAIL)
TF_VAR_admin_password=$(read_env ADMIN_PASSWORD)
export TF_VAR_admin_email TF_VAR_admin_password

for name in STRIPE_SECRET_KEY STRIPE_PUBLISHABLE_KEY QDRANT_URL QDRANT_API_KEY; do
  [ -n "$(read_env "$name")" ] || stop "$name is not set in .env."
done
if [ "$USE_DOMAIN" = true ] && [ -z "$(read_env DOMAIN_NAME)" ]; then stop "USE_CUSTOM_DOMAIN is true but DOMAIN_NAME is not set in .env."; fi
[ -n "$(read_env OPENAI_API_KEY)" ] || warn "  OPENAI_API_KEY is not set: the advisor will answer with simple templates."

PUBLISHABLE=$(read_env STRIPE_PUBLISHABLE_KEY)
[ "$(printf '%s' "$PUBLISHABLE" | cut -c4-7)" = "$(read_env STRIPE_SECRET_KEY | cut -c4-7)" ] || stop "STRIPE_PUBLISHABLE_KEY and STRIPE_SECRET_KEY don't match: one is a test key and the other a live key."
export NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY="$PUBLISHABLE" # the website is built with exactly this key, never an older one
check_aws_account
SITE_URL=""
[ "$USE_DOMAIN" = true ] && SITE_URL="https://$(read_env APP_SUBDOMAIN proshop).$(read_env DOMAIN_NAME)"
echo "  $PROJECT_NAME-$ENVIRONMENT in $REGION $SITE_URL"

# --- 2. The website -------------------------------------------------------------------
# First, because Terraform puts the list of its pages into the CloudFront function.
step "Building the website"
(cd frontend-next && npm install --no-audit --no-fund --loglevel=error && npm run build)
[ -f frontend-next/out/index.html ] || stop "The website build produced no pages."

if [ "$FRONTEND_ONLY" = true ]; then
  # The servers, database and images stay as they are. Only CloudFront's list of pages is
  # refreshed, in case a page was added; Terraform leaves it alone if nothing changed.
  step "Updating the list of pages at CloudFront"
  select_workspace "$ENVIRONMENT" || stop "Nothing is deployed to $ENVIRONMENT yet. Run the full deploy once first."
  export TF_VAR_environment="$ENVIRONMENT"
  tf apply -input=false -auto-approve -target=aws_cloudfront_function.viewer_request
  [ -n "$SITE_URL" ] || SITE_URL=$(tf_output site_url)
else
  # --- 3. The container images ------------------------------------------------------------
  step "Preparing the image repositories"
  select_workspace "$ENVIRONMENT" || tf workspace new "$ENVIRONMENT"
  export TF_VAR_environment="$ENVIRONMENT"
  tf apply -input=false -auto-approve -target=aws_ecr_repository.app
  API_REPO=$(tf_output api_repository)
  ADVISOR_REPO=$(tf_output advisor_repository)

  step "Building and uploading the images"
  TAG=$(date +%Y%m%d%H%M%S)
  aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${API_REPO%%/*}"
  docker build --pull --platform linux/amd64 --provenance=false -t "$API_REPO:$TAG" .
  docker build --pull --platform linux/amd64 --provenance=false -t "$ADVISOR_REPO:$TAG" advisor
  docker push "$API_REPO:$TAG"
  docker push "$ADVISOR_REPO:$TAG"

  # --- 4. The infrastructure -----------------------------------------------------------------
  step "Creating or updating the infrastructure (the first time takes 10 to 15 minutes)"
  export TF_VAR_image_tag="$TAG"
  if [ -n "$SITE_URL" ]; then
    TF_VAR_stripe_webhook_secret=$(stripe_webhook_secret "$SITE_URL" "$ENVIRONMENT")
    export TF_VAR_stripe_webhook_secret
  fi
  tf apply -input=false -auto-approve
  if [ -z "$SITE_URL" ]; then
    # Without a domain the address is only known now.
    SITE_URL=$(tf_output site_url)
    TF_VAR_stripe_webhook_secret=$(stripe_webhook_secret "$SITE_URL" "$ENVIRONMENT")
    export TF_VAR_stripe_webhook_secret
    tf apply -input=false -auto-approve
  fi
fi
CLOUDFRONT_URL=$(tf_output cloudfront_url)
DISTRIBUTION=$(tf_output cloudfront_id)
SITE_BUCKET=$(tf_output frontend_bucket)
MEDIA_BUCKET=$(tf_output media_bucket)
CLUSTER=$(tf_output cluster)
DASHBOARD=$(tf_output dashboard_url)

# --- 5. The files ------------------------------------------------------------------------------
# Scripts and styles go first and pages last, so a visitor never gets a page whose files
# aren't there yet. Old scripts stay, for tabs that are still open.
step "Uploading the website and product photos"
OUT=frontend-next/out
FOREVER="public, max-age=31536000, immutable"
FRESH="public, max-age=0, s-maxage=86400, must-revalidate"
send() { aws s3 cp "$OUT" "s3://$SITE_BUCKET/" --recursive --only-show-errors --exclude "*" --include "$1" --content-type "$2" --cache-control "$3"; }
send "_next/static/*.js" "text/javascript; charset=utf-8" "$FOREVER"
send "_next/static/*.css" "text/css; charset=utf-8" "$FOREVER"
send "_next/static/*.woff2" "font/woff2" "$FOREVER"
send "img/*.webp" "image/webp" "$FOREVER"
send "*.ico" "image/x-icon" "public, max-age=86400"
send "*.txt" "text/plain; charset=utf-8" "$FRESH"
send "*.html" "text/html; charset=utf-8" "$FRESH"
aws s3 sync "$OUT" "s3://$SITE_BUCKET/" --delete --size-only --only-show-errors --exclude "_next/static/*"
aws s3 sync media "s3://$MEDIA_BUCKET/images/" --size-only --only-show-errors --cache-control "public, max-age=86400"
aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION" --paths "/*" --output text >/dev/null

# --- 6. Is it up? ---------------------------------------------------------------------------------
if [ "$FRONTEND_ONLY" = false ]; then
  step "Waiting for the new version to be healthy"
  if ! aws ecs wait services-stable --cluster "$CLUSTER" --services api advisor; then
    for service in api advisor; do
      warn "--- last log lines of $service"
      aws logs tail "/ecs/$CLUSTER-$service" --since 15m --format short 2>/dev/null | tail -n 25 || true
    done
    stop "The services did not become healthy. The log lines above say why; a failed update is rolled back automatically."
  fi
fi

step "Checking the live site"
PROBLEMS=0
check() { # label, url, expected prefix, extra curl arguments
  local label=$1 url=$2 expected=$3 got="" i
  shift 3
  for i in $(seq 1 20); do
    [ "$i" -gt 1 ] && sleep 6
    got=$(curl -s -o /dev/null -m 20 -w '%{http_code} %{redirect_url}' "$@" "$url" || true)
    case "$got" in "$expected"*) printf '  ok    %s  (%s)\n' "$label" "${got% }"; return ;; esac
  done
  printf '  \033[31mFAIL  %s  (%s)\033[0m\n' "$label" "${got% }"
  PROBLEMS=$((PROBLEMS + 1))
}
check "home page" "$SITE_URL/" 200
check "a product page" "$SITE_URL/product/1" 200
check "a product added later" "$SITE_URL/product/999999" 200
check "catalog API" "$SITE_URL/api/products/" 200
check "sign-in API" "$SITE_URL/api/users/profile/" 401
check "advisor" "$SITE_URL/api/chat" 200 -H "Content-Type: application/json" -d '{"messages":[]}'
check "product photo" "$SITE_URL/images/placeholder.png" 200
check "Django admin" "$SITE_URL/django-admin/login/" 200
[ "$USE_DOMAIN" = true ] && check "CloudFront link leads to your domain" "$CLOUDFRONT_URL/product/1" "301 $SITE_URL/product/1"

# --- 7. Email -----------------------------------------------------------------------------------------
if [ "$FRONTEND_ONLY" = false ] && [ "$(aws sesv2 get-account --query ProductionAccessEnabled --output text 2>/dev/null | tr -d '\r')" != "True" ]; then
  # In its sandbox, SES only delivers to confirmed addresses; this lets you test with yours.
  aws sesv2 create-email-identity --email-identity "$(read_env ADMIN_EMAIL)" >/dev/null 2>&1 || true
  echo
  warn "EMAIL: Amazon SES is still in its sandbox for this account"
  echo "  Until AWS lifts it, activation and reset emails only reach addresses you have confirmed."
  echo "  1. AWS has just emailed $(read_env ADMIN_EMAIL) a confirmation link. Click it to test with that address."
  echo "  2. Ask AWS once to lift the sandbox (usually answered within a day):"
  echo "     aws sesv2 put-account-details --region $REGION --production-access-enabled --mail-type TRANSACTIONAL --website-url $SITE_URL --contact-language EN --use-case-description \"Account activation and password reset emails for our online shop. Sent only when a customer asks for them.\""
fi

echo
if [ "$PROBLEMS" -gt 0 ]; then
  warn "Deployed, but $PROBLEMS check(s) failed. New DNS names can take a few minutes; try again shortly."
else
  echo "Deployed in $((SECONDS / 60)) minutes."
fi
echo "  Shop             $SITE_URL"
[ "$USE_DOMAIN" = true ] && echo "  CloudFront link  $CLOUDFRONT_URL  (redirects to the shop)"
echo "  Admin dashboard  $SITE_URL/admin   sign in as $(read_env ADMIN_EMAIL), password in .env (ADMIN_PASSWORD)"
echo "  Django admin     $SITE_URL/django-admin/"
echo "  Dashboard        $DASHBOARD"
