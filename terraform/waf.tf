# --- Per-visitor limits at the edge (AWS WAF) ------------------------------------------------
#
# Limits counted inside a container stop working once there are several copies: each copy
# would allow the full amount. These are counted by CloudFront for the whole site, before a
# request reaches any copy, so they hold at any size. A blocked visitor gets the same 429
# answer the services give, which the site already shows as "please wait a minute".
#
# Costs about $7 a month plus $0.60 per million requests.

locals {
  too_many = jsonencode({ detail = "You're sending messages quite fast. Please wait a minute and try again." })
}

resource "aws_wafv2_web_acl" "site" {
  count    = var.enable_waf ? 1 : 0
  provider = aws.us_east_1 # CloudFront only uses web ACLs from us-east-1
  name     = local.name
  scope    = "CLOUDFRONT"

  default_action {
    allow {}
  }

  custom_response_body {
    key          = "too-many"
    content      = local.too_many
    content_type = "APPLICATION_JSON"
  }

  # Addresses Amazon has seen sending malicious traffic (botnets, scanners).
  rule {
    name     = "known-bad-addresses"
    priority = 0
    override_action {
      none {}
    }
    statement {
      managed_rule_group_statement {
        vendor_name = "AWS"
        name        = "AWSManagedRulesAmazonIpReputationList"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-known-bad-addresses"
      sampled_requests_enabled   = true
    }
  }

  # Each advisor answer costs an OpenAI call.
  rule {
    name     = "chat-per-visitor"
    priority = 1
    action {
      block {
        custom_response {
          response_code            = 429
          custom_response_body_key = "too-many"
        }
      }
    }
    statement {
      rate_based_statement {
        limit                 = var.chat_per_minute
        evaluation_window_sec = 60
        aggregate_key_type    = "IP"
        scope_down_statement {
          byte_match_statement {
            search_string         = "/api/chat"
            positional_constraint = "EXACTLY"
            field_to_match {
              uri_path {}
            }
            text_transformation {
              priority = 0
              type     = "NONE"
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-chat-per-visitor"
      sampled_requests_enabled   = true
    }
  }

  # Everything else that reaches the containers: generous for a person (10 a second for
  # five minutes), but stops one address from keeping the API busy for everyone.
  rule {
    name     = "api-per-visitor"
    priority = 2
    action {
      block {
        custom_response {
          response_code            = 429
          custom_response_body_key = "too-many"
        }
      }
    }
    statement {
      rate_based_statement {
        limit                 = 3000
        evaluation_window_sec = 300
        aggregate_key_type    = "IP"
        scope_down_statement {
          byte_match_statement {
            search_string         = "/api/"
            positional_constraint = "STARTS_WITH"
            field_to_match {
              uri_path {}
            }
            text_transformation {
              priority = 0
              type     = "NONE"
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-api-per-visitor"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = local.name
    sampled_requests_enabled   = true
  }
}
