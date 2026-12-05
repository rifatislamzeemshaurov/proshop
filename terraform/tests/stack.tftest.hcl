# terraform test
#
# Builds the whole stack against a pretend AWS: no account, no credentials, no cost.

mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_region" {
    defaults = { region = "ap-south-1" }
  }
  mock_data "aws_availability_zones" {
    defaults = { names = ["ap-south-1a", "ap-south-1b", "ap-south-1c"] }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_resource "aws_lb" {
    defaults = {
      arn        = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:loadbalancer/app/x/1"
      arn_suffix = "app/x/1"
      dns_name   = "x.ap-south-1.elb.amazonaws.com"
      zone_id    = "ZP97RAFLXTNZK"
    }
  }
  mock_resource "aws_lb_listener" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:listener/app/x/1/2" }
  }
  mock_resource "aws_lb_target_group" {
    defaults = {
      arn        = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:targetgroup/x/1"
      arn_suffix = "targetgroup/x/1"
    }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:ap-south-1:123456789012:alarms" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/x" }
  }
  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/x:1" }
  }
  mock_resource "aws_ecs_cluster" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:cluster/x" }
  }
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/x" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = {
      arn            = "arn:aws:cloudfront::123456789012:distribution/E1"
      domain_name    = "d111111abcdef8.cloudfront.net"
      hosted_zone_id = "Z2FDTNDATAQYW2"
    }
  }
  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:ap-south-1:123456789012:certificate/1"
      domain_validation_options = [{
        domain_name           = "x", resource_record_name = "_v.x.", resource_record_type = "CNAME",
        resource_record_value = "_w.acm-validations.aws."
      }]
    }
  }
  mock_resource "aws_acm_certificate_validation" {
    defaults = { certificate_arn = "arn:aws:acm:ap-south-1:123456789012:certificate/1" }
  }
  mock_resource "aws_sesv2_email_identity" {
    defaults = { dkim_signing_attributes = { tokens = ["a", "b", "c"] } }
  }
  mock_resource "aws_s3_bucket" {
    defaults = {
      arn                         = "arn:aws:s3:::x"
      bucket_regional_domain_name = "x.s3.ap-south-1.amazonaws.com"
    }
  }
  mock_resource "aws_db_instance" {
    defaults = { address = "db.internal", port = 5432 }
  }
  mock_resource "aws_ssm_parameter" {
    defaults = { arn = "arn:aws:ssm:ap-south-1:123456789012:parameter/x" }
  }
  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:ap-south-1:123456789012:log-group:x" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { repository_url = "123456789012.dkr.ecr.ap-south-1.amazonaws.com/x" }
  }
}

mock_provider "aws" {
  alias = "us_east_1"
  mock_resource "aws_acm_certificate" {
    defaults = {
      arn = "arn:aws:acm:us-east-1:123456789012:certificate/2"
      domain_validation_options = [{
        domain_name           = "x", resource_record_name = "_v.y.", resource_record_type = "CNAME",
        resource_record_value = "_w.acm-validations.aws."
      }]
    }
  }
  mock_resource "aws_acm_certificate_validation" {
    defaults = { certificate_arn = "arn:aws:acm:us-east-1:123456789012:certificate/2" }
  }
  mock_resource "aws_wafv2_web_acl" {
    defaults = { arn = "arn:aws:wafv2:us-east-1:123456789012:global/webacl/x/1" }
  }
}

variables {
  environment       = "dev"
  image_tag         = "20260101000000"
  admin_email       = "owner@example.com"
  admin_password    = "a-test-password"
  stripe_secret_key = "sk_test_x"
  openai_api_key    = "sk-x"
  qdrant_url        = "https://q.example.com"
  qdrant_api_key    = "q"
}

