# Start the service, then use the same window gate as the Launcher.
param([string]$Url = 'http://127.0.0.1:48000/')
$ErrorActionPreference = 'Stop'
$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
$ping = 'http://127.0.0.1:48000/api/ping'

function Test-Serveur { try { (Invoke-WebRequest $ping -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false } }

if (-not (Test-Serveur)) {
  Start-Process node -ArgumentList 'serveur.js' -WorkingDirectory $ici -WindowStyle Hidden
  $ok = $false
  for ($i = 0; $i -lt 15; $i++) { Start-Sleep -Seconds 1; if (Test-Serveur) { $ok = $true; break } }
  if (-not $ok) {
    (New-Object -ComObject WScript.Shell).Popup("Le serveur du Workshop ne repond pas (port 48000). Node.js est-il installe ? Voir LISEZMOI.md.", 0, "Workshop", 48) | Out-Null
    exit 1
  }
}

$launcher = Join-Path $ici '../../../Launcher/instances.js'
if (!(Test-Path -LiteralPath $launcher)) { $launcher = Join-Path $ici '../../../../Launcher/instances.js' }
& node $launcher --workshop $Url
exit $LASTEXITCODE
