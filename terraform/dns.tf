# Everything here exists only when use_custom_domain is true. The hosted zone for
# domain_name must already be in this account's Route 53.

data "aws_route53_zone" "root" {
  count        = var.use_custom_domain ? 1 : 0
  name         = var.domain_name
  private_zone = false
}

# --- Certificates (free, renewed automatically) --------------------------------------------

resource "aws_acm_certificate" "site" {
  count             = var.use_custom_domain ? 1 : 0
  provider          = aws.us_east_1
  domain_name       = local.fqdn
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_acm_certificate" "origin" {
  count             = var.use_custom_domain ? 1 : 0
  domain_name       = local.origin_fqdn
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

# The proof that this account controls each name
locals {
  validation = {
    site   = var.use_custom_domain ? one(aws_acm_certificate.site[0].domain_validation_options) : null
    origin = var.use_custom_domain ? one(aws_acm_certificate.origin[0].domain_validation_options) : null
  }
}

resource "aws_route53_record" "validation" {
  for_each        = var.use_custom_domain ? toset(["site", "origin"]) : toset([])
  zone_id         = data.aws_route53_zone.root[0].zone_id
  name            = local.validation[each.key].resource_record_name
  type            = local.validation[each.key].resource_record_type
  records         = [local.validation[each.key].resource_record_value]
  ttl             = 300
  allow_overwrite = true # a previous deployment may have left it behind
}

resource "aws_acm_certificate_validation" "site" {
  count                   = var.use_custom_domain ? 1 : 0
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.site[0].arn
  validation_record_fqdns = [aws_route53_record.validation["site"].fqdn]
}

resource "aws_acm_certificate_validation" "origin" {
  count                   = var.use_custom_domain ? 1 : 0
  certificate_arn         = aws_acm_certificate.origin[0].arn
  validation_record_fqdns = [aws_route53_record.validation["origin"].fqdn]
}

# --- Addresses --------------------------------------------------------------------------------

resource "aws_route53_record" "site" {
  for_each = var.use_custom_domain ? toset(["A", "AAAA"]) : toset([])
  zone_id  = data.aws_route53_zone.root[0].zone_id
  name     = local.fqdn
  type     = each.key
  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "origin" {
  count   = var.use_custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.root[0].zone_id
  name    = local.origin_fqdn
  type    = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = false
  }
}

# --- Email (Amazon SES) ---------------------------------------------------------------------------
# Proves to mail providers that ProShop's messages are genuine, so they reach the inbox:
# DKIM signs every message, SPF names the sender, DMARC tells receivers to distrust fakes.

resource "aws_sesv2_email_identity" "site" {
  count          = var.use_custom_domain ? 1 : 0
  email_identity = local.fqdn
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

resource "aws_route53_record" "dkim" {
  count   = var.use_custom_domain ? 3 : 0
  zone_id = data.aws_route53_zone.root[0].zone_id
  name    = "${aws_sesv2_email_identity.site[0].dkim_signing_attributes[0].tokens[count.index]}._domainkey.${local.fqdn}"
  type    = "CNAME"
  ttl     = 300
  records = ["${aws_sesv2_email_identity.site[0].dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
}

resource "aws_sesv2_email_identity_mail_from_attributes" "site" {
  count                  = var.use_custom_domain ? 1 : 0
  email_identity         = aws_sesv2_email_identity.site[0].email_identity
  mail_from_domain       = "mail.${local.fqdn}"
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

resource "aws_route53_record" "mail_from_mx" {
  count   = var.use_custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.root[0].zone_id
  name    = "mail.${local.fqdn}"
  type    = "MX"
  ttl     = 300
  records = ["10 feedback-smtp.${local.region}.amazonses.com"]
}

resource "aws_route53_record" "mail_from_spf" {
  count   = var.use_custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.root[0].zone_id
  name    = "mail.${local.fqdn}"
  type    = "TXT"
  ttl     = 300
  records = ["v=spf1 include:amazonses.com ~all"]
}

resource "aws_route53_record" "dmarc" {
  count   = var.use_custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.root[0].zone_id
  name    = "_dmarc.${local.fqdn}"
  type    = "TXT"
  ttl     = 300
  records = ["v=DMARC1; p=quarantine; adkim=r; aspf=r"]
}
