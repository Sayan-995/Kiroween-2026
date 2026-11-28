<#
.SYNOPSIS
  Builds the Whiteboard server + Vite web UI and deploys to AWS EC2 via Terraform.
#>
[CmdletBinding()]
param(
  [string]$InstanceType = 't3.micro',
  [switch]$SkipBuild,
  [switch]$EnableCloudFront
)

$ErrorActionPreference = 'Stop'

$InfraDir = $PSScriptRoot
$WhiteboardDir = Resolve-Path (Join-Path $InfraDir '..')
$RepoDir = Resolve-Path (Join-Path $WhiteboardDir '..')
$BuildDir = Join-Path $InfraDir '.build'
$StagingDir = Join-Path $BuildDir 'staging'
$BundlePath = Join-Path $BuildDir 'whiteboard-bundle.tar.gz'

function Step([string]$Text) { Write-Host "`n=== $Text ===" -ForegroundColor Cyan }

function Run([string]$Cwd, [scriptblock]$Command) {
  Push-Location $Cwd
  try {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $Command
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -ne 0) { throw "Command failed with exit code ${code}: $Command" }
  } finally { Pop-Location }
}

function Run-Pnpm([string]$Cwd, [string[]]$PnpmArgs) {
  $usePnpm = [bool](Get-Command pnpm -ErrorAction SilentlyContinue)
  Push-Location $Cwd
  try {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    if ($usePnpm) {
      & pnpm @PnpmArgs
    } else {
      & npx --yes pnpm @PnpmArgs
    }
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -ne 0) { throw "pnpm failed with exit code ${code}: $($PnpmArgs -join ' ')" }
  } finally { Pop-Location }
}

function Invoke-SsmScript([string]$InstanceId, [string]$ScriptContent) {
  $paramsJson = @{ commands = @($ScriptContent) } | ConvertTo-Json -Compress
  $ssmFile = Join-Path $BuildDir 'ssm-refresh.json'
  [System.IO.File]::WriteAllText($ssmFile, $paramsJson)

  # Wait until SSM reports the instance online (handles freshly booted instances with an attached EIP)
  $cmdId = ''
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    $prevErr = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $cmdId = aws ssm send-command --instance-ids $InstanceId --document-name "AWS-RunShellScript" --parameters "file://$ssmFile" --query "Command.CommandId" --output text 2>$null
    $sendCode = $LASTEXITCODE
    $ErrorActionPreference = $prevErr
    if ($sendCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($cmdId)) { break }
    Start-Sleep -Seconds 4
  }
  if ([string]::IsNullOrWhiteSpace($cmdId)) { throw "Failed to send SSM command to $InstanceId." }

  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 3
    $prevErr = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $invRaw = aws ssm get-command-invocation --command-id $cmdId --instance-id $InstanceId --output json 2>$null
    $invCode = $LASTEXITCODE
    $ErrorActionPreference = $prevErr
    if ($invCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($invRaw)) {
      $inv = $invRaw | ConvertFrom-Json
      if ($inv.Status -in @('Success', 'Failed', 'Cancelled', 'TimedOut')) {
        Write-Host $inv.StandardOutputContent
        if ($inv.Status -ne 'Success') {
          Write-Host $inv.StandardErrorContent -ForegroundColor Red
          throw "SSM command finished with status $($inv.Status)"
        }
        return
      }
    }
  }
  throw "Timed out waiting for SSM command $cmdId on $InstanceId."
}

Step 'Preflight'
foreach ($tool in 'node', 'npx', 'terraform', 'aws', 'tar') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "'$tool' is not installed or not on PATH."
  }
}

cmd /c "aws sts get-caller-identity >nul 2>&1"
if ($LASTEXITCODE -ne 0) { throw 'AWS CLI is not authenticated. Run aws login or configure credentials.' }

if (-not $SkipBuild) {
  Step 'Build @syncengine workspace packages and Whiteboard server (dist/)'
  if (Test-Path (Join-Path $WhiteboardDir 'dist')) {
    Remove-Item -Recurse -Force (Join-Path $WhiteboardDir 'dist')
  }
  if (Test-Path (Join-Path $WhiteboardDir 'tsconfig.tsbuildinfo')) {
    Remove-Item -Force (Join-Path $WhiteboardDir 'tsconfig.tsbuildinfo')
  }
  Run-Pnpm $RepoDir @('--filter', '@syncengine/whiteboard...', 'build')

  Step 'Build Whiteboard frontend into dist-web/'
  Run-Pnpm $RepoDir @('--filter', '@syncengine/whiteboard', 'exec', 'vite', 'build', '--outDir', 'dist-web')
}

if (-not (Test-Path (Join-Path $WhiteboardDir 'dist/server/run.js'))) {
  throw 'Missing whiteboard/dist/server/run.js after build.'
}
if (-not (Test-Path (Join-Path $WhiteboardDir 'dist-web/index.html'))) {
  throw 'Missing whiteboard/dist-web/index.html after build.'
}

Step 'Package deployment tarball'
if (Test-Path $StagingDir) { Remove-Item -Recurse -Force $StagingDir }
New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $StagingDir 'packages') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $StagingDir 'whiteboard') | Out-Null

Copy-Item (Join-Path $RepoDir 'package.json') $StagingDir

