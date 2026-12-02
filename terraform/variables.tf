# Every value comes from .env through scripts/load-env (as TF_VAR_*). All have defaults,
# so "terraform destroy" never needs the secrets.

variable "project_name" {
  description = "Name prefix for all resources"
  type        = string
  default     = "proshop"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,14}$", var.project_name))
    error_message = "Use 2-15 lowercase letters, numbers and hyphens, starting with a letter."
  }
}

variable "environment" {
  description = "dev, test or prod"
  type        = string
  validation {
    condition     = contains(["dev", "test", "prod"], var.environment)
    error_message = "Environment must be one of: dev, test, prod."
  }
}

variable "image_tag" {
  description = "Tag of both container images, set by the deploy script after it pushes them"
  type        = string
  default     = "none"
}

# --- Domain --------------------------------------------------------------------

variable "use_custom_domain" {
  description = "Serve the site at app_subdomain.domain_name and redirect the CloudFront address there"
  type        = bool
  default     = false
}

variable "domain_name" {
  description = "Root domain that already has a public hosted zone in Route 53, e.g. rifatai.com"
  type        = string
  default     = ""
}

variable "app_subdomain" {
  description = "e.g. proshop for proshop.rifatai.com"
  type        = string
  default     = "proshop"
}

# --- Size ------------------------------------------------------------------------

variable "container_cpu" {
  description = "API task CPU units (256 = 0.25 vCPU)"
  type        = number
  default     = 256
}

variable "container_memory" {
  description = "API task memory in MiB"
  type        = number
  default     = 512
}

variable "advisor_cpu" {
  description = "Advisor task CPU units"
  type        = number
  default     = 256
}

variable "advisor_memory" {
  description = "Advisor task memory in MiB (the embedding model needs about 400)"
  type        = number
  default     = 1024
}

variable "desired_count" {
  description = "How many copies of each task to run"
  type        = number
  default     = 1
}

variable "db_instance_class" {
  description = "RDS PostgreSQL instance size"
  type        = string
  default     = "db.t4g.micro"
}

# --- Application -------------------------------------------------------------------

variable "admin_email" {
  description = "First admin account, created when the database is empty"
  type        = string
  default     = ""
}

variable "admin_password" {
  type      = string
  default   = ""
  sensitive = true
}

variable "stripe_secret_key" {
  type      = string
  default   = ""
  sensitive = true
}

variable "stripe_webhook_secret" {
  description = "Set by the deploy script, which registers the webhook with Stripe"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openai_api_key" {
  type      = string
  default   = ""
  sensitive = true
}

variable "openai_model" {
  type    = string
  default = "gpt-4o-mini"
}

variable "qdrant_url" {
  type    = string
  default = ""
}

variable "qdrant_api_key" {
  type      = string
  default   = ""
  sensitive = true
}
