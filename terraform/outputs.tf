output "site_url" {
  description = "The site's public address"
  value       = local.site_url
}

output "cloudfront_url" {
  description = "CloudFront's own address. Redirects to site_url when a custom domain is used"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "cloudfront_id" {
  value = aws_cloudfront_distribution.main.id
}

output "frontend_bucket" {
  value = aws_s3_bucket.site["frontend"].id
}

output "media_bucket" {
  value = aws_s3_bucket.site["media"].id
}

output "api_repository" {
  value = aws_ecr_repository.app["api"].repository_url
}

output "advisor_repository" {
  value = aws_ecr_repository.app["advisor"].repository_url
}

output "cluster" {
  value = aws_ecs_cluster.main.name
}

output "dashboard_url" {
  description = "Traffic, copies running, response times, errors and the database, on one page"
  value       = "https://${local.region}.console.aws.amazon.com/cloudwatch/home?region=${local.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.main.dashboard_name}"
}
