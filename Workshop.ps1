# Pilote Windows de la distribution publique. Compatible Windows PowerShell 5.1.
param([Parameter(Mandatory)][ValidateSet('Installer','Lancer','Desinstaller')][string]$Action)
$ErrorActionPreference = 'Stop'
$Recu = '.workshop-installation.json'
$Version = '0.36.0'

function Assert-CheminLocal([string]$Chemin) {
    if ($Chemin -notmatch '^[a-z]:[\\/][^:]+$' -or $Chemin -match '(^|[\\/])\.{1,2}([\\/]|$)|[ .]([\\/]|$)|~[0-9]([\\/]|$)') {
        throw "Dossier local absolu requis ($Chemin)."
    }
    $p = [IO.Path]::GetFullPath($Chemin).TrimEnd('\')
    if ($p.Length -le 3) { throw 'Racine interdite.' }
    Assert-SansLien $p
    return $p
}

function Assert-SansLien([string]$Chemin) {
    $p = $Chemin
    while ($p) {
        try {
            if ([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) {
                throw "Lien ou jonction refusé ($p)."
            }
        } catch [IO.FileNotFoundException] {} catch [IO.DirectoryNotFoundException] {}
        $p = [IO.Path]::GetDirectoryName($p)
    }
}

function Get-Empreinte([string]$Fichier) {
    $flux = [IO.File]::OpenRead($Fichier)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() }
    finally { $flux.Dispose(); $sha.Dispose() }
}

function Read-Programme([string]$Base, [switch]$Installe) {
    $liste = Join-Path $Base 'programme.json'
    Assert-SansLien $liste
    $hash = Get-Empreinte $liste
    if ($Installe) {
        $f = Join-Path $Base $Recu
        Assert-SansLien $f
        $preuve = [IO.File]::ReadAllText($f) | ConvertFrom-Json
        if ($preuve.produit -cne 'Workshop' -or $preuve.racine -ine $Base -or $preuve.manifeste -cne $hash) {
            throw "Installation non reconnue ($Base)."
        }
    }
    $catalogue = [IO.File]::ReadAllText($liste) | ConvertFrom-Json
    if ($catalogue.produit -cne 'Workshop' -or $catalogue.version -isnot [string] -or
        ($Installe -and $catalogue.version -cnotmatch '\A[0-9]+\.[0-9]+\.[0-9]+\z') -or
        (!$Installe -and $catalogue.version -cne $Version)) { throw 'Version inconnue du programme.' }
    # Même un manifeste altéré ne peut désigner un profil, un chemin absolu ou un autre dossier.
    $permis = @(
        '(Installer|Lancer|Desinstaller)\.bat', 'Workshop\.ps1', '(demarrer|verifier)\.cjs',
        '(README|NOTICES|AGENTS)\.md', 'LICENSE', '\.git(ignore|attributes)',
        'runtime/(node\.exe|LICENSE)',
        'Launcher/([a-zA-Z0-9_.-]+/)*([a-zA-Z0-9_.-]+|LICENSE)',
        'Tools/Workshop/([a-zA-Z0-9_.-]+/)*([a-zA-Z0-9_.-]+|LICENSE)'
    ) -join '|'
    $programme = @{}
    foreach ($e in $catalogue.fichiers) {
        $nom = $e.chemin
        if ($nom -ceq '.github/workflows/paquet.yml') { continue } # CI du dépôt public uniquement.
        if ($nom -isnot [string] -or $nom -cnotmatch "\A($permis)\z" -or $nom -match '(^|/)(data|local|workspace|databases?|node_modules)/|/\.(?!gitignore$)|\.\.|\.$' -or
            $e.sha256 -isnot [string] -or $e.sha256 -cnotmatch '\A[a-f0-9]{64}\z' -or $programme.ContainsKey($nom)) {
            throw "Entrée de programme refusée ($nom)."
        }
        $programme[$nom] = $e.sha256
    }
    foreach ($nom in @('Workshop.ps1','Installer.bat','Lancer.bat','Desinstaller.bat','demarrer.cjs','Tools/Workshop/Interface/serveur.js','Tools/Workshop/edition-publique.json')) {
        if (!$programme.ContainsKey($nom)) { throw "Manifeste incomplet ($nom)." }
    }
    if ($programme.ContainsKey('runtime/node.exe') -ne $programme.ContainsKey('runtime/LICENSE')) {
        throw 'Distribution Node incomplète.'
    }
    $programme['programme.json'] = $hash
    return $programme
}

function Assert-FichierLibre([string]$Fichier) {
    if ([IO.Directory]::Exists($Fichier)) { throw "Un dossier occupe le chemin $Fichier." }
    if ([IO.File]::Exists($Fichier)) {
        try { [IO.File]::Open($Fichier, 'Open', 'ReadWrite', 'None').Dispose() }
        catch { throw "Fichier utilisé ou protégé. Arrêtez Workshop et réessayez ($Fichier)." }
    }
}

function Write-FichierProgramme([string]$Fichier, [string]$Origine, [string]$Empreinte, [string]$Texte) {
    $dir = [IO.Path]::GetDirectoryName($Fichier)
    [void][IO.Directory]::CreateDirectory($dir)
    $tmp = Join-Path $dir ([IO.Path]::GetRandomFileName())
    if ($Origine) { [IO.File]::Copy($Origine, $tmp, $false) }
    else { [IO.File]::WriteAllText($tmp, $Texte) }
    try {
        if ($Origine -and (Get-Empreinte $tmp) -cne $Empreinte) { throw "Copie différente ($Fichier)." }
        if ([IO.File]::Exists($Fichier)) { [IO.File]::Replace($tmp, $Fichier, [NullString]::Value) }
        else { [IO.File]::Move($tmp, $Fichier) }
    } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
}

function Install-Programme([string]$Source, [string]$Cible) {
    if (($Source + '\').StartsWith($Cible + '\', 'OrdinalIgnoreCase') -or ($Cible + '\').StartsWith($Source + '\', 'OrdinalIgnoreCase')) {
        throw 'La source et la destination doivent être distinctes et non imbriquées.'
    }
    $nouveau = Read-Programme $Source
    if ([IO.Directory]::Exists((Join-Path $Cible '.git')) -or [IO.File]::Exists((Join-Path $Cible '.git'))) {
        throw 'Choisissez une destination hors du dépôt Git.'
    }
    $marque = Join-Path $Cible $Recu
    Assert-SansLien $marque
    Assert-FichierLibre $marque
    $ancien = @{}
    $ancienLancement = $false
    if ([IO.File]::Exists($marque)) {
        $ancien = Read-Programme $Cible -Installe
    } else {
        $bat = Join-Path $Cible 'Installer.bat'
        Assert-SansLien $bat
        $ancienLancement = [IO.File]::Exists($bat) -and (Get-Empreinte $bat) -eq 'be44af4b8c434b4acb7ae834be39a6efc1505caf5c12f15ab59e3f3ae5c22038'
    }
    # Vérifier toute la copie avant le premier remplacement. Le dépôt Git peut
    # omettre la paire runtime du ZIP. Ne jamais importer un exécutable ajouté.
    $copier = @()
    foreach ($nom in $nouveau.Keys) {
        $src = Join-Path $Source $nom
        $dst = Join-Path $Cible $nom
        Assert-SansLien $src
        Assert-SansLien $dst
        if ($nom.StartsWith('runtime/') -and ![IO.Directory]::Exists((Join-Path $Source 'runtime'))) { continue }
        if ((Get-Empreinte $src) -cne $nouveau[$nom]) { throw "Programme source modifié ($nom)." }
        if ([IO.File]::Exists($dst)) {
            $actuel = Get-Empreinte $dst
            if ($actuel -ceq $nouveau[$nom]) { continue }
            if (!$ancienLancement -and $actuel -cne $ancien[$nom]) { throw "Fichier extérieur ou modifié conservé ($dst)." }
        }
        Assert-FichierLibre $dst
        if ($nom -ne 'programme.json') { $copier += $nom }
    }
    # En cas d'échec, une nouvelle installation peut encore lire l'ancien manifeste.
    foreach ($nom in ($copier + @('programme.json'))) {
        Write-FichierProgramme (Join-Path $Cible $nom) (Join-Path $Source $nom) $nouveau[$nom]
    }
    $texte = @{produit='Workshop'; racine=$Cible; manifeste=$nouveau['programme.json']} | ConvertTo-Json -Compress
    Write-FichierProgramme -Fichier $marque -Texte $texte
}

function Get-LienBureau([string]$Cible) {
    $bureau = $env:WORKSHOP_DESKTOP_DIR
    if (!$bureau) { $bureau = [Environment]::GetFolderPath('Desktop') }
    $bureau = Assert-CheminLocal $bureau
    $fichier = Join-Path $bureau 'Workshop.lnk'
    Assert-SansLien $fichier
    $arguments = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Cible 'Workshop.ps1') + '" Lancer'
    return @{ Bureau=$bureau; Fichier=$fichier; Arguments=$arguments; Exe=(Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') }
}

function Open-Raccourci([string]$Nom) {
    return (New-Object -ComObject WScript.Shell).CreateShortcut($Nom)
}

function Test-Raccourci($Lien, [string]$Cible, [switch]$Ancien) {
    $sc = Open-Raccourci $Lien.Fichier
    if ($sc.WorkingDirectory -ine $Cible) { return $false }
    if ($sc.TargetPath -ieq $Lien.Exe -and $sc.Arguments -ieq $Lien.Arguments) { return $true }
    $vbs = Join-Path $Cible 'Lancer-silencieux.vbs'
    return ($Ancien -and [IO.Path]::GetFileName($sc.TargetPath) -ieq 'wscript.exe' -and $sc.Arguments -in @($vbs,('"' + $vbs + '"')))
}

function Install-Raccourci($Lien, [string]$Cible) {
    [void][IO.Directory]::CreateDirectory($Lien.Bureau)
    if ([IO.File]::Exists($Lien.Fichier) -and !(Test-Raccourci $Lien $Cible -Ancien)) {
        throw "Raccourci étranger conservé ($($Lien.Fichier)). Utilisez Lancer.bat."
    }
    $sc = Open-Raccourci $Lien.Fichier
    $sc.TargetPath = $Lien.Exe
    $sc.Arguments = $Lien.Arguments
    $sc.WorkingDirectory = $Cible
    $sc.IconLocation = Join-Path $Cible 'Tools\Workshop\Interface\workshop.ico'
    $sc.Description = 'Workshop'
    $sc.Save()
    if (!(Test-Raccourci $Lien $Cible)) { throw 'Impossible de vérifier le raccourci du Bureau.' }
}

function Uninstall-Programme([string]$Cible, $Lien) {
    $programme = Read-Programme $Cible -Installe
    Write-Host "Retirer le programme de $Cible et son raccourci ? Les données et clés seront conservées."
    if ($env:WORKSHOP_UNINSTALL_YES -ne '1') {
        $rep = Read-Host 'Confirmer (o/y/N)'
        if ($rep -notin @('o','oui','y','yes')) { Write-Host 'Annulé.'; return }
    }
    Assert-InstanceFermee $Cible
    # Vérifier tous les chemins et les verrous avant la première suppression.
    $fichiers = @()
    foreach ($nom in $programme.Keys) {
        $p = Join-Path $Cible $nom
        Assert-SansLien $p
        if (![IO.File]::Exists($p)) { continue }
        if ((Get-Empreinte $p) -cne $programme[$nom]) { throw "Fichier modifié conservé ($p). Désinstallation interrompue." }
        Assert-FichierLibre $p
        if ($nom -ne 'programme.json') { $fichiers += $p }
    }
    $marque = Join-Path $Cible $Recu
    Assert-FichierLibre $marque
    if ([IO.File]::Exists($Lien.Fichier)) {
        if (Test-Raccourci $Lien $Cible) { Assert-FichierLibre $Lien.Fichier; $fichiers += $Lien.Fichier }
        else { Write-Host 'Raccourci étranger conservé.' }
    }
    # Garder les éléments de reprise en dernier. Aucun parcours récursif.
    foreach ($p in ($fichiers + @((Join-Path $Cible 'programme.json'), $marque))) {
        [IO.File]::Delete($p)
        if ([IO.File]::Exists($p)) { throw "Suppression impossible ($p)." }
    }
    Write-Host "Programme désinstallé. Données et fichiers personnels conservés dans $Cible."
}

function Get-NodeWorkshop([string]$Base) {
    $exe = Join-Path $Base 'runtime\node.exe'
    Assert-SansLien $exe
    if ([IO.File]::Exists($exe)) {
        $programme = Read-Programme $Base
        if ((Get-Empreinte $exe) -cne $programme['runtime/node.exe']) { throw 'Exécutable Node absent du manifeste ou modifié.' }
    } else {
        $exe = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    }
    if (!$exe) { throw 'Installez Node.js 24 ou plus récent, ou choisissez le ZIP Windows avec Node.' }
    return $exe
}

function Assert-InstanceFermee([string]$Base) {
    if (![IO.File]::Exists((Join-Path $Base 'Tools\Workshop\Interface\serveur.js'))) { return }
    $port = $env:WORKSHOP_PORT
    if (!$port) { $port = '48000' }
    if ($port -notmatch '\A[1-9][0-9]{0,4}\z' -or [int]$port -gt 65535) { throw 'Port incorrect.' }
    $test = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, [int]$port)
    try {
        $test.ExclusiveAddressUse = $true
        $test.Start()
    } catch {
        throw "Port $port occupé. Arrêtez votre serveur Workshop depuis sa console ou vérifiez WORKSHOP_PORT."
    } finally { $test.Stop() }
}

function Start-Workshop([string]$Base) {
    $node = Get-NodeWorkshop $Base
    $pilote = Join-Path $Base 'demarrer.cjs'
    Assert-SansLien $pilote
    $url = & $node $pilote
    if ($LASTEXITCODE -eq 2) {
        # Console accessible pour arrêter précisément ce serveur par Ctrl+C.
        $info = New-Object System.Diagnostics.ProcessStartInfo
        $info.FileName = $node
        $info.WorkingDirectory = $Base
        $info.Arguments = 'Tools\Workshop\Interface\serveur.js'
        $info.UseShellExecute = $true
        $info.WindowStyle = 'Minimized'
        [void][Diagnostics.Process]::Start($info)
        $url = & $node $pilote --attendre
    }
    if ($LASTEXITCODE -ne 0 -or $url -isnot [string] -or $url -cnotmatch '\A(http://127\.0\.0\.1|https://(10\.\d+|172\.(1[6-9]|2[0-9]|3[01])|192\.168)\.\d+\.\d+):[0-9]{1,5}\z') {
        throw "Workshop n'est pas prêt. Vérifiez le port, la version de Node et la console du serveur."
    }
    Write-Host "Workshop prêt sur $url"
    if ($env:WORKSHOP_NO_BROWSER -ne '1') { [void][Diagnostics.Process]::Start($url) }
}

try {
    $source = Assert-CheminLocal $PSScriptRoot
    if ($Action -eq 'Lancer') { Start-Workshop $source; exit 0 }
    $cible = $env:WORKSHOP_INSTALL_DIR
    if (!$cible) {
        if ($Action -eq 'Desinstaller' -and [IO.File]::Exists((Join-Path $source $Recu))) { $cible = $source }
        else { $cible = Join-Path $env:LOCALAPPDATA 'Programs\Workshop' }
    }
    $cible = Assert-CheminLocal $cible
    $lien = Get-LienBureau $cible
    if ($Action -eq 'Desinstaller') { Uninstall-Programme $cible $lien }
    else {
        Assert-InstanceFermee $cible
        Install-Programme $source $cible
        Install-Raccourci $lien $cible
        Write-Host "Programme installé dans $cible. Données et clés conservées."
        if ($env:WORKSHOP_NO_LAUNCH -ne '1') { Start-Workshop $cible }
    }
    exit 0
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    if ($env:WORKSHOP_NO_PAUSE -ne '1' -and ![Console]::IsInputRedirected) { [void](Read-Host 'Entrée pour quitter') }
    exit 1
}
