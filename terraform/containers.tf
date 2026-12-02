# --- Load balancer -------------------------------------------------------------------
# Reachable only from CloudFront's addresses, over HTTPS when a domain is used, and only
# with the secret header that this site's own distribution adds. Anyone else gets a 403,
# including someone else's CloudFront distribution pointed here.

locals {
  origin_port = var.use_custom_domain ? 443 : 80
}

resource "aws_lb" "main" {
  name                       = local.name
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = aws_subnet.public[*].id
  drop_invalid_header_fields = true
  idle_timeout               = 60
}

resource "aws_lb_target_group" "app" {
  for_each             = { api = { port = 8000, health = "/healthz" }, advisor = { port = 8001, health = "/health" } }
  name                 = "${local.name}-${each.key}"
  port                 = each.value.port
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = aws_vpc.main.id
  deregistration_delay = 20
  # Send each request to the copy with the least work in hand, so a few long advisor
  # answers don't pile up on one copy while another sits idle.
  load_balancing_algorithm_type = "least_outstanding_requests"

  health_check {
    path                = each.value.health
    interval            = 15
    timeout             = 6
    healthy_threshold   = 2
    unhealthy_threshold = 4
  }
}

resource "aws_lb_listener" "main" {
  load_balancer_arn = aws_lb.main.arn
  port              = local.origin_port
  protocol          = var.use_custom_domain ? "HTTPS" : "HTTP"
  ssl_policy        = var.use_custom_domain ? "ELBSecurityPolicy-TLS13-1-2-2021-06" : null
  certificate_arn   = var.use_custom_domain ? aws_acm_certificate_validation.origin[0].certificate_arn : null

  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "Forbidden"
      status_code  = "403"
    }
  }
}

resource "aws_lb_listener_rule" "advisor" {
  listener_arn = aws_lb_listener.main.arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app["advisor"].arn
  }
  condition {
    http_header {
      http_header_name = "X-Origin-Verify"
      values           = [random_password.origin.result]
    }
  }
  condition {
    path_pattern { values = ["/api/chat"] }
  }
}

resource "aws_lb_listener_rule" "api" {
  listener_arn = aws_lb_listener.main.arn
  priority     = 20
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app["api"].arn
  }
  condition {
    http_header {
      http_header_name = "X-Origin-Verify"
      values           = [random_password.origin.result]
    }
  }
}

# --- Permissions -----------------------------------------------------------------------

data "aws_iam_policy_document" "ecs_tasks" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

# Used by ECS itself: pull the image, write logs, hand over this app's secrets.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secrets" {
  name = "secrets"
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "ssm:GetParameters"
      Resource = "arn:aws:ssm:${local.region}:${data.aws_caller_identity.current.account_id}:parameter/${var.project_name}/${var.environment}/*"
    }]
  })
}

# Used by the API's own code: product photos, and sending mail as one address.
resource "aws_iam_role" "api" {
  name               = "${local.name}-api"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

resource "aws_iam_role_policy" "api" {
  name = "app"
  role = aws_iam_role.api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = "${aws_s3_bucket.site["media"].arn}/images/*"
      },
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.site["media"].arn
      },
      {
        Effect    = "Allow"
        Action    = ["ses:SendEmail", "ses:SendRawEmail"]
        Resource  = "*" # while SES is in its sandbox this is also checked against each recipient
        Condition = { StringLike = { "ses:FromAddress" = [local.email_from, "*<${local.email_from}>"] } }
      },
    ]
  })
}

# The advisor needs nothing from AWS.
resource "aws_iam_role" "advisor" {
  name               = "${local.name}-advisor"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks.json
}

# --- Containers ---------------------------------------------------------------------------

resource "aws_ecs_cluster" "main" {
  name = local.name
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = toset(["api", "advisor"])
  name              = "/ecs/${local.name}-${each.key}"
  retention_in_days = 14
}

