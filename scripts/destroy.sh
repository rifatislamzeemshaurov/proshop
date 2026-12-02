#!/bin/bash
# Removes everything deploy.sh created for one environment.
#
#   ./scripts/destroy.sh dev            (add --force to skip the question)
set -euo pipefail

ENVIRONMENT=${1:-}
source "$(dirname "$0")/load-env.sh"
cd "$ROOT"
case "$ENVIRONMENT" in dev | test | prod) ;; *) stop "Usage: $0 dev|test|prod [--force]" ;; esac

need aws "Get it from https://aws.amazon.com/cli/"
need terraform "Get it from https://developer.hashicorp.com/terraform/install"
check_aws_account
select_workspace "$ENVIRONMENT" || stop "There is no '$ENVIRONMENT' environment to destroy."

warn "This deletes $PROJECT_NAME-$ENVIRONMENT for good: the shop, its database (orders, customers, products) and its photos."
[ "$ENVIRONMENT" = prod ] && warn "A final snapshot of the database will be kept in RDS."
if [ "${2:-}" != "--force" ]; then
  read -r -p "Type $ENVIRONMENT to confirm: " answer
  [ "$answer" = "$ENVIRONMENT" ] || stop "Nothing was deleted."
fi

SITE_URL=$(tf_output site_url 2>/dev/null || true)
case "$SITE_URL" in https://*) remove_stripe_webhook "$SITE_URL" || warn "Could not remove the Stripe webhook." ;; esac

export TF_VAR_environment="$ENVIRONMENT"
tf destroy -input=false -auto-approve

tf workspace select default >/dev/null 2>&1 || true
tf workspace delete "$ENVIRONMENT" >/dev/null 2>&1 || true
echo
echo "$PROJECT_NAME-$ENVIRONMENT is gone. Your domain's hosted zone and the Qdrant catalog were not touched."