run "with_domain" {
  variables {
    use_custom_domain = true
    domain_name       = "example.com"
    app_subdomain     = "shop"
  }

  assert {
    condition     = output.site_url == "https://shop.example.com" && output.cloudfront_url == "https://d111111abcdef8.cloudfront.net"
    error_message = "Wrong addresses"
  }
  assert {
    condition     = contains(aws_cloudfront_distribution.main.aliases, "shop.example.com")
    error_message = "The domain is not attached to CloudFront"
  }
  assert {
    condition     = strcontains(aws_cloudfront_function.viewer_request.code, "var HOST = \"shop.example.com\"") && !strcontains(aws_cloudfront_function.viewer_request.code, "__PAGES__")
    error_message = "The CloudFront address would not redirect to the domain"
  }
  assert {
    condition     = length(aws_cloudfront_function.viewer_request.code) < 10240
    error_message = "CloudFront functions are limited to 10 KB"
  }
  assert {
    condition = alltrue([for b in concat(aws_cloudfront_distribution.main.default_cache_behavior, aws_cloudfront_distribution.main.ordered_cache_behavior) :
    length(b.function_association) == 1])
    error_message = "Every path must go through the redirect"
  }
  assert {
    condition     = aws_lb_listener.main.protocol == "HTTPS" && aws_vpc_security_group_ingress_rule.alb_from_cloudfront.from_port == 443
    error_message = "CloudFront must reach the load balancer over HTTPS"
  }
  assert {
    condition     = aws_lb_listener.main.default_action[0].type == "fixed-response"
    error_message = "Requests without the secret header must be refused"
  }
  assert {
    condition     = !aws_db_instance.main.publicly_accessible && aws_db_instance.main.storage_encrypted
    error_message = "The database must be private and encrypted"
  }
  assert {
    condition     = alltrue([for b in aws_s3_bucket_public_access_block.site : b.block_public_acls && b.block_public_policy && b.ignore_public_acls && b.restrict_public_buckets])
    error_message = "Buckets must be private"
  }
  assert {
    condition     = length(aws_route53_record.dkim) == 3 && length(aws_route53_record.dmarc) == 1 && length(aws_route53_record.site) == 2
    error_message = "DNS records missing"
  }
  assert {
    condition = alltrue([for t in aws_ecs_task_definition.app : alltrue([
      for c in jsondecode(t.container_definitions) : alltrue([for e in c.environment : !contains(local.secret_names, e.name)])
    ])])
    error_message = "A secret is exposed as a plain environment variable"
  }
  assert {
    condition = alltrue([for name in ["DJANGO_SECRET_KEY", "DB_PASSWORD", "STRIPE_SECRET_KEY", "ADMIN_PASSWORD"] :
    contains([for s in jsondecode(aws_ecs_task_definition.app["api"].container_definitions)[0].secrets : s.name], name)])
    error_message = "The API is missing a secret"
  }
  assert {
    condition     = !contains([for s in jsondecode(aws_ecs_task_definition.app["api"].container_definitions)[0].secrets : s.name], "STRIPE_WEBHOOK_SECRET")
    error_message = "An unset secret must be left out"
  }
  assert {
    condition     = toset([for s in jsondecode(aws_ecs_task_definition.app["advisor"].container_definitions)[0].secrets : s.name]) == toset(["OPENAI_API_KEY", "QDRANT_API_KEY"])
    error_message = "The advisor must get its own secrets and no others"
  }
  assert {
    condition     = alltrue([for s in aws_ssm_parameter.secret : s.type == "SecureString"])
    error_message = "Secrets must be encrypted"
  }

  assert {
    condition = alltrue([for d in [
      aws_security_group.alb.description, aws_security_group.api.description, aws_security_group.advisor.description,
      aws_security_group.db.description, aws_vpc_security_group_ingress_rule.alb_from_cloudfront.description,
      aws_vpc_security_group_egress_rule.api_https.description, aws_vpc_security_group_egress_rule.advisor_https.description,
      aws_vpc_security_group_egress_rule.advisor_qdrant.description,
    ] : can(regex("^[a-zA-Z0-9. _:/()#,@+=&;{}!$*\\[\\]-]*$", d))])
    error_message = "AWS only accepts these characters in security group descriptions: a-z A-Z 0-9 . _-:/()#,@[]+=&;{}!$* and space"
  }

  # --- Scaling ---
  assert {
    condition = (aws_appautoscaling_target.svc["api"].min_capacity == 1 && aws_appautoscaling_target.svc["api"].max_capacity == 6
    && aws_appautoscaling_target.svc["advisor"].min_capacity == 1 && aws_appautoscaling_target.svc["advisor"].max_capacity == 4)
    error_message = "Both services must scale between their min and max"
  }
  assert {
    condition = (length(aws_appautoscaling_policy.cpu) == 2 && length(aws_appautoscaling_policy.requests) == 2
      && aws_appautoscaling_policy.requests["advisor"].target_tracking_scaling_policy_configuration[0].predefined_metric_specification[0].resource_label == "app/x/1/targetgroup/x/1"
    && aws_appautoscaling_policy.cpu["api"].target_tracking_scaling_policy_configuration[0].scale_in_cooldown == 300)
    error_message = "Each service needs a CPU and a request-count policy, aimed at its own target group"
  }
  assert {
    condition     = alltrue([for s in aws_ecs_service.app : length(s.capacity_provider_strategy) == 2 && s.deployment_minimum_healthy_percent == 100])
    error_message = "Extra copies should use Spot, and a release must never drop below full capacity"
  }
  assert {
    condition     = alltrue([for t in aws_lb_target_group.app : t.load_balancing_algorithm_type == "least_outstanding_requests"])
    error_message = "Requests should go to the least busy copy"
  }
  assert {
    condition = alltrue([for e in jsondecode(aws_ecs_task_definition.app["advisor"].container_definitions)[0].environment :
    e.value == "750" if e.name == "ADVISOR_LLM_PER_DAY"])
    error_message = "The daily OpenAI ceiling must be shared out between the most advisor copies (3000 / 4)"
  }
  assert {
    condition = length([for e in jsondecode(aws_ecs_task_definition.app["api"].container_definitions)[0].environment :
    e if contains(["WEB_WORKERS", "DB_POOL_SIZE"], e.name)]) == 2
    error_message = "The API's processes and pool size must be set where the connection budget can see them"
  }
  assert {
    condition     = aws_cloudfront_distribution.main.web_acl_id == aws_wafv2_web_acl.site[0].arn && aws_wafv2_web_acl.site[0].scope == "CLOUDFRONT"
    error_message = "The per-visitor limits must sit in front of CloudFront"
  }
  assert {
    condition     = aws_sns_topic_subscription.email[0].endpoint == "owner@example.com" && length(aws_cloudwatch_metric_alarm.db) == 4
    error_message = "Alarms must reach the owner, and a burstable database needs its credit alarm"
  }
}

