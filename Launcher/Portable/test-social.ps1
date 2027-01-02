# Optional maintenance check. No production files are needed by the runtime.
param(
    [string]$Reference = "$PSScriptRoot/../../Productions/Games/Underground-Trash-Life/Unreal",
    [string]$VcVars = 'C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat',
    [switch]$ReferenceOnly,
    [string]$UnityData
)
$ErrorActionPreference = 'Stop'
$Reference = (Resolve-Path -LiteralPath $Reference).Path
$out = New-Item -ItemType Directory -Path "$PSScriptRoot/../../Tools/Workshop/Workspace/Temp/social-review-$([guid]::NewGuid().ToString('N'))"
$sets = [ordered]@{ reference = "$Reference/Source/UTL" }
if (!$ReferenceOnly) { $sets.shared = "$PSScriptRoot/Social" }
$tests = 'CivilLife','CounterRules','CrewTies','Household','Labour','Neighbours','Simulation'
$vc = (Resolve-Path -LiteralPath $VcVars).Path
foreach ($name in $sets.Keys) {
    $work = New-Item -ItemType Directory -Path "$out/$name"
    # Two upstream tests include ../Source/UTL/Simulation directly. Normalize
    # only the copied includes so neither build can silently test the other.
    foreach ($test in $tests) {
        $source = Get-Content -LiteralPath "$Reference/Tests/${test}Test.cpp" -Raw
        $source.Replace('../Source/UTL/Simulation/', 'Simulation/') |
            Set-Content -LiteralPath "$work/$test.cpp" -Encoding UTF8
    }
    Copy-Item -LiteralPath "$PSScriptRoot/test-social.cpp" -Destination "$work/Trace.cpp"
    Copy-Item -LiteralPath "$($sets[$name])/Simulation" -Destination "$work/Simulation" -Recurse
    Push-Location $work
    try {
        $commands = @("@call `"$vc`" >nul || exit /b 1")
        foreach ($test in ($tests + 'Trace')) {
            $commands += "@cl /nologo /EHsc /std:c++20 /utf-8 $test.cpp || exit /b 1"
            $redirect = if ($test -eq 'Trace') { ' > trace.txt' } else { '' }
            $commands += "@.\$test.exe$redirect || exit /b 1"
        }
        $commands | Set-Content build.cmd -Encoding Ascii
        & cmd.exe /d /c build.cmd
        if ($LASTEXITCODE) { throw "$name failed in $work" }
    } finally { Pop-Location }
}
if (!$ReferenceOnly) {
    $expected = [IO.File]::ReadAllLines("$out/reference/trace.txt")
    $actual = [IO.File]::ReadAllLines("$out/shared/trace.txt")
    if ($expected.Length -ne 6480 -or $expected.Length -ne $actual.Length) { throw "Incomplete trace in $out" }
    for ($i = 0; $i -lt $expected.Length; $i++) {
        if ($expected[$i] -cne $actual[$i]) { throw "Difference in $out at row $($i+1): $($expected[$i]) vs $($actual[$i])" }
    }
    Write-Output 'Seven original suites passed on both builds. All 6480 default-policy traces match.'
    if ($UnityData) {
        $unity = (Resolve-Path -LiteralPath $UnityData).Path
        $mono = "$unity/MonoBleedingEdge/bin/mono.exe"
        $compiler = "$unity/MonoBleedingEdge/lib/mono/4.5/csc.exe"
        # The Mono test host shipped with a 64-bit editor may itself be x86.
        $pe = [IO.File]::ReadAllBytes($mono)
        $machine = [BitConverter]::ToUInt16($pe, [BitConverter]::ToInt32($pe,60)+4)
        $pluginVc = switch ($machine) {
            0x014c { Join-Path (Split-Path $vc) 'vcvars32.bat' }
            0x8664 { $vc }
            default { throw "Unsupported Mono host machine $machine" }
        }
        Push-Location "$out/shared"
        try {
            Copy-Item "$PSScriptRoot/Social/Bridge.cpp","$PSScriptRoot/Social/Bridge.h" .
            & cmd.exe /d /c "call `"$pluginVc`" >nul && cl /nologo /EHsc /std:c++20 /LD Bridge.cpp /Fe:GrokSocial.dll"
            if ($LASTEXITCODE) { throw 'Native plugin build failed' }
            & $mono $compiler /nologo /out:Client.exe "$PSScriptRoot/Social/Social.cs" "$PSScriptRoot/test-social.cs"
            if ($LASTEXITCODE) { throw 'C# host build failed' }
            & $mono ./Client.exe | Set-Content -Encoding utf8NoBOM client.txt
            if ($LASTEXITCODE) { throw 'Mono host failed' }
            $client = [IO.File]::ReadAllLines("$out/shared/client.txt")
            if ($client.Length -ne $expected.Length) { throw "Incomplete Unity trace in $out" }
            for ($i = 0; $i -lt $expected.Length; $i++) {
                if ($expected[$i] -cne $client[$i]) { throw "Unity difference in $out at row $($i+1): $($expected[$i]) vs $($client[$i])" }
            }
            Write-Output 'Unity Mono reproduced all 6480 original UTL traces through the native plugin.'
        } finally { Pop-Location }
    }
}
Write-Output $out.FullName
