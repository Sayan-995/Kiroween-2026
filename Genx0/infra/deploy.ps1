<#
.SYNOPSIS
  Deploys Genx0 end to end: server image to Docker Hub, Azure (Terraform), web client to Cloudflare Pages.

.DESCRIPTION
  Docker Hub token (read-only personal access token, used by Azure to pull the image). The script takes it from, in order:
    1. -DockerHubToken
    2. the TF_VAR_dockerhub_token environment variable
    3. the file Genx0/infra/.dockerhub-token (git-ignored; put the token on one line)
    4. a hidden prompt
  The token is never printed and never written by the script.

  One-time setup on this PC: `az login`, `docker login -u sayan1234abdx` (needs write access to push),
  `npx wrangler@4.166.0 login`, and infra/envs/azure-prod/backend.hcl (see infra/README.md).

.EXAMPLE
  .\infra\deploy.ps1 -DockerHubToken dckr_pat_xxx
  .\infra\deploy.ps1 -ImageTag 1.2.0
  .\infra\deploy.ps1 -SkipServer      # client only, reusing the current server address
  .\infra\deploy.ps1 -SkipClient      # server only
#>
[CmdletBinding()]
param(
  [string]$DockerHubToken,
  # Defaults to a timestamp such as 20261124-1530. A tag is never reused.
  [string]$ImageTag,
  [switch]$SkipServer,
  [switch]$SkipClient,
  # Rebuild terrain assets even when public/assets exists.
  [switch]$PrepareAssets
)

$ErrorActionPreference = 'Stop'
$DockerUser = 'sayan1234abdx'
$Image = "$DockerUser/game2-match-server"
$PagesProject = 'kiroween-game2'
$WranglerVersion = '4.166.0'

$Game2 = Resolve-Path (Join-Path $PSScriptRoot '..')
$Repo = Resolve-Path (Join-Path $Game2 '..')
$TfDir = Join-Path $Game2 'infra/envs/azure-prod'

function Step([string]$text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }

# Runs a native command and stops the script when its exit code is not 0. Docker and wrangler write progress to
# stderr, so the exit code is the only reliable result.
function Run([string]$cwd, [scriptblock]$command) {
  Push-Location $cwd
  try {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $command
    $code = $LASTEXITCODE
    $ErrorActionPreference = $previous
    if ($code -ne 0) { throw "Command failed with exit code ${code}: $command" }
  } finally { Pop-Location }
}

function Need([string]$tool) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "'$tool' is not installed or not on PATH." }
}

# ---------------------------------------------------------------- preflight
Step 'Preflight'
foreach ($tool in 'node', 'pnpm', 'npx') { Need $tool }
if (-not $SkipServer) { foreach ($tool in 'docker', 'terraform', 'az') { Need $tool } }
elseif (-not $SkipClient) { foreach ($tool in 'terraform', 'az') { Need $tool } }
if ($SkipServer -and $SkipClient) { throw 'Nothing to do: both -SkipServer and -SkipClient are set.' }

if (-not (Test-Path (Join-Path $TfDir 'backend.hcl'))) {
  throw "Missing $TfDir/backend.hcl. Create it from backend.hcl.example (see infra/README.md step 2)."
}

$subscription = cmd /c "az account show --query id -o tsv 2>nul"
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($subscription)) { throw 'Not logged in to Azure. Run: az login' }
$env:ARM_SUBSCRIPTION_ID = $subscription.Trim()

