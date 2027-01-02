# Garde de l'Accueil (port 48000) : demarre a l'ouverture de session (tache planifiee " Workshop - Accueil ") et relance
# le serveur s'il tombe. Toutes les 15 s : si rien n'ecoute sur 48000, lance " node serveur.js " cache avec WORKSHOP_PORT=48000
# (jamais de glissement vers 48001 : si le port est pris, le serveur sort). Une seule garde a la fois (mutex).
# Serveur gele (22 dec. 2026) : un serveur peut garder le port 48000 en Listen sans plus repondre en HTTP ; l'ancien test TCP
# le voyait alors comme sain. Desormais, si le port ecoute, vraie sonde HTTP GET /api/sante (delai 5 s). Apres 2 echecs de suite,
# le processus node serveur.js qui tient le port est arrete (et ses enfants), puis le serveur est relance et verifie en HTTP.
# Journaux (dans %LOCALAPPDATA%\Workshop) : garde-accueil.log (relances, code de sortie du serveur tombe) et
# serveur-accueil.log (sortie et erreurs de node : la trace d'un plantage). Chacun garde ~1 Mo. Fichier ASCII seulement (PowerShell 5.1).
# Installer : powershell -ExecutionPolicy Bypass -File installer-garde.ps1   Retirer : ... installer-garde.ps1 -Retirer
# T-000872 : avant chaque lancement, la garde demande a releve.js quel serveur.js lancer. Si la version en essai est tombee
# apres la releve, releve.js la note refusee et la garde lance la derniere version saine depuis son instantane
# (Databases/Workshop/versions/<revision>, via lanceur-releve.js). Une sonde HTTP reussie et stable confirme l'essai.
# Copie isolee : -Port <dedie> -Mutex <dedie> -Etat <fichier dedie> -DossierJournal <dossier dedie> -Depot <copie>.
# Ne jamais utiliser 48000, Local\WorkshopGardeAccueil ni l'etat de production pour un essai.
param([int]$Port = 48000, [int]$Intervalle = 15, [switch]$UneFois, [int]$DelaiSonde = 5, [int]$EchecsAvantRelance = 2,
  [string]$Mutex = 'Local\WorkshopGardeAccueil', [string]$Etat = '', [string]$DossierJournal = '', [string]$Depot = '')
