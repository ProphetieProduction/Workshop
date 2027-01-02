param(
    [Parameter(Mandatory=$true)][string]$Output,
    [Parameter(Mandatory=$true)][string]$JsonInclude,
    [ValidateSet('x64','x86')][string]$Architecture='x64',
    [string]$LicenseFile,
    [switch]$Engines,
    [string]$VcTools='C:/Program Files/Microsoft Visual Studio/2022/Community/VC/Auxiliary/Build'
)
$ErrorActionPreference='Stop'
if($Engines -and $Architecture -ne 'x64'){throw 'Editor kits require x64'}
[System.Diagnostics.Process]::GetCurrentProcess().PriorityClass=[System.Diagnostics.ProcessPriorityClass]::BelowNormal
$JsonInclude=(Resolve-Path -LiteralPath $JsonInclude).Path
if(!(Test-Path -LiteralPath "$JsonInclude/nlohmann/json.hpp")){throw 'Missing nlohmann/json.hpp'}
if(!$LicenseFile){$LicenseFile="$JsonInclude/../share/nlohmann-json/copyright"}
$LicenseFile=(Resolve-Path -LiteralPath $LicenseFile).Path
$vars=if($Architecture -eq 'x64'){'vcvars64.bat'}else{'vcvars32.bat'}
$vars=(Resolve-Path -LiteralPath (Join-Path $VcTools $vars)).Path
if(Test-Path -LiteralPath $Output){throw 'Choose a new output folder'}
$sdk=New-Item -ItemType Directory -Path $Output
$temp=New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('story-build-'+[guid]::NewGuid().ToString('N')))
Push-Location $temp.FullName
try{
    $line="call `"$vars`" && cl /nologo /c /MD /utf-8 /std:c++20 /EHsc /I`"$JsonInclude`" `"$PSScriptRoot\Story.cpp`" `"$PSScriptRoot\StoryBridge.cpp`""
    $line+=' && lib /nologo /out:GrokStoryNative.lib Story.obj && link /nologo /dll /out:GrokStory.dll Story.obj StoryBridge.obj'
    if($Engines){$line+=' && cl /nologo /MD /utf-8 /std:c++20 /EHsc /LD /Fe:GrokSocial.dll "'+$PSScriptRoot+'\Bridge.cpp"'}
    cmd.exe /d /c $line
    if($LASTEXITCODE){throw 'Story build failed'}
    if($Engines){
        $ue=New-Item -ItemType Directory -Force "$sdk/Source/GrokSocial"
        $cs=New-Item -ItemType Directory -Force "$sdk/Assets/GrokSocial"
        $plugins=New-Item -ItemType Directory -Force "$cs/Plugins/x86_64"
        Copy-Item -LiteralPath 'GrokStoryNative.lib',"$PSScriptRoot/Story.h","$PSScriptRoot/Simulation","$PSScriptRoot/GrokSocial.Build.cs" -Recurse -Destination $ue.FullName
        Copy-Item -LiteralPath "$PSScriptRoot/Story.cs","$PSScriptRoot/Social.cs" -Destination $cs.FullName
        Copy-Item -LiteralPath 'GrokStory.dll','GrokSocial.dll' -Destination $plugins.FullName
    }else{
        Copy-Item -LiteralPath 'GrokStoryNative.lib','GrokStory.dll',"$PSScriptRoot/Story.h","$PSScriptRoot/Story.cs","$PSScriptRoot/Story.md" -Destination $sdk.FullName
    }
    Copy-Item -LiteralPath $LicenseFile -Destination (Join-Path $sdk.FullName 'nlohmann-json-LICENSE.txt')
    Write-Output $sdk.FullName
}finally{
    Pop-Location
    if($temp.Parent.FullName -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -and $temp.Name -match '^story-build-[a-f0-9]{32}$'){
        Get-ChildItem -LiteralPath $temp.FullName -File | Remove-Item
        Remove-Item -LiteralPath $temp.FullName
    }
}
