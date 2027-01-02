# One gate per installation and tool, shared by every desktop entry point.
param([switch]$FunctionsOnly)
$ErrorActionPreference='Stop'
function Find-GrokWindow($request) {
    $names = if ($request.script) { "Name='powershell.exe' OR Name='UnrealEditor.exe' OR Name LIKE 'PerfectMotion%.exe'" } else { "Name='chrome.exe' OR Name='msedge.exe'" }
    $session = [Diagnostics.Process]::GetCurrentProcess().SessionId
    $running = $false
    foreach ($process in Get-CimInstance Win32_Process -Filter "SessionId=$session AND ($names)") {
        $line = [string]$process.CommandLine
        if ($request.script) {
            $project = [IO.Path]::ChangeExtension($request.script,'.uproject')
            if ($process.Name -eq 'powershell.exe') {
                if ($line.IndexOf($request.script,[StringComparison]::OrdinalIgnoreCase) -lt 0) {continue}
            } elseif ($process.Name -eq 'UnrealEditor.exe') {
                if ($line.IndexOf($project,[StringComparison]::OrdinalIgnoreCase) -lt 0 -or $line -notmatch '\s-game\b') {continue}
            } elseif (!([string]$process.ExecutablePath).StartsWith($request.root+'\',[StringComparison]::OrdinalIgnoreCase)) {continue}
        } else {
            $profile = '--user-data-dir='+$request.profile
            if ($line -match ' --type=' -or ($line.Replace('"','')+' ').IndexOf($profile+' ',[StringComparison]::OrdinalIgnoreCase) -lt 0) {continue}
        }
        $proc = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
        if (!$proc) {continue}
        if ($proc.MainWindowHandle -ne [IntPtr]::Zero) {return $proc}
        $running=$true
    }
    if ($running) {return 'starting'}
}
function Show-GrokWindow($process) {
    if (!('GrokForeground' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GrokForeground {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int n);
}
'@
    }
    $handle=$process.MainWindowHandle
    if ([GrokForeground]::IsIconic($handle)) { [void][GrokForeground]::ShowWindowAsync($handle,9) }
    if (![GrokForeground]::SetForegroundWindow($handle)) {
        if (!(New-Object -ComObject WScript.Shell).AppActivate([int]$process.Id)) {throw 'Windows denied focus'}
    }
}
function Start-GrokWindow($request) {
    $quoted=foreach($arg in $request.args){
        if($arg.Contains('"')){throw 'Invalid tool argument'}
        '"'+$arg+'"'
    }
    $style=if($request.script){'Hidden'}else{'Normal'}
    Start-Process -FilePath $request.exe -ArgumentList $quoted -WindowStyle $style
}
function Invoke-GrokWindow($request) {
    $gate=[Threading.Mutex]::new($false,('Local\GrokLauncher-'+$request.key))
    $held=$false
    try {
        try {$held=$gate.WaitOne()} catch [Threading.AbandonedMutexException] {$held=$true}
        $window=Find-GrokWindow $request
        if (!$window) {Start-GrokWindow $request;return}
        # A process without a window is still an instance. Never spawn a
        # second copy while Unreal loads or the desktop profile starts.
        for($i=0;$window -eq 'starting' -and $i -lt 40;$i++){
            Start-Sleep -Milliseconds 250
            $window=Find-GrokWindow $request
        }
        if (!$window) {Start-GrokWindow $request}
        elseif ($window -ne 'starting') {Show-GrokWindow $window}
        else {throw 'The tool is still starting.'}
    } finally {
        if ($held) {$gate.ReleaseMutex()}
        $gate.Dispose()
    }
}
if (!$FunctionsOnly) {
    $request=ConvertFrom-Json -InputObject $env:GROK_WINDOW_REQUEST
    Remove-Item Env:GROK_WINDOW_REQUEST
    Invoke-GrokWindow $request
}
