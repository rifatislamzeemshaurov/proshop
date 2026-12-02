# Removes everything deploy.ps1 created for one environment.
#
#   .\scripts\destroy.ps1 -Environment dev
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("dev", "test", "prod")]
    [string]$Environment,
    [switch]$Force   # don't ask for confirmation
)
$ErrorActionPreference = "Stop"
. "$PSScriptRoot\load-env.ps1"
Confirm-EnvFile
Set-Location $Root

Confirm-Tool "aws" "Get it from https://aws.amazon.com/cli/"
Confirm-Tool "terraform" "Install it with:  winget install Hashicorp.Terraform   (then open a new terminal)"
Confirm-AwsAccount
if (-not (Select-Workspace $Environment)) { Stop-Deploy "There is no '$Environment' environment to destroy." }

Write-Host "This deletes $ProjectName-$Environment for good: the shop, its database (orders, customers, products) and its photos." -ForegroundColor Yellow
if ($Environment -eq "prod") { Write-Host "A final snapshot of the database will be kept in RDS." -ForegroundColor Yellow }
if (-not $Force -and (Read-Host "Type $Environment to confirm") -ne $Environment) { Stop-Deploy "Nothing was deleted." }

$siteUrl = Invoke-Quiet { terraform -chdir=terraform output -raw site_url }
if ($siteUrl -like "https://*") {
    try { Remove-StripeWebhook $siteUrl } catch { Write-Host "Could not remove the Stripe webhook: $($_.Exception.Message)" -ForegroundColor Yellow }
}

$env:TF_VAR_environment = $Environment
terraform -chdir=terraform destroy -input=false -auto-approve
Assert-Success "terraform destroy"

Invoke-Quiet { terraform -chdir=terraform workspace select default } | Out-Null
Invoke-Quiet { terraform -chdir=terraform workspace delete $Environment } | Out-Null
Write-Host ""
Write-Host "$ProjectName-$Environment is gone. Your domain's hosted zone and the Qdrant catalog were not touched." -ForegroundColor Green
