# Installe (ou retire avec -Retirer) la tache planifiee " Workshop - Accueil " : a chaque ouverture de session de
# l'utilisateur courant, lance garde-accueil.ps1 cache (via garde-accueil.vbs : aucune fenetre). Sans droits administrateur.
# Decalee de 15 s apres l'ouverture de session pour ne jamais ralentir Windows. Fichier ASCII seulement.
# Apres installation, verifie les reglages et demarre la tache (sauf -SansDemarrer).
param([switch]$Retirer, [switch]$SansDemarrer)
$ErrorActionPreference = 'Stop'
$nom = 'Workshop - Accueil'
$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
if ($Retirer) { Unregister-ScheduledTask -TaskName $nom -Confirm:$false -ErrorAction SilentlyContinue; "Tache '$nom' retiree."; exit 0 }
$garde = Join-Path $ici 'garde-accueil.ps1'
$vbs = Join-Path $ici 'garde-accueil.vbs'
foreach ($f in @($garde, $vbs)) { if (-not (Test-Path $f)) { throw "Fichier manquant : $f" } }
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument ('//B //Nologo "' + $vbs + '"') -WorkingDirectory $ici
$declencheur = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$declencheur.Delay = 'PT15S'
$reglages = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -Hidden -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$reglages.RunOnlyIfNetworkAvailable = $false
$qui = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $nom -Action $action -Trigger $declencheur -Settings $reglages -Principal $qui -Description "Garde de l'Accueil du Workshop (port 48000) : demarre 15 s apres l'ouverture de session et relance le serveur s'il tombe. Reinstaller : Tools\Workshop\Interface\installer-garde.ps1" -Force | Out-Null
$t = Get-ScheduledTask -TaskName $nom
$s = $t.Settings
$ok = ($t.Triggers[0].Delay -eq 'PT15S') -and ($s.ExecutionTimeLimit -eq 'PT0S') -and ($s.RestartCount -eq 3) -and (-not $s.DisallowStartIfOnBatteries) -and (-not $s.StopIfGoingOnBatteries) -and (-not $s.RunOnlyIfNetworkAvailable) -and ($s.MultipleInstances -eq 'IgnoreNew')
if (-not $ok) { throw "Tache '$nom' installee mais reglages inattendus." }
"Tache '$nom' installee et verifiee."
if (-not $SansDemarrer) { Start-ScheduledTask -TaskName $nom; "Tache '$nom' demarree." }
