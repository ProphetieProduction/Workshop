param(
    [Parameter(Mandatory=$true)][string]$Output,
    [string]$VcVars='C:/Program Files/Microsoft Visual Studio/2022/Community/VC/Auxiliary/Build/vcvars64.bat'
)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $Output){throw 'Supply a new kit directory'}
$kit=New-Item -ItemType Directory -Path $Output
$ue=New-Item -ItemType Directory -Path "$kit/Include"
$assets=New-Item -ItemType Directory -Path "$kit/Assets/GrokObjects" -Force
$plugins=New-Item -ItemType Directory -Path "$assets/Plugins/x86_64" -Force
Push-Location $plugins.FullName
try {
    cmd.exe /d /c "call `"$VcVars`" && cl /nologo /utf-8 /std:c++20 /MD /EHsc /W4 /LD /Fe:GrokObjects.dll `"$PSScriptRoot/Bridge.cpp`" /link /NOIMPLIB"
    if($LASTEXITCODE){throw 'GrokObjects build failed'}
    Remove-Item -LiteralPath (Join-Path $plugins.FullName 'Bridge.obj')
    if(Test-Path -LiteralPath "$plugins/GrokObjects.exp"){Remove-Item -LiteralPath "$plugins/GrokObjects.exp"}
    Copy-Item -LiteralPath "$PSScriptRoot/Interaction.cs","$PSScriptRoot/Focus.cs" -Destination $assets.FullName
    Copy-Item -LiteralPath "$PSScriptRoot/Interaction.h","$PSScriptRoot/UnrealFocus.h" -Destination $ue.FullName
    $kit.FullName
} finally {Pop-Location}