$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
$dossierLog = Join-Path $env:LOCALAPPDATA 'Workshop'
if ($DossierJournal) { $dossierLog = $DossierJournal }
if ($Port -ne 48000 -and $Mutex -eq 'Local\WorkshopGardeAccueil') { Write-Error 'port dedie sans mutex dedie : refus'; exit 2 }
if ($Port -eq 48000 -and ($Etat -or $Depot)) { Write-Error 'etat ou depot dedie sur le port 48000 : refus'; exit 2 }
if ($Etat) { $env:WORKSHOP_RELEVE_ETAT = $Etat }
$parentDepot = (Resolve-Path (Join-Path $ici '..\..')).Path; if ((Split-Path -Leaf $parentDepot) -ieq 'Tools') { $parentDepot = Split-Path -Parent $parentDepot }; $depotReel = if ($Depot) { (Resolve-Path $Depot).Path } else { $parentDepot }
$env:WORKSHOP_DEPOT = $depotReel
if ($Port -ne 48000) { $env:WORKSHOP_RELEVE_ISOLE = '1' }
New-Item -ItemType Directory -Force -Path $dossierLog | Out-Null
$log = Join-Path $dossierLog 'garde-accueil.log'
$logServeur = Join-Path $dossierLog 'serveur-accueil.log'
function Tourner($f) { try { if ((Test-Path $f) -and (Get-Item $f).Length -gt 1MB) { Move-Item -Force $f "$f.1" } } catch { } }
function Ecrire($m) {
  try { Tourner $log; Add-Content -Path $log -Value ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) } catch { }
}
$cree = $false
# T-000874 : $mutex et $Mutex sont la meme variable PowerShell. Garder le nom avant de creer l'objet,
# puis le transmettre aux serveurs par l'environnement, sans l'interpoler dans une commande.
$nomMutexGarde = [string]$Mutex
$env:WORKSHOP_GARDE_MUTEX = $nomMutexGarde
$mutexGarde = New-Object System.Threading.Mutex($true, $nomMutexGarde, [ref]$cree)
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
function Node {
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
  return $node
}
function Releve([string]$cmd, [string]$arg) {
  $node = Node
  if (-not (Test-Path $node)) { return '' }
  $f = Join-Path $ici 'releve.js'
  if (-not (Test-Path $f)) { return '' }
  try {
    if ($arg) { return (& $node $f $cmd $arg 2>$null | Out-String).Trim() }
    return (& $node $f $cmd 2>$null | Out-String).Trim()
  } catch { Ecrire "releve.js $cmd impossible : $($_.Exception.Message)"; return '' }
}
$script:mode = 'arbre'
function Lancer {
  if ($script:proc -and $script:proc.HasExited) {
    Ecrire "serveur tombe (pid $($script:proc.Id), code de sortie $($script:proc.ExitCode)) : voir serveur-accueil.log"
    if ($script:mode -eq 'saine') { Releve 'sortie' "$($script:proc.ExitCode)" | Out-Null }
  }
  $node = Node
  if (-not (Test-Path $node)) { Ecrire "node introuvable ($node)"; return }
  $scriptJs = Join-Path $ici 'serveur.js'
  $dossierTravail = $ici
  $revision = ''
  $mode = 'arbre'
  $choix = Releve 'choisir'
  if ($choix) {
    $parts = $choix.Split([char]9)
    if ($parts.Length -ge 3 -and (Test-Path $parts[2])) { $mode = $parts[0]; $revision = $parts[1]; $scriptJs = $parts[2]; $dossierTravail = Split-Path -Parent $scriptJs }
  }
  $lanceur = Join-Path $ici 'lanceur-releve.js'
  $viaLanceur = ($mode -eq 'saine' -and (Test-Path $lanceur))
  $script:mode = $mode
  if ($mode -ne 'arbre') { Ecrire "releve : lancement mode $mode revision $revision" }
  Tourner $logServeur
  $logCible = $logServeur
  $logOk = $false
  try { $fs = [System.IO.File]::Open($logCible, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write, [System.IO.FileShare]::Read); $fs.Close(); $logOk = $true } catch { $logOk = $false }
  if (-not $logOk) {
    $logCible = Join-Path $dossierLog ('serveur-accueil-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
    try { $fs = [System.IO.File]::Open($logCible, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write, [System.IO.FileShare]::Read); $fs.Close(); $logOk = $true; Ecrire ('serveur-accueil.log verrouille : journal de secours ' + (Split-Path -Leaf $logCible)) } catch { $logOk = $false; Ecrire 'serveur-accueil.log verrouille : lancement sans redirection de journal' }
  }
  if ($logOk) { try { Add-Content -Path $logCible -Value ("---- {0}  demarrage du serveur" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) } catch { } }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $cibleNode = if ($viaLanceur) { $lanceur } else { $scriptJs }
  if ($logOk) {
    $psi.FileName = "$env:SystemRoot\System32\cmd.exe"
    $psi.Arguments = '/d /c ""' + $node + '" "' + $cibleNode + '" >> "' + $logCible + '" 2>&1"'
  } else {
    $psi.FileName = $node
    $psi.Arguments = '"' + $cibleNode + '"'
  }
  $psi.WorkingDirectory = if ($viaLanceur) { $ici } else { $dossierTravail }
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.EnvironmentVariables['WORKSHOP_PORT'] = "$Port"
  if ($viaLanceur) {
    $psi.EnvironmentVariables['WORKSHOP_SERVEUR'] = $scriptJs
    $psi.EnvironmentVariables['WORKSHOP_REVISION'] = $revision
    $psi.EnvironmentVariables['WORKSHOP_DEPOT'] = $depotReel
  } else {
    $psi.EnvironmentVariables.Remove('WORKSHOP_SERVEUR') | Out-Null
    $psi.EnvironmentVariables.Remove('WORKSHOP_REVISION') | Out-Null
  }
  try { $script:proc = [System.Diagnostics.Process]::Start($psi); Ecrire "serveur absent : relance (pid $($script:proc.Id))" }
  catch { Ecrire "echec du lancement : $($_.Exception.Message)" }
}
function AttendreRetour {
  for ($i = 0; $i -lt 15 -and -not (Ecoute); $i++) { if ($script:proc -and $script:proc.HasExited) { break }; Start-Sleep -Seconds 1 }
  $ok = $false
  for ($i = 0; $i -lt 15 -and -not $ok; $i++) { if ($script:proc -and $script:proc.HasExited -and -not (Ecoute)) { break }; $ok = Sonde; if (-not $ok) { Start-Sleep -Seconds 1 } }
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
      Releve 'sonde-ok' | Out-Null
    } else {
      $echecs++
      Releve 'sonde-echec' | Out-Null
      Ecrire "port $Port en ecoute mais /api/sante ne repond pas (echec $echecs/$EchecsAvantRelance)"
      if ($echecs -ge $EchecsAvantRelance) {
        Ecrire "serveur gele : $echecs echecs de suite de la sonde HTTP, redemarrage"
        if ((ArreterGele) -gt 0) {
          Releve 'gele' | Out-Null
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