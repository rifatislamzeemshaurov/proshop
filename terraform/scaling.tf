# --- Automatic scaling ---------------------------------------------------------------------
#
# Pages, scripts and photos come from CloudFront and scale on their own. The two services
# behind the load balancer add copies when they get busy and remove them when it's quiet:
#
#   api       CPU above 60%, or more than 600 requests per copy per minute
#   advisor   CPU above 50%, or more than 120 questions per copy per minute
#             (an answer mostly waits on OpenAI, so CPU alone would never rise)
#
# With two rules, a service grows when either is over its target and shrinks only when
# both are under. Growing takes 1-3 minutes; shrinking waits 5, so a short lull keeps
# the capacity.

locals {
  scaling = {
    api = {
      min             = coalesce(var.api_min_tasks, var.environment == "prod" ? 2 : 1)
      max             = var.api_max_tasks
      cpu_target      = 60
      requests_target = 600
    }
    advisor = {
      min             = coalesce(var.advisor_min_tasks, var.environment == "prod" ? 2 : 1)
      max             = var.advisor_max_tasks
      cpu_target      = 50
      requests_target = 120
    }
  }

  # The advisor counts its limits in each copy's memory. Sharing the site-wide numbers
  # out between the most copies that can run keeps the total under them at any size.
  advisor_llm_per_copy     = max(1, floor(var.advisor_llm_per_day / var.advisor_max_tasks))
  advisor_visitor_per_copy = max(10, floor(200 / var.advisor_max_tasks)) # questions per visitor per day

  # --- Database connection budget ---
  # Every API process keeps its own pool, so at full size the API may hold
  #   max copies x processes per copy x pool size   (+10 for start-up jobs and RDS itself)
  # connections. That must stay under 80% of what the database allows, which RDS sets
  # from its memory (about 1 per 9.5 MB, less what the system keeps).
  api_workers           = 2
  db_pool_size          = 4
  db_connections_needed = local.scaling.api.max * local.api_workers * local.db_pool_size + 10
  db_max_connections = lookup({
    "db.t4g.micro"   = 80
    "db.t4g.small"   = 180
    "db.t4g.medium"  = 400
    "db.t4g.large"   = 800
    "db.t4g.xlarge"  = 1600
    "db.t4g.2xlarge" = 3300
    "db.m7g.large"   = 800
    "db.m7g.xlarge"  = 1600
    "db.r7g.large"   = 1600
    "db.r7g.xlarge"  = 3300
  }, var.db_instance_class, 5000)
}

resource "aws_appautoscaling_target" "svc" {
  for_each           = local.scaling
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.app[each.key].name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = each.value.min
  max_capacity       = each.value.max

  lifecycle {
    precondition {
      condition     = each.value.min >= 1 && each.value.min <= each.value.max
      error_message = "${each.key}: the minimum number of copies must be at least 1 and no more than the maximum (${each.value.max})."
    }
    precondition {
      condition     = each.key != "api" || local.db_connections_needed <= floor(local.db_max_connections * 0.8)
      error_message = "At ${local.scaling.api.max} copies the API could open ${local.db_connections_needed} database connections, more than ${var.db_instance_class} safely allows (${floor(local.db_max_connections * 0.8)}). Lower api_max_tasks or use a larger db_instance_class."
    }
  }
}

resource "aws_appautoscaling_policy" "cpu" {
  for_each           = aws_appautoscaling_target.svc
  name               = "${local.name}-${each.key}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = each.value.service_namespace
  resource_id        = each.value.resource_id
  scalable_dimension = each.value.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value       = local.scaling[each.key].cpu_target
    scale_out_cooldown = 60
    scale_in_cooldown  = 300
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "requests" {
  for_each           = aws_appautoscaling_target.svc
  name               = "${local.name}-${each.key}-requests"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = each.value.service_namespace
  resource_id        = each.value.resource_id
  scalable_dimension = each.value.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value       = local.scaling[each.key].requests_target
    scale_out_cooldown = 60
    scale_in_cooldown  = 300
    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_lb.main.arn_suffix}/${aws_lb_target_group.app[each.key].arn_suffix}"
    }
  }
}
