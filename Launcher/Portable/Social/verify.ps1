param(
    [Parameter(Mandatory=$true)][string]$OutputDirectory,
    [string]$UnityData,
    [string]$VcVars='C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat'
)
$ErrorActionPreference='Stop'
if (!$UnityData){$UnityData=(Get-Item 'C:/Program Files/Unity/Hub/Editor/*/Editor/Data' | Select-Object -First 1).FullName}
$mono="$UnityData/MonoBleedingEdge/bin/mono.exe"
$csc="$UnityData/MonoBleedingEdge/lib/mono/4.5/csc.exe"
$src=$PSScriptRoot
$folder=New-Item -ItemType Directory -Path (Join-Path $OutputDirectory ('social-'+[guid]::NewGuid().ToString('N')))
Write-Output $folder.FullName
Push-Location $folder.FullName
try {
    cmd.exe /d /c "call `"$VcVars`" && cl /nologo /std:c++20 /utf-8 /EHsc /W4 /LD /Fe:GrokSocial.dll `"$src/Bridge.cpp`" && cl /nologo /std:c++20 /utf-8 /EHsc /W4 /I`"$src`" /Fe:Native.exe `"$src/Tests/Native.cpp`""
    if($LASTEXITCODE){throw 'Native build failed'}
    cmd.exe /d /c "call `"$VcVars`" && cl /nologo /std:c11 /W4 /I`"$src`" /Fe:Probe.exe `"$src/Tests/Probe.c`" GrokSocial.lib && Probe.exe"
    if($LASTEXITCODE){throw 'C ABI probe failed'}
    $runtime=$folder.FullName
    if((& $mono --version) -match 'Architecture:\s+x86$'){
        $runtime=(New-Item -ItemType Directory -Path x86).FullName
        $x86=Join-Path (Split-Path $VcVars) 'vcvars32.bat'
        cmd.exe /d /c "call `"$x86`" && cd x86 && cl /nologo /std:c++20 /utf-8 /EHsc /W4 /LD /Fe:GrokSocial.dll `"$src/Bridge.cpp`""
        if($LASTEXITCODE){throw 'x86 bridge failed'}
    }
    & $mono $csc /nologo "/out:$runtime/Unity.exe" "$src/Social.cs" "$src/Tests/Unity.cs"
    if($LASTEXITCODE){throw 'Mono build failed'}
    $native=@(& .\Native.exe)
    if($LASTEXITCODE){throw 'Native test failed'}
    & $mono $csc /nologo /platform:x64 /out:Clr.exe "$src/Social.cs" "$src/Tests/Unity.cs"
    if($LASTEXITCODE){throw 'CLR build failed'}
    $clr=@(& .\Clr.exe)
    if($LASTEXITCODE){throw 'Windows x64 CLR test failed'}
    $clr|Set-Content clr64.txt
    if(($native -join '|') -ne ($clr -join '|')){throw 'Native and CLR decisions differ'}
    $managed=@(& $mono "$runtime/Unity.exe")
    if($LASTEXITCODE){throw 'Mono test failed'}
    $schema=Join-Path $src '../../../Catalog/Studio/Contracts/social-memory.schema.json'
    if(Test-Path -LiteralPath $schema){
        if(!(Test-Json -Json (Get-Content -Raw social-memory.json) -Schema (Get-Content -Raw $schema))){
            throw 'Invalid social-memory/1 projection'
        }
        'Social memory contract verified'
    }
    $native|Set-Content native.txt
    $managed|Set-Content mono.txt
    if(($native -join '|') -ne ($managed -join '|')){throw 'Native and Unity decisions differ'}
    if($native.Count -ne 3 -or $native[0] -eq $native[1] -or $native[0] -ne $native[2]){throw 'Configuration isolation failed'}
    $native
    'Native, Windows x64 CLR and Unity Mono agree'
} finally {Pop-Location}
