# Builds everything and puts it on AWS. Run it again at any time to release a new version.
#
#   .\scripts\deploy.ps1                       (the "dev" environment)
#   .\scripts\deploy.ps1 -Environment prod
#   .\scripts\deploy.ps1 -FrontendOnly         (only the website: about 2 minutes, servers untouched)
param(
    [ValidateSet("dev", "test", "prod")]
    [string]$Environment = "dev",
    [switch]$FrontendOnly
)
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\load-env.ps1"
Confirm-EnvFile
Set-Location $Root
$started = Get-Date

function Write-Step([string]$Text) { Write-Host ""; Write-Host "== $Text" -ForegroundColor Cyan }

# --- 1. Is everything in place? ------------------------------------------------------
Write-Step "Checking tools, settings and the AWS account"
Confirm-Tool "aws" "Get it from https://aws.amazon.com/cli/"
Confirm-Tool "terraform" "Install it with:  winget install Hashicorp.Terraform   (then open a new terminal)"
Confirm-Tool "node" "Get it from https://nodejs.org/"
if (-not $FrontendOnly) {
    Confirm-Tool "docker" "Get Docker Desktop from https://www.docker.com/"
    Invoke-Quiet { docker info } | Out-Null
    if ($LASTEXITCODE -ne 0) { Stop-Deploy "Docker isn't running. Start Docker Desktop, wait until it is ready, then run this again." }
}

if (-not (Read-EnvValue "ADMIN_EMAIL")) {
    $email = Read-Host "Email address for your admin account on the live site"
    if ($email -notmatch '^\S+@\S+\.\S+$') { Stop-Deploy "That doesn't look like an email address." }
    Save-EnvValue "ADMIN_EMAIL" $email.Trim().ToLower()
    $env:TF_VAR_admin_email = Read-EnvValue "ADMIN_EMAIL"
}
if (-not (Read-EnvValue "ADMIN_PASSWORD")) {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Save-EnvValue "ADMIN_PASSWORD" ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x')
    $env:TF_VAR_admin_password = Read-EnvValue "ADMIN_PASSWORD"
    Write-Host "  Generated an admin password and saved it in .env (ADMIN_PASSWORD)."
}
foreach ($name in "STRIPE_SECRET_KEY", "STRIPE_PUBLISHABLE_KEY", "QDRANT_URL", "QDRANT_API_KEY") {
    if (-not (Read-EnvValue $name)) { Stop-Deploy "$name is not set in .env." }
}
if ($UseDomain -and -not (Read-EnvValue "DOMAIN_NAME")) { Stop-Deploy "USE_CUSTOM_DOMAIN is true but DOMAIN_NAME is not set in .env." }
if (-not (Read-EnvValue "OPENAI_API_KEY")) { Write-Host "  OPENAI_API_KEY is not set: the advisor will answer with simple templates." -ForegroundColor Yellow }

$publishable = Read-EnvValue "STRIPE_PUBLISHABLE_KEY"
if ($publishable.Substring(0, 7) -ne ((Read-EnvValue "STRIPE_SECRET_KEY").Substring(0, 7) -replace '^[sr]k_', 'pk_')) {
    Stop-Deploy "STRIPE_PUBLISHABLE_KEY and STRIPE_SECRET_KEY don't match: one is a test key and the other a live key."
}
$env:NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = $publishable # the website is built with exactly this key, never an older one
Confirm-AwsAccount
$siteUrl = if ($UseDomain) { "https://$(Read-EnvValue 'APP_SUBDOMAIN' 'proshop').$(Read-EnvValue 'DOMAIN_NAME')" } else { "" }
Write-Host "  $ProjectName-$Environment in $Region $siteUrl" -ForegroundColor Green

# --- 2. The website -------------------------------------------------------------------
# First, because Terraform puts the list of its pages into the CloudFront function.
Write-Step "Building the website"
Push-Location frontend-next
npm install --no-audit --no-fund --loglevel=error
Assert-Success "npm install"
npm run build
Assert-Success "npm run build"
Pop-Location
if (-not (Test-Path "frontend-next\out\index.html")) { Stop-Deploy "The website build produced no pages." }