locals {
  services = {
    api = {
      port   = 8000
      cpu    = var.container_cpu
      memory = var.container_memory
      role   = aws_iam_role.api.arn
      sg     = aws_security_group.api.id
      env = {
        DJANGO_DEBUG         = "false"
        SITE_URL             = local.site_url
        DJANGO_ALLOWED_HOSTS = local.site_host
        DB_HOST              = aws_db_instance.main.address
        DB_PORT              = tostring(aws_db_instance.main.port)
        DB_NAME              = aws_db_instance.main.db_name
        DB_USER              = aws_db_instance.main.username
        DB_SSLMODE           = "verify-full"
        DB_SSLROOTCERT       = "/etc/ssl/rds.pem"
        MEDIA_BUCKET         = aws_s3_bucket.site["media"].id
        AWS_REGION           = local.region
        EMAIL_PROVIDER       = "ses"
        EMAIL_FROM           = "ProShop <${local.email_from}>"
        ADMIN_EMAIL          = var.admin_email
        TRUSTED_PROXIES      = "2" # CloudFront and the load balancer
        # Fixed here, because the database connection budget (scaling.tf) is worked out from them.
        WEB_WORKERS  = tostring(local.api_workers)
        WEB_THREADS  = "4"
        DB_POOL_SIZE = tostring(local.db_pool_size)
      }
      secrets = local.api_secret_names
    }
    advisor = {
      port   = 8001
      cpu    = var.advisor_cpu
      memory = var.advisor_memory
      role   = aws_iam_role.advisor.arn
      sg     = aws_security_group.advisor.id
      env = {
        CATALOG_URL     = "${local.site_url}/api/products/all/"
        QDRANT_URL      = var.qdrant_url
        OPENAI_MODEL    = var.openai_model
        TRUSTED_PROXIES = "2"
        # Each copy keeps its own count, so the site-wide limits are shared out between
        # the most copies that can run: together they can never go over.
        ADVISOR_LLM_PER_DAY = tostring(local.advisor_llm_per_copy)
        ADVISOR_PER_DAY     = tostring(local.advisor_visitor_per_copy)
      }
      secrets = local.advisor_secret_names
    }
  }
}

resource "aws_ecs_task_definition" "app" {
  for_each                 = local.services
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = each.value.role

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([{
    name         = each.key
    image        = "${aws_ecr_repository.app[each.key].repository_url}:${var.image_tag}"
    essential    = true
    portMappings = [{ containerPort = each.value.port, protocol = "tcp" }]
    environment  = [for k, v in each.value.env : { name = k, value = v }]
    secrets = [for k in each.value.secrets : { name = k, valueFrom = aws_ssm_parameter.secret[k].arn }
    if contains(local.secret_names, k)]
    linuxParameters = {
      initProcessEnabled = true
      capabilities       = { drop = ["ALL"] }
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.app[each.key].name
        "awslogs-region"        = local.region
        "awslogs-stream-prefix" = each.key
      }
    }
  }])
}

resource "aws_ecs_service" "app" {
  for_each                          = local.services
  name                              = each.key
  cluster                           = aws_ecs_cluster.main.id
  task_definition                   = aws_ecs_task_definition.app[each.key].arn
  desired_count                     = local.scaling[each.key].min
  health_check_grace_period_seconds = 180

  # A release starts the new copies before stopping the old ones, so capacity never dips.
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  # The minimum always runs on regular Fargate; copies added under load may use Spot.
  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    base              = local.scaling[each.key].min
    weight            = 1
  }
  dynamic "capacity_provider_strategy" {
    for_each = var.use_fargate_spot ? [1] : []
    content {
      capacity_provider = "FARGATE_SPOT"
      weight            = 3
    }
  }

  # Autoscaling owns the number of copies once the service exists; without this every
  # deploy would reset it to the minimum in the middle of a busy period.
  lifecycle {
    ignore_changes = [desired_count]
  }

  # A release that never becomes healthy is undone automatically.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [each.value.sg]
    assign_public_ip = true # outbound only; the security group lets nothing in but the load balancer
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app[each.key].arn
    container_name   = each.key
    container_port   = each.value.port
  }

  depends_on = [
    aws_lb_listener_rule.api,
    aws_lb_listener_rule.advisor,
    aws_iam_role_policy.execution_secrets,
    aws_iam_role_policy_attachment.execution,
    aws_route_table_association.public,
    aws_vpc_security_group_ingress_rule.db_from_api,
    aws_ecs_cluster_capacity_providers.main,
  ]
}
