param(
    [Parameter(Mandatory=$true)][string]$Unity,
    [Parameter(Mandatory=$true)][string]$Output,
    [Parameter(Mandatory=$true)][string]$JsonInclude,
    [string]$LicenseFile
)
$ErrorActionPreference='Stop'
$bin=Join-Path (Split-Path (Resolve-Path $Unity).Path) 'Data/PlaybackEngines/AndroidPlayer/NDK/toolchains/llvm/prebuilt/windows-x86_64/bin'
$clang=(Resolve-Path "$bin/clang++.exe").Path
if(!$LicenseFile){$LicenseFile="$JsonInclude/../share/nlohmann-json/copyright"}
$notice=(Resolve-Path -LiteralPath $LicenseFile).Path
if(!(Test-Path -LiteralPath "$JsonInclude/nlohmann/json.hpp")){throw 'Missing JSON headers'}
if(Test-Path -LiteralPath $Output){throw 'Choose a new output directory'}
$kit=New-Item -ItemType Directory -Path $Output
function Build-AndroidPlugin([string]$Name,[string]$Group,[string[]]$SourceFiles,[string]$Managed){
    $assets=New-Item -ItemType Directory -Force "$kit/Assets/Grok$Group"
    $folder=New-Item -ItemType Directory -Force "$assets/Plugins/Android/arm64-v8a"
    $library="$folder/libGrok$Name.so"
    [string[]]$files=foreach($file in $SourceFiles){(Resolve-Path "$PSScriptRoot/$Group/$file").Path}
    & $clang --target=aarch64-linux-android25 -std=c++20 -O2 -fPIC -fvisibility=hidden -shared -static-libstdc++ '-Wl,-z,defs,-z,max-page-size=16384' "-Wl,-soname,libGrok$Name.so" "-I$JsonInclude" @files -o $library
    if($LASTEXITCODE){throw "Android build failed for $Name"}
    $exports=& "$bin/llvm-nm.exe" -D --defined-only $library
    if($LASTEXITCODE){throw 'Unable to check exports'}
    $binding="$PSScriptRoot/$Group/$Managed"
    $entries=[regex]::Matches([IO.File]::ReadAllText($binding),'extern\s+\w+\s+(\w+)\(')
    if(!$entries.Count){throw "No P/Invoke functions for $Name"}
    foreach($entry in $entries){
        $symbol=$entry.Groups[1].Value
        if(!($exports -match " T $symbol$")){throw "Missing $symbol"}
    }
    Copy-Item -LiteralPath $binding -Destination $assets.FullName
    Write-Output "$Name ARM64, $($entries.Count) P/Invoke exports"
}
Build-AndroidPlugin Social Social @('Bridge.cpp') 'Social.cs'
Build-AndroidPlugin Story Social @('Story.cpp','StoryBridge.cpp') 'Story.cs'
Build-AndroidPlugin Objects Objects @('Bridge.cpp') 'Interaction.cs'
foreach($name in 'Greenhouse','Craft','Injury'){
    Build-AndroidPlugin $name $name @('Bridge.cpp') "$name.cs"
}
Copy-Item -LiteralPath "$PSScriptRoot/Objects/Focus.cs" -Destination "$kit/Assets/GrokObjects"
Copy-Item -LiteralPath $notice -Destination "$kit/nlohmann-json-LICENSE.txt"
$kit.FullName
