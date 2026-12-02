# One HTTPS address for everything:
#
#   /                 the Next.js site          S3 (private)
#   /images/*         product photos            S3 (private)
#   /api/chat         AI advisor                load balancer
#   /api/*            Django API                load balancer
#   /django-admin/*   Django's own admin        load balancer
#   /static/*         its styles and scripts    load balancer

locals {
  s3_origin    = { frontend = "frontend", media = "media" }
  alb_origin   = "backend"
  frontend_out = "${path.module}/../frontend-next/out"

  # Every page the frontend build produced, for the routing function.
  pages = {
    for f in fileset(local.frontend_out, "**/*.html") : "/${trimsuffix(f, ".html")}" => 1
    if !contains(["index.html", "404.html", "_not-found.html", "product/_.html"], f)
  }
}

resource "aws_cloudfront_function" "viewer_request" {
  name    = "${local.name}-viewer-request"
  runtime = "cloudfront-js-2.0"
  comment = "Redirects other addresses to the site's own, and maps page addresses to files"
  publish = true
  code = replace(replace(
    file("${path.module}/viewer-request.js"),
    "__HOST__", var.use_custom_domain ? local.fqdn : ""),
  "__PAGES__", jsonencode(local.pages))
}

resource "aws_cloudfront_origin_access_control" "s3" {
  name                              = local.name
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# --- Caching ---------------------------------------------------------------------------

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_origin_request_policy" "all_viewer" {
  name = "Managed-AllViewer"
}

# The public catalog is kept for the few seconds Django allows. Anyone signed in has
# their own copy (the token is part of the key), and Django tells CloudFront not to keep it.
resource "aws_cloudfront_cache_policy" "catalog" {
  name        = "${local.name}-catalog"
  min_ttl     = 0
  default_ttl = 0
  max_ttl     = 300

  parameters_in_cache_key_and_forwarded_to_origin {
    enable_accept_encoding_brotli = true
    enable_accept_encoding_gzip   = true
    cookies_config { cookie_behavior = "none" }
    headers_config {
      header_behavior = "whitelist"
      headers { items = ["Authorization"] }
    }
    query_strings_config {
      query_string_behavior = "whitelist"
      query_strings { items = ["keyword", "page", "category"] }
    }
  }
}

# --- Security headers ----------------------------------------------------------------------

resource "aws_cloudfront_response_headers_policy" "site" {
  name = "${local.name}-site"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      override                   = true
    }
    content_type_options { override = true }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
    # Each page also carries a stricter script policy listing its exact scripts
    # (frontend-next/scripts/postbuild.mjs). Browsers enforce both.
    content_security_policy {
      override = true
      content_security_policy = join("; ", [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://js.stripe.com https://*.js.stripe.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self' https://api.stripe.com",
        "frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "upgrade-insecure-requests",
      ])
    }
  }

  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(), microphone=(), geolocation=()"
      override = true
    }
  }
}

# Uploaded files are only ever pictures: even if one weren't, it could do nothing.
resource "aws_cloudfront_response_headers_policy" "media" {
  name = "${local.name}-media"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      override                   = true
    }
    content_type_options { override = true }
    content_security_policy {
      content_security_policy = "default-src 'none'; sandbox"
      override                = true
    }
  }
}

# --- Distribution ------------------------------------------------------------------------------

resource "aws_cloudfront_distribution" "main" {
  enabled             = true
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  price_class         = "PriceClass_200"
  comment             = local.name
  aliases             = var.use_custom_domain ? [local.fqdn] : []
  default_root_object = "index.html"
  web_acl_id          = var.enable_waf ? aws_wafv2_web_acl.site[0].arn : null

  viewer_certificate {
    cloudfront_default_certificate = !var.use_custom_domain
    acm_certificate_arn            = var.use_custom_domain ? aws_acm_certificate_validation.site[0].certificate_arn : null
    ssl_support_method             = var.use_custom_domain ? "sni-only" : null
    minimum_protocol_version       = var.use_custom_domain ? "TLSv1.2_2021" : null
  }

  dynamic "origin" {
    for_each = aws_s3_bucket.site
    content {
      origin_id                = local.s3_origin[origin.key]
      domain_name              = origin.value.bucket_regional_domain_name
      origin_access_control_id = aws_cloudfront_origin_access_control.s3.id
    }
  }

  origin {
    origin_id   = local.alb_origin
    domain_name = var.use_custom_domain ? local.origin_fqdn : aws_lb.main.dns_name

    custom_origin_config {
      http_port                = 80
      https_port               = 443
      origin_protocol_policy   = var.use_custom_domain ? "https-only" : "http-only"
      origin_ssl_protocols     = ["TLSv1.2"]
      origin_read_timeout      = 45
      origin_keepalive_timeout = 30
    }
    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origin.result
    }
    custom_header {
      name  = "X-Viewer-Proto" # visitors always arrive over HTTPS; tells Django so
      value = "https"
    }
  }

  # The site
  default_cache_behavior {
    target_origin_id           = local.s3_origin.frontend
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    viewer_protocol_policy     = "redirect-to-https"
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.viewer_request.arn
    }
  }

  # The backend. Order matters: the first match wins.
  dynamic "ordered_cache_behavior" {
    for_each = [
      { path = "/api/chat", cache = data.aws_cloudfront_cache_policy.disabled.id },
      { path = "/api/products/*", cache = aws_cloudfront_cache_policy.catalog.id },
      { path = "/api/*", cache = data.aws_cloudfront_cache_policy.disabled.id },
      { path = "/django-admin/*", cache = data.aws_cloudfront_cache_policy.disabled.id },
      { path = "/static/*", cache = data.aws_cloudfront_cache_policy.optimized.id },
    ]
    content {
      path_pattern             = ordered_cache_behavior.value.path
      target_origin_id         = local.alb_origin
      allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
      cached_methods           = ["GET", "HEAD"]
      viewer_protocol_policy   = "https-only" # never let a password or token travel over plain HTTP, even once
      compress                 = true
      cache_policy_id          = ordered_cache_behavior.value.cache
      origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
      function_association {
        event_type   = "viewer-request"
        function_arn = aws_cloudfront_function.viewer_request.arn
      }
    }
  }

  # Product photos
  ordered_cache_behavior {
    path_pattern               = "/images/*"
    target_origin_id           = local.s3_origin.media
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    viewer_protocol_policy     = "redirect-to-https"
    compress                   = false # already compressed
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.media.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.viewer_request.arn
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  depends_on = [aws_route53_record.origin]
}
