# Mythoria Admin Portal - Production Deployment Script
# This script deploys the admin portal to Google Cloud Run

param(
    [Parameter(Mandatory = $false)]
    [string]$ProjectId = "oceanic-beach-460916-n5",
    
    [Parameter(Mandatory = $false)]
    [string]$Region = "europe-west9",
    
    [switch]$Force = $false,
    [switch]$VerboseLogging = $false,
    [switch]$Fast = $false,
    [switch]$ReferralMcp = $false
)

# Set error action preference
$ErrorActionPreference = "Stop"
# In PowerShell 7+, prevent native commands writing to stderr from honoring ErrorActionPreference
$global:PSNativeCommandUseErrorActionPreference = $false

Write-Host "[INFO] Starting production deployment of Mythoria Admin Portal"
Write-Host "[INFO] Project: $ProjectId"
Write-Host "[INFO] Region: $Region"

try {
    # Configuration
    $SERVICE_NAME = "mythoria-admin"
    $nodeVersion = (Get-Content -Raw ".node-version").Trim()
    $packageJson = Get-Content -Raw "package.json" | ConvertFrom-Json
    $npmVersion = ($packageJson.packageManager -replace "^npm@", "")
    
    Write-Host "[INFO] Project: $ProjectId"
    Write-Host "[INFO] Service: $SERVICE_NAME"
    Write-Host "[INFO] Region: $Region"
    Write-Host "[INFO] Node.js version: $nodeVersion"
    Write-Host "[INFO] npm version: $npmVersion"
    
    # Check if gcloud is installed
    Write-Host "[INFO] Checking gcloud installation..."
    $gcloudPath = Get-Command gcloud.cmd -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
    if (-not $gcloudPath) {
        $gcloudPath = Get-Command gcloud -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
    }
    if (-not $gcloudPath) {
        Write-Host "[ERR] gcloud CLI not found. Please install Google Cloud SDK." -ForegroundColor Red
        exit 1
    }
    Write-Host "[OK] Google Cloud SDK found at: $gcloudPath"
    if (-not $env:CLOUDSDK_PYTHON) {
        $pythonPath = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
        if ($pythonPath -and ($pythonPath -notlike "*\WindowsApps\python.exe")) {
            $env:CLOUDSDK_PYTHON = $pythonPath
            Write-Host "[INFO] Using CLOUDSDK_PYTHON=$pythonPath"
        }
    }

    function Invoke-PinnedNpm {
        param([Parameter(ValueFromRemainingArguments = $true)][string[]]$NpmArgs)
        $npmCommand = "npm $($NpmArgs -join ' ')"
        npx -y "--allow-scripts=node@$nodeVersion" -p "node@$nodeVersion" -p "npm@$npmVersion" -c $npmCommand
    }

    # Set the project
    Write-Host "[INFO] Setting Google Cloud project..."
    & $gcloudPath config set project $ProjectId
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERR] Failed to set project"
        exit 1
    }
    Write-Host "[OK] Project set to $ProjectId"

    # Check authentication
    Write-Host "[INFO] Checking authentication..."
    $account = & $gcloudPath auth list --filter=status:ACTIVE --format="value(account)" 2>$null
    if ([string]::IsNullOrEmpty($account)) {
        Write-Host "[WARN] Not authenticated. Running gcloud auth login..."
        & $gcloudPath auth login
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERR] Authentication failed"
            exit 1
        }
    }
    Write-Host "[OK] Authenticated as: $account"

    $worktreeStatus = & git status --porcelain
    if ($worktreeStatus) {
        Write-Host "[ERR] Deployment requires a clean Git worktree so the image can be traced to a commit." -ForegroundColor Red
        exit 1
    }
    $gitSha = (& git rev-parse HEAD).Trim()
    if ($gitSha -notmatch '^[0-9a-f]{40}$') {
        Write-Host "[ERR] Unable to resolve the source commit SHA." -ForegroundColor Red
        exit 1
    }
    Write-Host "[OK] Source revision: $gitSha"

    # Enable required APIs
    Write-Host "[INFO] Enabling required Google Cloud APIs..."
    $apis = @(
        "cloudbuild.googleapis.com",
        "run.googleapis.com",
        "containerregistry.googleapis.com"
    )
    
    foreach ($api in $apis) {
        Write-Host "[INFO] Enabling $api..."
        & $gcloudPath services enable $api --quiet
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERR] Failed to enable $api"
            exit 1
        }
    }
    Write-Host "[OK] All APIs enabled"

    function Invoke-NpmCiWithRecovery {
        param([int]$MaxAttempts = 2)
        $attempt = 1
        while ($attempt -le $MaxAttempts) {
            Write-Host "[INFO] Installing dependencies (npm ci) - attempt $attempt/$MaxAttempts" -ForegroundColor Blue
            Invoke-PinnedNpm ci
            if ($LASTEXITCODE -eq 0) { return $true }

            Write-Host "[WARN] npm ci failed (exit $LASTEXITCODE). Attempting recovery..." -ForegroundColor Yellow
            # Try to rename node_modules to free locks, then remove
            if (Test-Path -Path "node_modules") {
                $timestamp = Get-Date -Format "yyyyMMddHHmmss"
                $backupDir = "node_modules_old_$timestamp"
                try { Rename-Item -Path "node_modules" -NewName $backupDir -ErrorAction Stop } catch {}
                # Try remove old dir in background best-effort
                try { Start-Job -ScriptBlock { param($p) Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue } -ArgumentList (Join-Path (Get-Location) $backupDir) | Out-Null } catch {}
            }
            Start-Sleep -Seconds 2
            $attempt++
        }
        return $false
    }

    if ($Fast) {
        Write-Host "[INFO] Fast deploy requested: Cloud Build will install dependencies and build the production image" -ForegroundColor Yellow
    }
    else {
        # Install dependencies; prefer ci if lockfile exists, otherwise fallback to install
        if (Test-Path -Path "package-lock.json") {
            $ciOk = Invoke-NpmCiWithRecovery -MaxAttempts 1
            if (-not $ciOk) {
                Write-Host "[WARN] Falling back to 'npm install' after npm ci failures" -ForegroundColor Yellow
                Invoke-PinnedNpm install --no-fund --no-audit
                if ($LASTEXITCODE -ne 0) { Write-Host "[ERR] npm install failed" -ForegroundColor Red; exit 1 }
            }
        }
        else {
            Write-Host "[INFO] No package-lock.json found; installing dependencies (npm install)" -ForegroundColor Yellow
            Invoke-PinnedNpm install --no-fund --no-audit
            if ($LASTEXITCODE -ne 0) { Write-Host "[ERR] npm install failed" -ForegroundColor Red; exit 1 }
        }

        Write-Host "[INFO] Linting (npm run lint)" -ForegroundColor Blue
        Invoke-PinnedNpm run lint
        if ($LASTEXITCODE -ne 0) { Write-Host "[ERR] Lint failed" -ForegroundColor Red; exit 1 }
        Write-Host "[INFO] Typecheck (npm run typecheck)" -ForegroundColor Blue
        Invoke-PinnedNpm run typecheck
        if ($LASTEXITCODE -ne 0) { Write-Host "[ERR] Typecheck failed" -ForegroundColor Red; exit 1 }
        Write-Host "[INFO] Tests (npm test)" -ForegroundColor Blue
        Invoke-PinnedNpm test
        if ($LASTEXITCODE -ne 0) { Write-Host "[ERR] Tests failed" -ForegroundColor Red; exit 1 }
    }

    if ($Fast) {
        Write-Host "[INFO] Skipping local build in fast mode; Cloud Build remains the production build authority" -ForegroundColor Yellow
    }
    else {
        Write-Host "[INFO] Building (npm run build)" -ForegroundColor Blue
        Invoke-PinnedNpm run build
        if ($LASTEXITCODE -ne 0) { Write-Host "[ERR] Build failed" -ForegroundColor Red; exit 1 }
    }

    # Production already has both referral MCP bindings. Image releases preserve them.
    if ($ReferralMcp) {
        $service = & $gcloudPath run services describe $SERVICE_NAME --region=$Region --project=$ProjectId --format=json | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect the referral MCP bindings.' }
        $bindings = @($service.spec.template.spec.containers[0].env | Where-Object { $_.valueFrom.secretKeyRef } | ForEach-Object { $_.name })
        if ($bindings -notcontains 'REFERRAL_MCP_MANAGEMENT_KEY' -or $bindings -notcontains 'REFERRAL_MCP_FINANCE_KEY') {
            throw 'Configure the referral MCP Secret Manager bindings on Cloud Run before releasing the image.'
        }
    }
    $buildSubstitutions = "_GIT_SHA=$gitSha,_SERVICE_NAME=$SERVICE_NAME,_REGION=$Region"
    Write-Host "[INFO] Starting Cloud Build production deployment..."
    Write-Host "[INFO] This may take several minutes..."
    
    if ($VerboseLogging) {
        & $gcloudPath beta builds submit --project=$ProjectId --config cloudbuild.yaml --substitutions $buildSubstitutions --verbosity=debug
    }
    else {
        & $gcloudPath beta builds submit --project=$ProjectId --config cloudbuild.yaml --substitutions $buildSubstitutions
    }
    
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERR] Deployment failed"
        exit 1
    }

    # Get the service URL
    Write-Host "[INFO] Getting service URL..."
    $serviceUrl = & $gcloudPath run services describe $SERVICE_NAME --region=$Region --format="value(status.url)" 2>$null
    
    if ([string]::IsNullOrEmpty($serviceUrl)) {
        Write-Host "[WARN] Could not retrieve service URL"
    }
    else {
        Write-Host "[OK] Deployment successful!"
        Write-Host "[OK] Service URL: $serviceUrl"
        Write-Host "[INFO] Admin Portal is now accessible at the URL above"
        Write-Host "[INFO] Deployment summary:"
        Write-Host "  - Service: $SERVICE_NAME"
        Write-Host "  - Region: $Region"
        Write-Host "  - URL: $serviceUrl"
    }

    & (Join-Path $PSScriptRoot "verify-cloud-run-timeout.ps1") -ServiceName $SERVICE_NAME -Region $Region -ExpectedTimeoutSeconds 300
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERR] Post-deploy timeout verification failed"
        exit 1
    }

}
catch {
    Write-Host "[ERR] Deployment failed with error: $($_.Exception.Message)"
    exit 1
}

Write-Host "[OK] Deployment script completed successfully"
