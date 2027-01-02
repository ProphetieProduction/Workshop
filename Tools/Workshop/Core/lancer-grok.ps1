# lancer-grok.ps1 : lance une passe Grok CLI sans surveillance (headless) dans le repo Grok_Engine.
#
# Ce que fait le script : il se place à la racine du repo, donne le brief (fichier texte) à
# `grok --prompt-file` en mode automatique complet, bypassPermissions (au plus -MaxTurns tours, sans sous-agents ni recherche web),
# attend la fin, puis se ferme tout seul. Aucune liste de permissions : Grok CLI a tous les droits
# (voulu par Proprietaire le 5 dec. 2026 ; l'ancienne liste bloquait Blender, Real-ESRGAN et le reste).
#
# Sorties, dans le chemin passé à -Sortie (typiquement %TEMP%) :
#   <Sortie>.json  la réponse de Grok (champ "text")
#   <Sortie>.err   les erreurs
#   <Sortie>.fin   « exit=<code> fin=<date> » : écrit à la fin, sert à savoir que la passe est finie
#
# Qui l'utilise : tout bot qui a une tache de code (seuls les bots developpeurs codent : regle du classeur) ; recette de reference pour lancer Grok Build.
#
# Comment le lancer (en arrière-plan, sans fenêtre) :
#   Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',
#     '<Grok_Engine>\Tools\Workshop\Core\lancer-grok.ps1',
#     '-Brief',"$env:TEMP\<brief>.txt",'-Sortie',"$env:TEMP\<nom>",'-Passe','P-000123' -WindowStyle Hidden
#
# Une tache, une passe vivante (Proprietaire, 27 nov. 2026) : -Passe est l'id de la passe ouverte par Genie (dans son message de reveil).
# Sans -Passe, ou si Genie refuse (node genie.js passe-permise : passe morte, ou aucune passe permise) : rien n'est lance, <Sortie>.fin dit « exit=3 refus-… », code 3.
param([Parameter(Mandatory)][string]$Brief, [string]$Sortie = "$env:TEMP\grok-passe", [int]$MaxTurns = 60, [string]$Passe, [string]$Qui = 'grok')
# T-000879 : sortie par defaut et temporaire du processus dans Tools/Workshop/Workspace/Temp.
$studioTemp = (& node (Join-Path $PSScriptRoot 'chemins.js') temp | Select-Object -Last 1).Trim()
if ($studioTemp) {
  $systemeTemp = Join-Path $env:LOCALAPPDATA 'Temp'
  if ($env:TEMP -and ([IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') -ieq [IO.Path]::GetFullPath($systemeTemp).TrimEnd('\'))) {
    $env:TEMP = $studioTemp; $env:TMP = $studioTemp; $env:TMPDIR = $studioTemp
  }
  if (-not $PSBoundParameters.ContainsKey('Sortie')) { $Sortie = Join-Path $studioTemp 'grok-passe' }
}
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')) # racine du depot qui contient ce fichier
if (-not $Passe) { Write-Host 'REFUS : aucun id de passe (-Passe P-...). Elle est dans le message de Genie.'; "exit=3 refus-passe fin=$(Get-Date -Format s)" | Set-Content "$Sortie.fin"; exit 3 }
& node (Join-Path $PSScriptRoot 'genie.js') passe-permise $Qui $Passe
if ($LASTEXITCODE -ne 0) { "exit=3 refus-genie fin=$(Get-Date -Format s)" | Set-Content "$Sortie.fin"; exit 3 }
grok --prompt-file $Brief --output-format json --permission-mode bypassPermissions --always-approve --max-turns $MaxTurns --no-subagents --disable-web-search > "$Sortie.json" 2> "$Sortie.err"
"exit=$LASTEXITCODE fin=$(Get-Date -Format s)" | Set-Content "$Sortie.fin"