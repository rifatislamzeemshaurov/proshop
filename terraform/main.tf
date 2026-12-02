data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  name   = "${var.project_name}-${var.environment}"
  region = data.aws_region.current.region

  fqdn        = "${var.app_subdomain}.${var.domain_name}"
  origin_fqdn = "origin-${local.fqdn}" # the load balancer's own name, used only by CloudFront
  site_host   = var.use_custom_domain ? local.fqdn : aws_cloudfront_distribution.main.domain_name
  site_url    = "https://${local.site_host}"

  email_from = var.use_custom_domain ? "no-reply@${local.fqdn}" : var.admin_email

  tags = {
    Project     = var.project_name
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

# --- Secrets ---------------------------------------------------------------------
# Stored encrypted in SSM Parameter Store (free). Containers receive them when they
# start; they never appear in a task definition, an image or a log.

resource "random_password" "django" {
  length = 64
}

resource "random_password" "db" {
  length  = 32
  special = false
}

# CloudFront proves itself to the load balancer with this.
resource "random_password" "origin" {
  length  = 40
  special = false
}

locals {
  # Which service receives which secret
  api_secret_names     = ["DJANGO_SECRET_KEY", "DB_PASSWORD", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "ADMIN_PASSWORD"]
  advisor_secret_names = ["OPENAI_API_KEY", "QDRANT_API_KEY"]

  generated_secrets = {
    DJANGO_SECRET_KEY = random_password.django.result
    DB_PASSWORD       = random_password.db.result
  }
  given_secrets = {
    STRIPE_SECRET_KEY     = var.stripe_secret_key
    STRIPE_WEBHOOK_SECRET = var.stripe_webhook_secret
    ADMIN_PASSWORD        = var.admin_password
    OPENAI_API_KEY        = var.openai_api_key
    QDRANT_API_KEY        = var.qdrant_api_key
  }

  # Parameter Store refuses empty values, so optional ones that aren't set are left out.
  secret_names = toset(concat(
    ["DJANGO_SECRET_KEY", "DB_PASSWORD"],
    [for name, value in local.given_secrets : name if nonsensitive(value != "")],
  ))
}

resource "aws_ssm_parameter" "secret" {
  for_each = local.secret_names
  name     = "/${var.project_name}/${var.environment}/${each.key}"
  type     = "SecureString"
  value    = merge(local.generated_secrets, local.given_secrets)[each.key]
}