if ($FrontendOnly) {
    # The servers, database and images stay as they are. Only CloudFront's list of pages is
    # refreshed, in case a page was added; Terraform leaves it alone if nothing changed.
    Write-Step "Updating the list of pages at CloudFront"
    if (-not (Select-Workspace $Environment)) { Stop-Deploy "Nothing is deployed to $Environment yet. Run the full deploy once first." }
    $env:TF_VAR_environment = $Environment
    terraform -chdir=terraform apply -input=false -auto-approve "-target=aws_cloudfront_function.viewer_request"
    Assert-Success "terraform apply (CloudFront function)"
    if (-not $siteUrl) { $siteUrl = terraform -chdir=terraform output -raw site_url }
} else {
    # --- 3. The container images ------------------------------------------------------------
    Write-Step "Preparing the image repositories"
    if (-not (Select-Workspace $Environment)) {
        terraform -chdir=terraform workspace new $Environment
        Assert-Success "terraform workspace new"
    }
    $env:TF_VAR_environment = $Environment
    terraform -chdir=terraform apply -input=false -auto-approve "-target=aws_ecr_repository.app"
    Assert-Success "terraform apply (image repositories)"
    $apiRepo = terraform -chdir=terraform output -raw api_repository
    $advisorRepo = terraform -chdir=terraform output -raw advisor_repository
    Assert-Success "terraform output"

    Write-Step "Building and uploading the images"
    $tag = Get-Date -Format "yyyyMMddHHmmss"
    # Through cmd, because PowerShell's own pipe damages the password.
    cmd /c "aws ecr get-login-password --region $Region | docker login --username AWS --password-stdin $(($apiRepo -split '/')[0])"
    Assert-Success "docker login"
    docker build --pull --platform linux/amd64 --provenance=false -t "${apiRepo}:$tag" .
    Assert-Success "docker build (API)"
    docker build --pull --platform linux/amd64 --provenance=false -t "${advisorRepo}:$tag" advisor
    Assert-Success "docker build (advisor)"
    docker push "${apiRepo}:$tag"
    Assert-Success "docker push (API)"
    docker push "${advisorRepo}:$tag"
    Assert-Success "docker push (advisor)"

    # --- 4. The infrastructure -----------------------------------------------------------------
    Write-Step "Creating or updating the infrastructure (the first time takes 10 to 15 minutes)"
    $env:TF_VAR_image_tag = $tag
    if ($siteUrl) { $env:TF_VAR_stripe_webhook_secret = Get-StripeWebhookSecret $siteUrl $Environment }
    terraform -chdir=terraform apply -input=false -auto-approve
    Assert-Success "terraform apply"
    if (-not $siteUrl) {
        # Without a domain the address is only known now.
        $siteUrl = terraform -chdir=terraform output -raw site_url
        $env:TF_VAR_stripe_webhook_secret = Get-StripeWebhookSecret $siteUrl $Environment
        terraform -chdir=terraform apply -input=false -auto-approve
        Assert-Success "terraform apply (webhook)"
    }
}
$cloudfrontUrl = terraform -chdir=terraform output -raw cloudfront_url
$distribution = terraform -chdir=terraform output -raw cloudfront_id
$siteBucket = terraform -chdir=terraform output -raw frontend_bucket
$mediaBucket = terraform -chdir=terraform output -raw media_bucket
$cluster = terraform -chdir=terraform output -raw cluster
$dashboard = terraform -chdir=terraform output -raw dashboard_url
Assert-Success "terraform output"

# --- 5. The files ------------------------------------------------------------------------------
# Content types are spelled out: on Windows the AWS CLI takes them from the registry, which
# is sometimes wrong. Scripts and styles go first and pages last, so a visitor never gets a
# page whose files aren't there yet. Old scripts stay, for tabs that are still open.
Write-Step "Uploading the website and product photos"
$out = "frontend-next/out"
$forever = "public, max-age=31536000, immutable"
$fresh = "public, max-age=0, s-maxage=86400, must-revalidate"
function Send-Files([string]$Pattern, [string]$Type, [string]$Cache) {
    aws s3 cp $out "s3://$siteBucket/" --recursive --only-show-errors --exclude "*" --include $Pattern --content-type $Type --cache-control $Cache
    Assert-Success "upload of $Pattern"
}
Send-Files "_next/static/*.js" "text/javascript; charset=utf-8" $forever
Send-Files "_next/static/*.css" "text/css; charset=utf-8" $forever
Send-Files "_next/static/*.woff2" "font/woff2" $forever
Send-Files "img/*.webp" "image/webp" $forever
Send-Files "*.ico" "image/x-icon" "public, max-age=86400"
Send-Files "*.txt" "text/plain; charset=utf-8" $fresh
Send-Files "*.html" "text/html; charset=utf-8" $fresh
aws s3 sync $out "s3://$siteBucket/" --delete --size-only --only-show-errors --exclude "_next/static/*"
Assert-Success "website clean-up"
aws s3 sync media "s3://$mediaBucket/images/" --size-only --only-show-errors --cache-control "public, max-age=86400"
Assert-Success "product photos"
aws cloudfront create-invalidation --distribution-id $distribution --paths "/*" --output text | Out-Null
Assert-Success "CloudFront refresh"