run "without_domain" {
  variables {
    use_custom_domain     = false
    stripe_webhook_secret = "whsec_x"
  }

  assert {
    condition     = output.site_url == "https://d111111abcdef8.cloudfront.net"
    error_message = "Without a domain the site lives at CloudFront's address"
  }
  assert {
    condition     = strcontains(aws_cloudfront_function.viewer_request.code, "var HOST = \"\"")
    error_message = "Nothing to redirect to"
  }
  assert {
    condition     = length(aws_route53_record.site) == 0 && length(aws_acm_certificate.site) == 0 && length(aws_sesv2_email_identity.site) == 0
    error_message = "No DNS without a domain"
  }
  assert {
    condition     = aws_lb_listener.main.port == 80 && local.email_from == "owner@example.com"
    error_message = "Fallbacks are wrong"
  }
  assert {
    condition     = contains([for s in jsondecode(aws_ecs_task_definition.app["api"].container_definitions)[0].secrets : s.name], "STRIPE_WEBHOOK_SECRET")
    error_message = "The webhook secret is missing"
  }
}

run "destroy_needs_no_secrets" {
  command = plan
  variables {
    admin_email       = ""
    admin_password    = ""
    stripe_secret_key = ""
    openai_api_key    = ""
    qdrant_url        = ""
    qdrant_api_key    = ""
  }
}

run "production_keeps_backups" {
  command = plan
  variables {
    environment = "prod"
  }
  assert {
    condition     = aws_db_instance.main.backup_retention_period == 7 && !aws_db_instance.main.skip_final_snapshot
    error_message = "Production must keep backups and a final snapshot"
  }
}

run "production_runs_two_of_each" {
  command = plan
  variables {
    environment = "prod"
  }
  assert {
    condition     = alltrue([for t in aws_appautoscaling_target.svc : t.min_capacity == 2])
    error_message = "Production keeps two copies of each service, so losing one data centre doesn't take the site down"
  }
  # The services already exist from the runs above. A deploy must leave the running count
  # to autoscaling (which raises it to the new minimum) instead of resetting it.
  assert {
    condition     = alltrue([for s in aws_ecs_service.app : s.desired_count == 1])
    error_message = "A deploy must not reset the number of running copies"
  }
}

run "database_too_small_for_the_api" {
  command = plan
  variables {
    api_max_tasks = 20 # 20 x 2 x 4 + 10 = 170 connections; db.t4g.micro allows about 80
  }
  expect_failures = [aws_appautoscaling_target.svc]
}

run "larger_database_allows_more_copies" {
  command = plan
  variables {
    api_max_tasks     = 20
    db_instance_class = "db.t4g.medium"
  }
}

run "min_above_max" {
  command = plan
  variables {
    advisor_min_tasks = 5
    advisor_max_tasks = 3
  }
  expect_failures = [aws_appautoscaling_target.svc]
}

run "without_waf" {
  command = plan
  variables {
    enable_waf = false
  }
  assert {
    condition     = length(aws_wafv2_web_acl.site) == 0 && aws_cloudfront_distribution.main.web_acl_id == null
    error_message = "With enable_waf = false nothing should be created"
  }
}

run "bad_environment" {
  command = plan
  variables {
    environment = "staging"
  }
  expect_failures = [var.environment]
}
