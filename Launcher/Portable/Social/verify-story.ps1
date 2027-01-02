param(
  [Parameter(Mandatory=$true)][string]$Bundle,
  [Parameter(Mandatory=$true)][string]$JsonInclude,
  [Parameter(Mandatory=$true)][string]$UnityData,
  [string]$Opening,
  [string]$VcTools='C:/Program Files/Microsoft Visual Studio/2022/Community/VC/Auxiliary/Build'
)
$ErrorActionPreference='Stop'
[System.Diagnostics.Process]::GetCurrentProcess().PriorityClass=[System.Diagnostics.ProcessPriorityClass]::BelowNormal
$Bundle=(Resolve-Path $Bundle).Path
if($Opening){$Opening=(Resolve-Path $Opening).Path}
$JsonInclude=(Resolve-Path $JsonInclude).Path
if(!(Test-Path "$JsonInclude/nlohmann/json.hpp")){throw 'Pass the include directory containing nlohmann/json.hpp'}
$UnityData=(Resolve-Path $UnityData).Path
$runtime="$UnityData/MonoBleedingEdge"
$mono="$runtime/bin/mono.exe"
$compiler="$runtime/lib/mono/4.5/csc.exe"
$root=New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('story-'+[guid]::NewGuid().ToString('N')))
Write-Output $root.FullName
$mono32=!!((& $mono --version) -match 'Architecture:\s+x86$')
function Import-StoryFixture([string]$Archive,[string]$Name){
    $zip=[IO.Compression.ZipFile]::OpenRead($Archive)
    try{
        foreach($part in @('quests.json','social-memory.json')){
            $entry=$zip.GetEntry($part)
            if(!$entry){throw "Missing $part"}
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $root.FullName ($Name+$part)))
        }
    }finally{$zip.Dispose()}
}
function Invoke-StoryBuild([string]$Arch,[string]$Commands){
    $vars=Join-Path $VcTools ("vcvars"+$Arch+".bat")
    $line="call `"$vars`" && cl /nologo /MD /utf-8 /std:c++20 /EHsc "+$Commands
    cmd.exe /d /c $line
    if($LASTEXITCODE){throw "Build failed $Arch"}
}
function Compare-Story([string]$A,[string]$B){
    if((Get-FileHash -LiteralPath $A).Hash -ne (Get-FileHash -LiteralPath $B).Hash){throw "Mismatch $A $B"}
}
function Test-ClientOutput(){
    foreach($key in @('describe','refusal','arrive','mid','1.memory','2.memory','3.memory','news','tell','return','return.memory')){
        Compare-Story "native.$key.json" "managed.$key.json"
    }
    Compare-Story 'native.appeal.json' 'managed.cross.json'
    if($Opening){
        Compare-Story 'native.chain.json' 'managed.chain.json'
        $chain=Get-Content -Raw native.chain.json|ConvertFrom-Json
        if($chain.events.Count -ne 2 -or $chain.events[0].batch[0].outcome -ne 'kept' -or
           $chain.events[1].anchor -ne 'outcome:chapter-1' -or $chain.events[1].batch[0].step -ne 'promise'){throw 'Consequence dispatch'}
    }
}
Import-StoryFixture $Bundle ''
if($Opening){Import-StoryFixture $Opening 'opening.'}
Push-Location $root.FullName
try{
    $tougher=Get-Content -Raw social-memory.json|ConvertFrom-Json
    $tougher.localExtensions.market.policy.RumourBarrier=10
    [IO.File]::WriteAllText((Join-Path $root.FullName 'tougher.json'),($tougher|ConvertTo-Json -Depth 64 -Compress),[Text.UTF8Encoding]::new($false))
    New-Item -ItemType Directory -Path Social,Quests -Force|Out-Null
    Copy-Item -Recurse -LiteralPath "$PSScriptRoot/Simulation" -Destination Social
    Copy-Item -LiteralPath "$PSScriptRoot/../Quests/QuestRules.h" -Destination Quests
    foreach($file in @('Story.h','Story.cpp','StoryBridge.cpp','Story.cs','build-story.ps1','Story.md')){
        Copy-Item -LiteralPath "$PSScriptRoot/$file" -Destination Social
    }
    Copy-Item -LiteralPath "$PSScriptRoot/Tests/StoryClient.cpp","$PSScriptRoot/Tests/StoryClient.cs" -Destination Social
    & ./Social/build-story.ps1 -Output win-x64 -Architecture x64 -JsonInclude $JsonInclude -LicenseFile $LicenseFile -VcTools $VcTools
    Copy-Item -LiteralPath win-x64/GrokStory.dll -Destination .
    # Compile the client with only the packaged public files.
    Copy-Item -LiteralPath Social/StoryClient.cpp -Destination .
    Invoke-StoryBuild '64' '/Iwin-x64 /Fe:Client.exe StoryClient.cpp win-x64\GrokStoryNative.lib'
    .\Client.exe
    if($LASTEXITCODE){throw 'Native failure'}
    & $mono $compiler /nologo /target:exe /platform:anycpu /out:Managed.exe win-x64/Story.cs Social/StoryClient.cs
    if($LASTEXITCODE){throw 'Managed compilation failed'}
    .\Managed.exe
    if($LASTEXITCODE){throw 'CLR x64 failed'}
    Test-ClientOutput
    if($mono32){
        & ./Social/build-story.ps1 -Output win-x86 -Architecture x86 -JsonInclude $JsonInclude -LicenseFile $LicenseFile -VcTools $VcTools
        Copy-Item -LiteralPath win-x86/GrokStory.dll -Destination . -Force
    }
    & $mono Managed.exe
    if($LASTEXITCODE){throw 'Unity Mono failed'}
    Test-ClientOutput
    .\Client.exe managed.mid.json
    if($LASTEXITCODE){throw 'Cross-host resume failed'}
    Compare-Story 'native.appeal.json' 'native.cross.json'
    $profile=Get-Content -Raw native.describe.json|ConvertFrom-Json
    $harder=Get-Content -Raw native.refusal.json|ConvertFrom-Json
    if($profile.people[1].name -ne 'Alix' -or $profile.people[1].trust -ne 3 -or !$profile.quests[1].goal -or
       $harder.events[0].batch.Count -or $harder.facts.'group.vouched' -ne 0){throw 'Cast, goal or per-world policy mismatch'}
    $wait=Get-Content -Raw native.arrive.json|ConvertFrom-Json
    $choice=Get-Content -Raw native.appeal.json|ConvertFrom-Json
    $memory=Get-Content -Raw native.return.memory.json|ConvertFrom-Json
    if($wait.events[0].batch.Count -or $choice.events[0].batch[0].outcome -ne 'kept' -or
       $choice.facts.'group.trust' -ne 4 -or $memory.memories[1].heardFromId -ne 'neighbour-3' -or
       $memory.localExtensions.market.resume.incident -ne 1){throw 'Unexpected story result'}
    Write-Output 'Matched native, CLR, Unity Mono, both directions and separate accounts.'
}finally{Pop-Location}
