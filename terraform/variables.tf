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
  description = "API task CPU units (512 = 0.5 vCPU)"
  type        = number
  default     = 512
}

variable "container_memory" {
  description = "API task memory in MiB"
  type        = number
  default     = 1024
}

variable "advisor_cpu" {
  description = "Advisor task CPU units (each question is embedded on the CPU)"
  type        = number
  default     = 512
}

variable "advisor_memory" {
  description = "Advisor task memory in MiB (the embedding model needs about 400)"
  type        = number
  default     = 1024
}

variable "db_instance_class" {
  description = "RDS PostgreSQL instance size"
  type        = string
  default     = "db.t4g.micro"
}

# --- Automatic scaling -------------------------------------------------------------------
# Each service runs between its min and max number of copies, adding copies when busy and
# removing them when quiet. Max is a cost ceiling: an alarm says when a service sits at it.

variable "api_min_tasks" {
  description = "Fewest copies of the API. Empty: 2 in prod (survives losing a data centre), 1 elsewhere"
  type        = number
  default     = null
}

variable "api_max_tasks" {
  description = "Most copies of the API"
  type        = number
  default     = 6
  validation {
    condition     = var.api_max_tasks >= 1 && var.api_max_tasks <= 50
    error_message = "api_max_tasks must be between 1 and 50."
  }
}

variable "advisor_min_tasks" {
  description = "Fewest copies of the advisor. Empty: 2 in prod, 1 elsewhere"
  type        = number
  default     = null
}

variable "advisor_max_tasks" {
  description = "Most copies of the advisor"
  type        = number
  default     = 4
  validation {
    condition     = var.advisor_max_tasks >= 1 && var.advisor_max_tasks <= 50
    error_message = "advisor_max_tasks must be between 1 and 50."
  }
}

variable "use_fargate_spot" {
  description = "Run the extra copies added under load on Fargate Spot (about 70% cheaper). The minimum always runs on regular Fargate"
  type        = bool
  default     = true
}

# --- Protection and alerts -------------------------------------------------------------------

variable "enable_waf" {
  description = "Per-visitor request limits at CloudFront (AWS WAF), shared by every copy of every service"
  type        = bool
  default     = true
}

variable "chat_per_minute" {
  description = "Advisor messages one visitor may send per minute, across all copies"
  type        = number
  default     = 20
  validation {
    condition     = var.chat_per_minute >= 10
    error_message = "AWS WAF can't limit below 10 requests per window."
  }
}

variable "advisor_llm_per_day" {
  description = "Most paid OpenAI calls per day for the whole site, however many advisor copies run"
  type        = number
  default     = 3000
}

variable "alarm_email" {
  description = "Where alarms are emailed. Empty: admin_email"
  type        = string
  default     = ""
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