if (-not $SkipServer) {
  if (-not $DockerHubToken) { $DockerHubToken = $env:TF_VAR_dockerhub_token }
  if (-not $DockerHubToken) {
    $tokenFile = Join-Path $PSScriptRoot '.dockerhub-token'
    if (Test-Path $tokenFile) { $DockerHubToken = (Get-Content $tokenFile -Raw).Trim() }
  }
  if (-not $DockerHubToken) {
    $secure = Read-Host 'Docker Hub token' -AsSecureString
    $DockerHubToken = [System.Net.NetworkCredential]::new('', $secure).Password
  }
  if ([string]::IsNullOrWhiteSpace($DockerHubToken)) { throw 'No Docker Hub token given.' }
  $env:TF_VAR_dockerhub_token = $DockerHubToken.Trim()

  cmd /c "docker info >nul 2>&1"
  if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker Desktop.' }

  if (-not $ImageTag) { $ImageTag = Get-Date -Format 'yyyyMMdd-HHmm' }
  if ($ImageTag -notmatch '^[A-Za-z0-9_.-]{1,64}$') { throw "Invalid image tag '$ImageTag'." }
  try {
    Invoke-RestMethod "https://hub.docker.com/v2/repositories/$Image/tags/$ImageTag" -ErrorAction Stop | Out-Null
    throw "Tag $ImageTag already exists on Docker Hub. Use a new tag."
  } catch {
    if ($_.Exception.Message -like 'Tag * already exists*') { throw }
    # 404 means the tag is free.
  }
  Write-Host "Server image: ${Image}:$ImageTag"
}

# ---------------------------------------------------------------- server image
if (-not $SkipServer) {
  Step 'Build and push the server image'
  Run $Repo { docker build --push -f Genx0/Dockerfile -t "${Image}:$ImageTag" . }
  try {
    Invoke-RestMethod "https://hub.docker.com/v2/repositories/$Image/tags/$ImageTag" -ErrorAction Stop | Out-Null
  } catch { throw "The tag $ImageTag is not on Docker Hub after the push. Check 'docker login -u $DockerUser'." }

  Step 'Terraform apply (Azure)'
  Run $TfDir { terraform init -input=false '-backend-config=backend.hcl' }
  Run $TfDir { terraform apply -input=false -auto-approve "-var=image_tag=$ImageTag" }
  Remove-Item Env:TF_VAR_dockerhub_token -ErrorAction SilentlyContinue
}

# ---------------------------------------------------------------- client
if (-not $SkipClient) {
  Step 'Build the web client'
  $wss = terraform "-chdir=$TfDir" output -raw server_wss_url
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($wss)) {
    throw 'Could not read server_wss_url from Terraform. Run terraform init in infra/envs/azure-prod or deploy the server first.'
  }
  Write-Host "Server address baked into the client: $wss"

  # The prepared assets are generated and git-ignored, so after a pull they can lack new files (a new sound or form icon).
  # The site answers a missing file with its HTML page, which then fails to decode in the game, so the assets are
  # prepared again whenever a source file under <repo>/assets or Genx0/config is newer than the last prepare.
  $packs = Join-Path $Game2 'packages/client-web/public/asset-packs.json'
  $stale = $false
  if (Test-Path $packs) {
    $preparedAt = (Get-Item $packs).LastWriteTimeUtc
    $newer = Get-ChildItem (Join-Path $Repo 'assets'), (Join-Path $Game2 'config') -Recurse -File |
      Where-Object { $_.LastWriteTimeUtc -gt $preparedAt } | Select-Object -First 1
    if ($null -ne $newer) {
      $stale = $true
      Write-Host "Source asset $($newer.FullName) is newer than the prepared assets; preparing them again."
    }
  }
  if ($PrepareAssets -or $stale -or -not (Test-Path $packs)) {
    Step 'Prepare terrain assets'
    Run $Game2 { pnpm assets:prepare }
  }
  Run $Game2 { pnpm dev:syncengine }
  Run $Game2 { pnpm dev:libs }
  $env:VITE_MATCH_SERVER = $wss.Trim()
  try { Run $Game2 { pnpm --filter '@game2/client-web' build } } finally { Remove-Item Env:VITE_MATCH_SERVER -ErrorAction SilentlyContinue }

  Step 'Upload to Cloudflare Pages'
  # The build has finished; vite empties dist first, so this must never run alongside it.
  Run $Game2 { npx --yes "wrangler@$WranglerVersion" pages deploy packages/client-web/dist --project-name $PagesProject --branch main '--commit-dirty=true' }
}

Step 'Done'
if (-not $SkipServer) { Write-Host "Server: ${Image}:$ImageTag on Azure (running matches were reset)." }
if (-not $SkipClient) { Write-Host "Client: https://$PagesProject.pages.dev" }
