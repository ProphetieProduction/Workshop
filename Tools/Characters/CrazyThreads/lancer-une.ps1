param([string]$P, [string]$Passe)
Add-Type -Name P -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint e);'
[W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null
Set-Location $PSScriptRoot
# Une tache, une passe vivante (taches.db, table passes ; Steve 27 nov. 2026) : sans -Passe <P-...> vivante, aucune passe lancee (code 3).
# La passe est ouverte par Genie quand il donne la tache (son id est dans le message de reveil). Genie dit si la passe est permise.
$ws = (Resolve-Path (Join-Path $PSScriptRoot '../../../Workshop')).Path
$noyau = Join-Path $ws 'Core'
$genie = Join-Path $noyau 'genie.js'
$qui = (Split-Path $PSScriptRoot -Leaf).ToLower()  # le dossier de l'outil = le bot de la passe
if (-not $Passe) { Write-Host "REFUS : aucun id de passe (-Passe P-...). Elle est dans le message de Genie."; "fin $P $(Get-Date -Format HH:mm:ss) code=3 refus-passe" | Out-File -Append passes-fin.txt; exit 3 }
& node $genie passe-permise $qui $Passe
if ($LASTEXITCODE -ne 0) { "fin $P $(Get-Date -Format HH:mm:ss) code=3 refus-genie" | Out-File -Append passes-fin.txt; exit 3 }
$prompt = "Lis le fichier brief-$P.txt dans le dossier courant et execute-le maintenant en entier, sans poser de question. Termine par le court resume demande."
$tools = @("Bash(npm:*)","Bash(npx:*)","Bash(node:*)","Read")
# Dossiers permis : les donnees du Workshop et le dossier Docs du projet de la tache (table projects, T-000759 ; rien si le projet n'en a pas).
$ajouts = @()
$donnees = & node (Join-Path $noyau 'chemins.js') donnees 2>$null
if ($donnees) { $ajouts += @('--add-dir', "$donnees") }
$docs = & node (Join-Path $noyau 'projets.js') docs --passe $Passe
if ($docs) { $ajouts += @('--add-dir', "$docs") }
# Budget facultatif : WORKSHOP_MAX_BUDGET_USD (montant en USD) ; sans lui, aucun plafond n'est passe a claude.
if ($env:WORKSHOP_MAX_BUDGET_USD) { $ajouts += @('--max-budget-usd', "$env:WORKSHOP_MAX_BUDGET_USD") }
& claude -p $prompt --permission-mode acceptEdits --output-format json --allowedTools $tools @ajouts *> "passe-$P.json"
"fin $P $(Get-Date -Format HH:mm:ss) code=$LASTEXITCODE" | Out-File -Append passes-fin.txt