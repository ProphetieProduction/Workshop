# Inscrit ou réactive un bot dans Genie (développeur, spécialiste ou chargé de projet). Idempotent.
# Usage, depuis n'importe où sur Prophète :
#   .\Tools\Workshop\Core\inscrire-ouvrier.ps1 <nom> [-Palier ouvrier|specialiste|charge] [-Role charge:<projet>|specialiste:<metier>]
# Si le fichier .keys\webhooks\<nom>.json existe déjà et qu'il est valide (déposé par le bot lui-même, par exemple),
# rien n'est demandé : le bot est seulement inscrit ou réactivé (actif = 1) dans taches.db, avec son palier et son rôle s'ils sont donnés.
# Sinon, en console interactive, le script demande l'adresse et la clé ; un ancien fichier est d'abord sauvegardé en .ancien-<date>.
# Sans console interactive et sans fichier valide, il s'arrête sans rien changer.
param(
  [Parameter(Mandatory = $true)][string]$Nom,
  [ValidateSet('ouvrier', 'specialiste', 'charge')][string]$Palier,
  [string]$Role
)
$ErrorActionPreference = 'Stop'
$Nom = $Nom.Trim().ToLower().Replace('_', '-')
if ($Nom -notmatch '^[a-z0-9][a-z0-9-]{0,39}$') { throw "Nom de bot invalide : « $Nom » (minuscules, chiffres, tirets)." }

$argumentsGenie = @('bot', $Nom, '--actif', 'oui')
if ($PSBoundParameters.ContainsKey('Role') -and $Role) { $argumentsGenie += @('--role', $Role) }
if ($PSBoundParameters.ContainsKey('Palier') -and $Palier) { $argumentsGenie += @('--palier', $Palier) }
$genie = Join-Path $PSScriptRoot 'genie.js'

# Dossier des webhooks : celui que Genie lit (workshop.json « cles », ou GROK_WEBHOOKS pour un essai).
$dossier = (& node -e "process.stdout.write(String(require(process.argv[1]).dossierWebhooks() || ''))" $genie | Out-String).Trim()
if (-not $dossier) { throw 'Dossier des webhooks introuvable (base d''essai sans GROK_WEBHOOKS ?). Rien n''est change.' }
$fichier = Join-Path $dossier "$Nom.json"

function Test-WebhookValide([string]$chemin) {
  if (-not (Test-Path -LiteralPath $chemin -PathType Leaf)) { return $false }
  try { $j = [IO.File]::ReadAllText($chemin).TrimStart([char]0xFEFF) | ConvertFrom-Json } catch { return $false }
  if (-not $j -or -not ($j.url -is [string])) { return $false }
  $u = $null
  if (-not [Uri]::TryCreate($j.url, [UriKind]::Absolute, [ref]$u)) { return $false }
  if ($u.Scheme -ne 'https' -and $u.Scheme -ne 'http') { return $false }
  if (($j.cle -is [string]) -and $j.cle.Trim()) { return $true }
  if (($j.secret -is [string]) -and $j.secret.Trim()) { return $true }
  if ($j.entetes) { foreach ($p in $j.entetes.PSObject.Properties) { if (($p.Value -is [string]) -and $p.Value) { return $true } } }
  return $false
}

if (Test-WebhookValide $fichier) {
  Write-Host "Fichier webhook de $Nom deja en place et valide : inscription sans rien demander."
  & node $genie @argumentsGenie
  if ($LASTEXITCODE -ne 0) { throw 'Configuration refusee par Genie.' }
  exit 0
}

$interactif = [Environment]::UserInteractive -and -not [Console]::IsInputRedirected
if (-not $interactif) {
  $quoi = if (Test-Path -LiteralPath $fichier) { 'existe mais n''est pas valide' } else { 'est absent' }
  throw "Le fichier webhook de $Nom $quoi ($fichier). Depose-le (format { url, signatureHeader, secret }) puis relance. Rien n'est change."
}

if (Test-Path -LiteralPath $fichier) { Write-Host "Le fichier webhook de $Nom existe mais n'est pas valide : il sera sauvegarde puis remplace." }
$url = Read-Host "Adresse du webhook de $Nom"
if ($url -notmatch '^https://[^/]+/automations/webhook/[^/]+$') { throw "Ce n'est pas une adresse de webhook. Rien n'est change." }
$cleCachee = Read-Host "Cle du webhook de $Nom" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($cleCachee)
try { $cle = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
if (-not $cle) { throw 'Cle vide. Rien n''est change.' }

New-Item -ItemType Directory -Force -Path $dossier | Out-Null
if (Test-Path -LiteralPath $fichier) {
  $sauvegarde = "$fichier.ancien-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
  Copy-Item -LiteralPath $fichier -Destination $sauvegarde
  Write-Host "Ancien fichier sauvegarde : $(Split-Path -Leaf $sauvegarde)"
}
$json = @{ url = $url; cle = $cle } | ConvertTo-Json -Compress
$tmp = "$fichier.tmp-$PID"
[IO.File]::WriteAllText($tmp, $json, (New-Object Text.UTF8Encoding $false))
Move-Item -LiteralPath $tmp -Destination $fichier -Force
$cle = $null
& node $genie @argumentsGenie
if ($LASTEXITCODE -ne 0) { throw 'Configuration refusee par Genie.' }
