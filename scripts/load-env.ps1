# Dot-sourced by deploy.ps1 and destroy.ps1. Loads .env for the AWS CLI, Docker and Terraform.
#
# Every key lives in one .env, next to manage.py.

$Root = Split-Path $PSScriptRoot -Parent
$EnvFile = Join-Path $Root ".env"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Stop-Deploy([string]$Message) {
    Write-Host ""
    Write-Host $Message -ForegroundColor Red
    exit 1
}

# PowerShell 5.1 does not stop when a program such as terraform or docker fails, so every
# such call is followed by this.
function Assert-Success([string]$Step) {
    if ($LASTEXITCODE -ne 0) { Stop-Deploy "FAILED: $Step (exit code $LASTEXITCODE)" }
}

# Runs a program whose error output doesn't matter. Returns what it printed.
function Invoke-Quiet([scriptblock]$Command) {
    $before = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try { & $Command 2>$null } finally { $ErrorActionPreference = $before }
}

# Called by deploy.ps1 and destroy.ps1 themselves: "exit" in this dot-sourced file would only end
# this file, and the script would carry on without its settings.
function Confirm-EnvFile {
    if (-not (Test-Path $EnvFile)) { Stop-Deploy "No .env found at $EnvFile. Copy .env.example to .env and fill in the values." }
}

$EnvValues = @{}
foreach ($line in $(if (Test-Path $EnvFile) { Get-Content $EnvFile -Encoding UTF8 })) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
        $name = $Matches[1]
        $value = $Matches[2].Trim().Trim('"').Trim("'")
        if ($value) { $EnvValues[$name] = $value }
    }
}

function Read-EnvValue([string]$Name, [string]$Default = "") {
    if ($EnvValues.ContainsKey($Name)) { return $EnvValues[$Name] }
    return $Default
}

# Adds a value to .env, so the next deployment finds it there.
function Save-EnvValue([string]$Name, [string]$Value) {
    [IO.File]::AppendAllText($EnvFile, "`r`n$Name=$Value`r`n", (New-Object Text.UTF8Encoding $false))
    $EnvValues[$Name] = $Value
}

# --- AWS credentials and region ----------------------------------------------------
# Left alone when empty, so an "aws configure" profile works too.
foreach ($name in "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN") {
    if (Read-EnvValue $name) { Set-Item "Env:$name" (Read-EnvValue $name) }
}
$Region = Read-EnvValue "AWS_REGION" "ap-south-1"
$env:AWS_REGION = $Region
$env:AWS_DEFAULT_REGION = $Region
$env:AWS_PAGER = ""

# --- Terraform variables -------------------------------------------------------------
# Terraform reads TF_VAR_<name> by itself, so no secret is ever written to a file or
# shown on a command line. Anything missing falls back to terraform/variables.tf.
$ProjectName = Read-EnvValue "PROJECT_NAME" "proshop"
$UseDomain = (Read-EnvValue "USE_CUSTOM_DOMAIN" "false").ToLower() -eq "true"
$env:TF_VAR_project_name = $ProjectName
$env:TF_VAR_use_custom_domain = "$UseDomain".ToLower()
foreach ($name in "DOMAIN_NAME", "APP_SUBDOMAIN", "CONTAINER_CPU", "CONTAINER_MEMORY", "ADVISOR_CPU", "ADVISOR_MEMORY",
    "API_MIN_TASKS", "API_MAX_TASKS", "ADVISOR_MIN_TASKS", "ADVISOR_MAX_TASKS", "USE_FARGATE_SPOT", "DB_INSTANCE_CLASS",
    "ENABLE_WAF", "CHAT_PER_MINUTE", "ADVISOR_LLM_PER_DAY", "ALARM_EMAIL", "ADMIN_EMAIL", "ADMIN_PASSWORD", "STRIPE_SECRET_KEY",
    "OPENAI_API_KEY", "OPENAI_MODEL", "QDRANT_URL", "QDRANT_API_KEY") {
    if (Read-EnvValue $name) { Set-Item "Env:TF_VAR_$($name.ToLower())" (Read-EnvValue $name) }
}

function Confirm-Tool([string]$Name, [string]$Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { Stop-Deploy "$Name is not installed. $Hint" }
}

# The credentials must work and belong to the expected account.
function Confirm-AwsAccount {
    $account = Invoke-Quiet { aws sts get-caller-identity --query Account --output text }
    if ($LASTEXITCODE -ne 0) {
        Stop-Deploy "AWS rejected the credentials. Check AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY in .env, and that the account is active."
    }
    $expected = Read-EnvValue "AWS_ACCOUNT_ID"
    if ($expected -and $account -ne $expected) {
        Stop-Deploy "Wrong AWS account: these credentials belong to $account but .env sets AWS_ACCOUNT_ID=$expected."
    }
}

function Select-Workspace([string]$Environment) {
    terraform -chdir=terraform init -input=false -upgrade=false | Out-Null
    Assert-Success "terraform init"
    Invoke-Quiet { terraform -chdir=terraform workspace select $Environment } | Out-Null
    return $LASTEXITCODE -eq 0
}

# --- Stripe webhook --------------------------------------------------------------------
# Lets Stripe report a payment even if the customer closes the tab. The signing secret is
# only shown when the webhook is created, so it is kept in SSM Parameter Store.

function Remove-StripeWebhook([string]$SiteUrl) {
    $key = Read-EnvValue "STRIPE_SECRET_KEY"
    if (-not $key) { return }
    $headers = @{ Authorization = "Bearer $key" }
    $all = Invoke-RestMethod "https://api.stripe.com/v1/webhook_endpoints?limit=100" -Headers $headers
    foreach ($hook in $all.data) {
        if ($hook.url -eq "$SiteUrl/api/orders/stripe-webhook/") {
            Invoke-RestMethod "https://api.stripe.com/v1/webhook_endpoints/$($hook.id)" -Method Delete -Headers $headers | Out-Null
        }
    }
}

function Get-StripeWebhookSecret([string]$SiteUrl, [string]$Environment) {
    $saved = Invoke-Quiet { aws ssm get-parameter --name "/$ProjectName/$Environment/STRIPE_WEBHOOK_SECRET" --with-decryption --query Parameter.Value --output text }
    if ($LASTEXITCODE -eq 0 -and $saved) { return $saved }
    try {
        Remove-StripeWebhook $SiteUrl # an earlier one whose secret is no longer known
        $hook = Invoke-RestMethod "https://api.stripe.com/v1/webhook_endpoints" -Method Post -Headers @{ Authorization = "Bearer $(Read-EnvValue 'STRIPE_SECRET_KEY')" } -Body @{
            url = "$SiteUrl/api/orders/stripe-webhook/"; "enabled_events[0]" = "payment_intent.succeeded"; description = "$ProjectName-$Environment"
        }
        return $hook.secret
    } catch {
        Write-Host "  Could not register the Stripe webhook ($($_.Exception.Message)). Payments still work; only payments whose tab is closed early need it." -ForegroundColor Yellow
        return ""
    }
}