Get-ChildItem (Join-Path $RepoDir 'packages') -Directory | ForEach-Object {
  $pkgDst = Join-Path $StagingDir "packages/$($_.Name)"
  New-Item -ItemType Directory -Force -Path $pkgDst | Out-Null
  if (Test-Path (Join-Path $_.FullName 'package.json')) {
    Copy-Item (Join-Path $_.FullName 'package.json') $pkgDst
  }
  if (Test-Path (Join-Path $_.FullName 'dist')) {
    Copy-Item -Recurse (Join-Path $_.FullName 'dist') (Join-Path $pkgDst 'dist')
  }
}

Copy-Item (Join-Path $WhiteboardDir 'package.json') (Join-Path $StagingDir 'whiteboard')
Copy-Item -Recurse (Join-Path $WhiteboardDir 'dist') (Join-Path $StagingDir 'whiteboard/dist')
Copy-Item -Recurse (Join-Path $WhiteboardDir 'dist-web') (Join-Path $StagingDir 'whiteboard/dist-web')

if (Test-Path $BundlePath) { Remove-Item -Force $BundlePath }
Run $StagingDir { & tar -czf $BundlePath package.json packages whiteboard }
Remove-Item -Recurse -Force $StagingDir
$sizeMb = [Math]::Round((Get-Item $BundlePath).Length / 1MB, 2)
Write-Host "Created $BundlePath (${sizeMb} MB)"

Step 'Terraform Init & Apply (AWS EC2)'
$enableCf = if ($EnableCloudFront) { 'true' } else { 'false' }

# Export short-lived session credentials from AWS CLI (`aws login` / SSO / profile) so Terraform AWS provider works seamlessly
$hadEnvCreds = [bool]$env:AWS_ACCESS_KEY_ID
if (-not $hadEnvCreds) {
  $credsJson = aws configure export-credentials --format process 2>$null
  if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($credsJson)) {
    $creds = $credsJson | ConvertFrom-Json
    $env:AWS_ACCESS_KEY_ID = $creds.AccessKeyId
    $env:AWS_SECRET_ACCESS_KEY = $creds.SecretAccessKey
    if ($creds.SessionToken) { $env:AWS_SESSION_TOKEN = $creds.SessionToken }
  }
}

try {
  $prevInstanceId = cmd /c "terraform -chdir=$InfraDir output -raw ec2_instance_id 2>nul"
  if ($LASTEXITCODE -ne 0) { $prevInstanceId = '' }

  Run $InfraDir { terraform init -input=false }
  Run $InfraDir { terraform apply -input=false -auto-approve "-var=instance_type=$InstanceType" "-var=enable_cloudfront=$enableCf" }

  $curInstanceId = (terraform "-chdir=$InfraDir" output -raw ec2_instance_id).Trim()
  $bucket = (terraform "-chdir=$InfraDir" output -raw artifacts_bucket).Trim()
  $expectedIp = (terraform "-chdir=$InfraDir" output -raw ec2_public_ip).Trim()
  $expectedDomain = ($expectedIp -replace '\.', '-') + '.sslip.io'

  if ($prevInstanceId -and ($prevInstanceId.Trim() -eq $curInstanceId)) {
    Step "Refreshing running EC2 instance ($curInstanceId) and Caddy domain ($expectedDomain) via SSM"
    $refreshScript = @"
set -euxo pipefail
export PATH="/usr/local/bin:`$PATH"
aws s3 cp "s3://$bucket/releases/whiteboard-bundle-latest.tar.gz" /tmp/whiteboard-bundle.tar.gz
rm -rf /opt/whiteboard/packages /opt/whiteboard/whiteboard
tar -xzf /tmp/whiteboard-bundle.tar.gz -C /opt/whiteboard
rm -f /tmp/whiteboard-bundle.tar.gz
cd /opt/whiteboard
cat > /opt/whiteboard/pnpm-workspace.yaml <<'YAML'
packages:
  - "packages/*"
  - "whiteboard"
YAML
pnpm install --prod --no-frozen-lockfile --filter "@syncengine/whiteboard..."
rm -rf /var/www/whiteboard/*
cp -r /opt/whiteboard/whiteboard/dist-web/. /var/www/whiteboard/
chown -R whiteboard:whiteboard /opt/whiteboard
chmod -R a+rX /var/www/whiteboard
systemctl restart whiteboard.service
systemctl restart caddy.service
systemctl is-active whiteboard.service caddy.service
grep -F "$expectedDomain" /etc/caddy/Caddyfile
"@
    Invoke-SsmScript -InstanceId $curInstanceId -ScriptContent $refreshScript
  } else {
    Step "Ensuring Caddy on new EC2 ($curInstanceId) matches $expectedDomain"
    $syncCaddyScript = @"
set -euxo pipefail
for i in `$(seq 1 40); do
  if systemctl is-active --quiet caddy.service && systemctl is-active --quiet whiteboard.service; then break; fi
  sleep 3
done
if ! grep -qF "$expectedDomain" /etc/caddy/Caddyfile 2>/dev/null; then
  systemctl restart caddy.service
fi
systemctl is-active whiteboard.service caddy.service
grep -F "$expectedDomain" /etc/caddy/Caddyfile
"@
    Invoke-SsmScript -InstanceId $curInstanceId -ScriptContent $syncCaddyScript
  }

  Step 'Deployment Outputs'
  Run $InfraDir { terraform output }
} finally {
  if (-not $hadEnvCreds) {
    Remove-Item Env:AWS_ACCESS_KEY_ID -ErrorAction SilentlyContinue
    Remove-Item Env:AWS_SECRET_ACCESS_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:AWS_SESSION_TOKEN -ErrorAction SilentlyContinue
  }
}
