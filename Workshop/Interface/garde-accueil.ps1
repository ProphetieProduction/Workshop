# Garde de l'Accueil (port 48000) : demarre a l'ouverture de session (tache planifiee " Workshop - Accueil ") et relance
# le serveur s'il tombe. Toutes les 15 s : si rien n'ecoute sur 48000, lance " node serveur.js " cache avec WORKSHOP_PORT=48000
# (jamais de glissement vers 48001 : si le port est pris, le serveur sort). Une seule garde a la fois (mutex).
# Serveur gele (22 dec. 2026) : un serveur peut garder le port 48000 en Listen sans plus repondre en HTTP ; l'ancien test TCP
# le voyait alors comme sain. Desormais, si le port ecoute, vraie sonde HTTP GET /api/sante (delai 5 s). Apres 2 echecs de suite,
# le processus node serveur.js qui tient le port est arrete (et ses enfants), puis le serveur est relance et verifie en HTTP.
# Journaux (dans %LOCALAPPDATA%\Workshop) : garde-accueil.log (relances, code de sortie du serveur tombe) et
# serveur-accueil.log (sortie et erreurs de node : la trace d'un plantage). Chacun garde ~1 Mo. Fichier ASCII seulement (PowerShell 5.1).
# Installer : powershell -ExecutionPolicy Bypass -File installer-garde.ps1   Retirer : ... installer-garde.ps1 -Retirer
param([int]$Port = 48000, [int]$Intervalle = 15, [switch]$UneFois, [int]$DelaiSonde = 5, [int]$EchecsAvantRelance = 2)
$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
$dossierLog = Join-Path $env:LOCALAPPDATA 'Workshop'
New-Item -ItemType Directory -Force -Path $dossierLog | Out-Null
$log = Join-Path $dossierLog 'garde-accueil.log'
$logServeur = Join-Path $dossierLog 'serveur-accueil.log'
function Tourner($f) { try { if ((Test-Path $f) -and (Get-Item $f).Length -gt 1MB) { Move-Item -Force $f "$f.1" } } catch { } }
function Ecrire($m) {
  try { Tourner $log; Add-Content -Path $log -Value ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) } catch { }
}
$cree = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\WorkshopGardeAccueil', [ref]$cree)
if (-not $cree -and -not $UneFois) { Ecrire 'garde deja active : sortie'; exit 0 }
function Ecoute { [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) }
# Sonde HTTP : $true seulement si /api/sante repond avant le delai avec un code < 500 (un ancien serveur sans cette route repond 404, mais repond).
function Sonde {
  $rep = $null
  try {
    $req = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/api/sante")
    $req.Proxy = $null
    $req.Timeout = $DelaiSonde * 1000
    $req.ReadWriteTimeout = $DelaiSonde * 1000
    $req.KeepAlive = $false
    $rep = $req.GetResponse()
    $code = [int]$rep.StatusCode
    return ($code -ge 200 -and $code -lt 500)
  } catch {
    $w = $_.Exception
    while ($w -and -not ($w -is [System.Net.WebException])) { $w = $w.InnerException }
    if ($w -and $w.Response) {
      try { $code = [int]$w.Response.StatusCode; return ($code -ge 200 -and $code -lt 500) } catch { return $false } finally { try { $w.Response.Close() } catch { } }
    }
    return $false
  } finally { if ($rep) { try { $rep.Close() } catch { } } }
}
function Proprietaires { @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique) }
function ArreterGele {
  $arretes = 0
  foreach ($procId in (Proprietaires)) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if (-not $p) { continue }
    if ($p.Name -ne 'node.exe' -or [string]$p.CommandLine -notmatch 'serveur\.js') {
      Ecrire "port $Port tenu par un autre programme (pid $procId, $($p.Name)) : laisse tranquille"
      continue
    }
    $enfants = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$procId" -ErrorAction SilentlyContinue)
    try { Stop-Process -Id $procId -Force -ErrorAction Stop; $arretes++; Ecrire "serveur gele arrete (pid $procId)" }
    catch { Ecrire "arret du serveur gele impossible (pid $procId) : $($_.Exception.Message)" }
    foreach ($e in $enfants) {
      if ($e.Name -match '^(powershell|pwsh|conhost)\.exe$') { try { Stop-Process -Id $e.ProcessId -Force -ErrorAction SilentlyContinue } catch { } }
    }
  }
  return $arretes
}
$script:proc = $null
function Lancer {
  if ($script:proc -and $script:proc.HasExited) { Ecrire "serveur tombe (pid $($script:proc.Id), code de sortie $($script:proc.ExitCode)) : voir serveur-accueil.log" }
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
  if (-not (Test-Path $node)) { Ecrire "node introuvable ($node)"; return }
  Tourner $logServeur
  try { Add-Content -Path $logServeur -Value ("---- {0}  demarrage du serveur" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) } catch { }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "$env:SystemRoot\System32\cmd.exe"
  $psi.Arguments = '/d /c ""' + $node + '" serveur.js >> "' + $logServeur + '" 2>&1"'
  $psi.WorkingDirectory = $ici
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.EnvironmentVariables['WORKSHOP_PORT'] = "$Port"
  try { $script:proc = [System.Diagnostics.Process]::Start($psi); Ecrire "serveur absent : relance (pid $($script:proc.Id))" }
  catch { Ecrire "echec du lancement : $($_.Exception.Message)" }
}
function AttendreRetour {
  for ($i = 0; $i -lt 15 -and -not (Ecoute); $i++) { Start-Sleep -Seconds 1 }
  $ok = $false
  for ($i = 0; $i -lt 15 -and -not $ok; $i++) { $ok = Sonde; if (-not $ok) { Start-Sleep -Seconds 1 } }
  if ($ok) { Ecrire 'serveur de retour (HTTP 200)' } else { Ecrire 'le serveur ne repond toujours pas' }
}
Ecrire "garde demarree (port $Port, toutes les $Intervalle s, sonde HTTP /api/sante $DelaiSonde s, relance apres $EchecsAvantRelance echecs)"
$echecs = 0
do {
  try {
    if (-not (Ecoute)) {
      $echecs = 0
      Lancer
      AttendreRetour
    } elseif (Sonde) {
      if ($echecs -gt 0) { Ecrire "serveur repond de nouveau apres $echecs echec(s) de la sonde" }
      $echecs = 0
    } else {
      $echecs++
      Ecrire "port $Port en ecoute mais /api/sante ne repond pas (echec $echecs/$EchecsAvantRelance)"
      if ($echecs -ge $EchecsAvantRelance) {
        Ecrire "serveur gele : $echecs echecs de suite de la sonde HTTP, redemarrage"
        if ((ArreterGele) -gt 0) {
          for ($i = 0; $i -lt 15 -and (Ecoute); $i++) { Start-Sleep -Seconds 1 }
          if (Ecoute) { Ecrire "le port $Port est toujours occupe apres l'arret" }
          else { Lancer; AttendreRetour }
        }
        $echecs = 0
      }
    }
  } catch { Ecrire "erreur de la garde : $($_.Exception.Message)" }
  if ($UneFois) { break }
  Start-Sleep -Seconds $Intervalle
} while ($true)