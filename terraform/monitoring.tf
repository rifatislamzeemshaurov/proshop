# --- Alarms and dashboard ----------------------------------------------------------------------
# Alarms are emailed to alarm_email (or admin_email). AWS sends a confirmation link first;
# nothing arrives until it is clicked.

locals {
  alarm_email = var.alarm_email != "" ? var.alarm_email : var.admin_email
  slow_p95    = { api = 1.5, advisor = 10 } # seconds; an advisor answer waits on OpenAI
  tg_dims = { for k, tg in aws_lb_target_group.app : k => {
    TargetGroup  = tg.arn_suffix
    LoadBalancer = aws_lb.main.arn_suffix
  } }
  alarm_to = [aws_sns_topic.alarms.arn]
}

resource "aws_sns_topic" "alarms" {
  name = "${local.name}-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count     = local.alarm_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = local.alarm_email
}

# --- Services ---

# Running flat out for 15 minutes: either raise the max (it's a cost ceiling) or find out why.
resource "aws_cloudwatch_metric_alarm" "at_max" {
  for_each            = local.scaling
  alarm_name          = "${local.name}-${each.key}-at-max-copies"
  alarm_description   = "${each.key} has run at its maximum of ${each.value.max} copies for 15 minutes"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = local.tg_dims[each.key]
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 3
  threshold           = each.value.max
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_to
  ok_actions          = local.alarm_to
}

resource "aws_cloudwatch_metric_alarm" "errors" {
  for_each            = local.scaling
  alarm_name          = "${local.name}-${each.key}-errors"
  alarm_description   = "More than 2% of ${each.key} requests failed with a server error over 5 minutes"
  evaluation_periods  = 1
  threshold           = 2
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_to
  ok_actions          = local.alarm_to

  metric_query {
    id          = "rate"
    expression  = "IF(requests >= 50, 100 * errors / requests, 0)" # a handful of requests is too few to judge
    label       = "Server errors (%)"
    return_data = true
  }
  metric_query {
    id = "errors"
    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "HTTPCode_Target_5XX_Count"
      dimensions  = local.tg_dims[each.key]
      stat        = "Sum"
      period      = 300
    }
  }
  metric_query {
    id = "requests"
    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "RequestCount"
      dimensions  = local.tg_dims[each.key]
      stat        = "Sum"
      period      = 300
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "slow" {
  for_each            = local.scaling
  alarm_name          = "${local.name}-${each.key}-slow"
  alarm_description   = "1 in 20 ${each.key} requests took longer than ${local.slow_p95[each.key]} s for 10 minutes"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "TargetResponseTime"
  dimensions          = local.tg_dims[each.key]
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 2
  threshold           = local.slow_p95[each.key]
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_to
  ok_actions          = local.alarm_to
}

resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  for_each            = local.scaling
  alarm_name          = "${local.name}-${each.key}-unhealthy"
  alarm_description   = "A copy of ${each.key} has failed its health check for 5 minutes"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  dimensions          = local.tg_dims[each.key]
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_to
  ok_actions          = local.alarm_to
}

# --- Database (the one part that doesn't add copies by itself) ---

locals {
  db_dims = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  db_alarms = { for k, v in {
    cpu = {
      description = "Database CPU above 80% for 15 minutes: time for a larger db_instance_class"
      metric      = "CPUUtilization", statistic = "Average", threshold = 80, operator = "GreaterThanThreshold"
    }
    connections = {
      description = "Database connections above 80% of what ${var.db_instance_class} allows"
      metric      = "DatabaseConnections", statistic = "Maximum", threshold = floor(local.db_max_connections * 0.8), operator = "GreaterThanThreshold"
    }
    storage = {
      description = "Less than 2 GB of database storage free"
      metric      = "FreeStorageSpace", statistic = "Minimum", threshold = 2 * 1024 * 1024 * 1024, operator = "LessThanThreshold"
    }
    # RDS runs burstable (t) sizes in "unlimited" mode: they never slow down, but CPU used
    # beyond what the size includes is charged extra. A size that keeps doing that is too small.
    credits = {
      description = "Database is using more CPU than ${var.db_instance_class} includes, which AWS charges extra for: time for a larger db_instance_class"
      metric      = "CPUSurplusCreditsCharged", statistic = "Maximum", threshold = 0, operator = "GreaterThanThreshold"
    }
  } : k => v if k != "credits" || startswith(var.db_instance_class, "db.t") }
}

resource "aws_cloudwatch_metric_alarm" "db" {
  for_each            = local.db_alarms
  alarm_name          = "${local.name}-db-${each.key}"
  alarm_description   = each.value.description
  namespace           = "AWS/RDS"
  metric_name         = each.value.metric
  dimensions          = local.db_dims
  statistic           = each.value.statistic
  period              = 300
  evaluation_periods  = 3
  threshold           = each.value.threshold
  comparison_operator = each.value.operator
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_to
  ok_actions          = local.alarm_to
}

# --- Dashboard ---

locals {
  per_service = { for k in keys(local.scaling) : k => ["AWS/ApplicationELB", "", "TargetGroup", local.tg_dims[k].TargetGroup, "LoadBalancer", local.tg_dims[k].LoadBalancer] }
  widget      = { type = "metric", width = 12, height = 6 }
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = local.name
  dashboard_body = jsonencode({
    widgets = concat(
      [for i, w in [
        { title = "Requests per minute", metric = "RequestCount", stat = "Sum", period = 60 },
        { title = "Copies running", metric = "HealthyHostCount", stat = "Average", period = 60 },
        { title = "Response time p95 (s)", metric = "TargetResponseTime", stat = "p95", period = 60 },
        { title = "Server errors", metric = "HTTPCode_Target_5XX_Count", stat = "Sum", period = 60 },
        ] : merge(local.widget, {
          x = (i % 2) * 12, y = floor(i / 2) * 6
          properties = {
            title   = w.title, region = local.region, view = "timeSeries", stat = w.stat, period = w.period
            metrics = [for k, m in local.per_service : concat([m[0], w.metric], slice(m, 2, 6), [{ label = k }])]
          }
      })],
      [
        merge(local.widget, {
          x = 0, y = 12
          properties = {
            title   = "CPU per service (%)", region = local.region, view = "timeSeries", stat = "Average", period = 60
            metrics = [for k in keys(local.scaling) : ["AWS/ECS", "CPUUtilization", "ClusterName", aws_ecs_cluster.main.name, "ServiceName", k, { label = k }]]
          }
        }),
        merge(local.widget, {
          x = 12, y = 12
          properties = {
            title = "Database", region = local.region, view = "timeSeries", period = 60
            metrics = [
              ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", aws_db_instance.main.identifier, { label = "CPU %", stat = "Average" }],
              ["AWS/RDS", "DatabaseConnections", "DBInstanceIdentifier", aws_db_instance.main.identifier, { label = "Connections", stat = "Maximum", yAxis = "right" }],
            ]
          }
        }),
      ],
      var.enable_waf ? [merge(local.widget, {
        x = 0, y = 18, width = 24
        properties = {
          title = "Requests refused by the per-visitor limits", region = "us-east-1", view = "timeSeries", stat = "Sum", period = 60
          metrics = [for rule in ["known-bad-addresses", "chat-per-visitor", "api-per-visitor"] :
          ["AWS/WAFV2", "BlockedRequests", "WebACL", local.name, "Rule", "${local.name}-${rule}", { label = rule }]]
        }
      })] : [],
    )
  })
}