# --- 6. Is it up? ---------------------------------------------------------------------------------
if (-not $FrontendOnly) {
    Write-Step "Waiting for the new version to be healthy"
    aws ecs wait services-stable --cluster $cluster --services api advisor
    if ($LASTEXITCODE -ne 0) {
        foreach ($service in "api", "advisor") {
            Write-Host "--- last log lines of $service" -ForegroundColor Yellow
            Invoke-Quiet { aws logs tail "/ecs/$cluster-$service" --since 15m --format short } | Select-Object -Last 25
        }
        Stop-Deploy "The services did not become healthy. The log lines above say why; a failed update is rolled back automatically."
    }
}

Write-Step "Checking the live site"
$problems = 0
function Test-Url([string]$Label, [string]$Url, [string]$Expected, [string[]]$More = @()) {
    $got = ""
    for ($i = 0; $i -lt 20 -and $got -notlike $Expected; $i++) {
        if ($i) { Start-Sleep -Seconds 6 }
        $got = Invoke-Quiet { curl.exe -s -o NUL -m 20 -w "%{http_code} %{redirect_url}" @More $Url }
    }
    $ok = $got -like $Expected
    if (-not $ok) { $script:problems++ }
    $mark = if ($ok) { "ok  " } else { "FAIL" }
    Write-Host "  $mark  $Label  ($($got.Trim()))" -ForegroundColor $(if ($ok) { "Green" } else { "Red" })
}
Test-Url "home page" "$siteUrl/" "200*"
Test-Url "a product page" "$siteUrl/product/1" "200*"
Test-Url "a product added later" "$siteUrl/product/999999" "200*"
Test-Url "catalog API" "$siteUrl/api/products/" "200*"
Test-Url "sign-in API" "$siteUrl/api/users/profile/" "401*"
Test-Url "advisor" "$siteUrl/api/chat" "200*" @("-H", "Content-Type: application/json", "-d", "{\`"messages\`":[]}")
Test-Url "product photo" "$siteUrl/images/placeholder.png" "200*"
Test-Url "Django admin" "$siteUrl/django-admin/login/" "200*"
if ($UseDomain) { Test-Url "CloudFront link leads to your domain" "$cloudfrontUrl/product/1" "301 $siteUrl/product/1" }

# --- 7. Email -----------------------------------------------------------------------------------------
$production = if ($FrontendOnly) { "True" } else { Invoke-Quiet { aws sesv2 get-account --query ProductionAccessEnabled --output text } }
if ($production -ne "True") {
    # In its sandbox, SES only delivers to confirmed addresses; this lets you test with yours.
    Invoke-Quiet { aws sesv2 create-email-identity --email-identity (Read-EnvValue "ADMIN_EMAIL") } | Out-Null
    Write-Host ""
    Write-Host "EMAIL: Amazon SES is still in its sandbox for this account" -ForegroundColor Yellow
    Write-Host "  Until AWS lifts it, activation and reset emails only reach addresses you have confirmed."
    Write-Host "  1. AWS has just emailed $(Read-EnvValue 'ADMIN_EMAIL') a confirmation link. Click it to test with that address."
    Write-Host "  2. Ask AWS once to lift the sandbox (usually answered within a day):"
    Write-Host "     aws sesv2 put-account-details --region $Region --production-access-enabled --mail-type TRANSACTIONAL --website-url $siteUrl --contact-language EN --use-case-description `"Account activation and password reset emails for our online shop. Sent only when a customer asks for them.`""
}

Write-Host ""
if ($problems) { Write-Host "Deployed, but $problems check(s) failed. New DNS names can take a few minutes; try again shortly." -ForegroundColor Yellow }
else { Write-Host "Deployed in $([int]((Get-Date) - $started).TotalMinutes) minutes." -ForegroundColor Green }
Write-Host "  Shop             $siteUrl" -ForegroundColor Cyan
if ($UseDomain) { Write-Host "  CloudFront link  $cloudfrontUrl  (redirects to the shop)" }
Write-Host "  Admin dashboard  $siteUrl/admin   sign in as $(Read-EnvValue 'ADMIN_EMAIL'), password in .env (ADMIN_PASSWORD)"
Write-Host "  Django admin     $siteUrl/django-admin/"
Write-Host "  Dashboard        $dashboard"
