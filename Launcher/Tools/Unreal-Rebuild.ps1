# Rebuild an Unreal project's editor target with the editor closed, then reopen it.
# Usage: powershell -NoProfile -File Launcher/Tools/Unreal-Rebuild.ps1 -Project <path\to\Game.uproject>
# Closes the editor gracefully; if it is still open after 60 s (for example a save prompt), stops without forcing it.
param(
  [Parameter(Mandatory=$true)][string]$Project,
  [string]$Engine = "$env:ProgramFiles\Epic Games\UE_5.9\Engine",
  [switch]$NoReopen
)
$ErrorActionPreference = 'Stop'
$Project = (Resolve-Path -LiteralPath $Project).Path
if ([IO.Path]::GetExtension($Project) -ne '.uproject') { throw "Not a .uproject: $Project" }
$dir = Split-Path -Parent $Project
$targets = @(Get-ChildItem -LiteralPath (Join-Path $dir 'Source') -Filter '*Editor.Target.cs' -File -ErrorAction SilentlyContinue)
$target = if ($targets.Count -eq 1) { $targets[0].Name -replace '\.Target\.cs$', '' } else { [IO.Path]::GetFileNameWithoutExtension($Project) + 'Editor' }

function Get-ProjectEditors {
  $needle = $Project.Replace('/', '\').ToLowerInvariant()
  $leaf = [IO.Path]::GetFileName($Project).ToLowerInvariant()
  ,@(Get-CimInstance Win32_Process -Filter "Name='UnrealEditor.exe'" | Where-Object {
    $cmd = ([string]$_.CommandLine).Replace('/', '\').ToLowerInvariant()
    $cmd.Contains($needle) -or ($cmd.Contains($leaf) -and -not $cmd.Contains('\' + $leaf))
  })
}

$editors = Get-ProjectEditors
foreach ($e in $editors) {
  $p = Get-Process -Id $e.ProcessId -ErrorAction SilentlyContinue
  if ($p) { [void]$p.CloseMainWindow() }
}
if ($editors.Count) {
  $deadline = (Get-Date).AddSeconds(60)
  while ((Get-Date) -lt $deadline -and @($editors | Where-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }).Count) { Start-Sleep -Seconds 2 }
  $alive = @($editors | Where-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue })
  if ($alive.Count) {
    Write-Output "The editor is still open after 60 s (a save prompt?). Left running; nothing was built or closed by force."
    exit 2
  }
  Write-Output "Editor closed."
}

$started = Get-Date
& (Join-Path $Engine 'Build\BatchFiles\Build.bat') $target Win64 Development "-Project=$Project" -WaitMutex
$code = $LASTEXITCODE
if ($code) { Write-Output "Build of $target failed (exit $code)." }
if (-not $code) { Write-Output "Build of $target succeeded." }
Get-ChildItem -LiteralPath (Join-Path $dir 'Binaries\Win64') -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -like 'UnrealEditor-*.dll' -or $_.Name -like 'UnrealEditor-*.pdb' } |
  ForEach-Object { "{0}  {1}" -f $_.Name, $_.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss') }

if (-not $NoReopen) {
  Start-Process -FilePath (Join-Path $Engine 'Binaries\Win64\UnrealEditor.exe') -ArgumentList ('"' + $Project + '"') -WorkingDirectory $dir | Out-Null
  $deadline = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $deadline -and -not (Get-ProjectEditors).Count) { Start-Sleep -Seconds 3 }
  $open = Get-ProjectEditors
  if (-not $open.Count) { Write-Output "Editor did not start."; exit 3 }
  if ($code) { exit $code }
  Write-Output "Editor reopened (process $($open[0].ProcessId))."
}
