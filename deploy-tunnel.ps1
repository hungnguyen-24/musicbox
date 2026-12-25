param(
  [int]$Port = 3001
)

$ErrorActionPreference = 'Stop'
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# Locate cloudflared.exe
$Cloudflared = @(
  (Get-Command cloudflared -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
  'C:\Program Files (x86)\cloudflared\cloudflared.exe',
  'C:\Program Files\cloudflared\cloudflared.exe',
  "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if (-not $Cloudflared) {
  Write-Error "Khong tim thay cloudflared.exe. Hay cai bang: winget install --id Cloudflare.cloudflared"
  exit 1
}

$LogFile = Join-Path $env:TEMP "ktvgo-cloudflared-$(Get-Date -Format 'yyyyMMddHHmmss').log"
Write-Host "Khoi dong Cloudflare Quick Tunnel -> http://localhost:$Port ..." -ForegroundColor Cyan

$TunnelProc = Start-Process -FilePath $Cloudflared `
  -ArgumentList "tunnel --url http://localhost:$Port --no-autoupdate" `
  -RedirectStandardError $LogFile `
  -PassThru `
  -WindowStyle Hidden

$PublicUrl = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $LogFile) {
    $content = Get-Content $LogFile -Raw -ErrorAction SilentlyContinue
    if ($content -match 'https://[a-z0-9-]+\.trycloudflare\.com') {
      $PublicUrl = $Matches[0]
      break
    }
  }
}

if (-not $PublicUrl) {
  Write-Host "Khong lay duoc URL tu log: $LogFile" -ForegroundColor Red
  if ($TunnelProc -and -not $TunnelProc.HasExited) { Stop-Process -Id $TunnelProc.Id -Force }
  exit 1
}

Write-Host ""
Write-Host "=====================================================" -ForegroundColor Green
Write-Host " KTVgo Next dang chay cong khai HTTPS tai:" -ForegroundColor Green
Write-Host "   $PublicUrl" -ForegroundColor Yellow
Write-Host "=====================================================" -ForegroundColor Green
Write-Host "Nhan Ctrl+C de dung server va tunnel." -ForegroundColor DarkGray
Write-Host ""

try {
  Set-Location $ProjectDir
  $env:NODE_ENV = 'production'
  $env:PORT = "$Port"
  $env:ALLOWED_ORIGINS = "$PublicUrl,http://localhost:$Port"
  npm start
} finally {
  if ($TunnelProc -and -not $TunnelProc.HasExited) {
    Write-Host "Dang dong Cloudflare Tunnel..." -ForegroundColor Yellow
    Stop-Process -Id $TunnelProc.Id -Force -ErrorAction SilentlyContinue
  }
  Remove-Item $LogFile -Force -ErrorAction SilentlyContinue
}
