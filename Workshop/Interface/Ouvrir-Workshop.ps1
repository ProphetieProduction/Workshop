# Lanceur unique du Workshop (raccourci du bureau " The Workshop.lnk " -> Ouvrir-Workshop.vbs -> ce script, cache).
# 1) demarre le serveur s'il ne repond pas sur /api/ping (meme logique que Lancer.bat) ;
# 2) si une fenetre Chrome " le Workshop " existe : la restaure et la met au premier plan ;
# 3) sinon ouvre le Workshop dans Chrome en mode application (--app), repli : navigateur par defaut.
# Fichier en ASCII seulement (PowerShell 5.1 lit un .ps1 sans BOM en ANSI).
param(
  [string]$Url = 'http://localhost:48000/',
  [string]$Motif = ''   # regex du titre de fenetre ; vide = defaut ci-dessous
)
$ErrorActionPreference = 'Stop'
$point = [char]0x00B7
if (-not $Motif) { $Motif = "^(.+ $point )?(L'Atelier|Le Workshop|The Workshop)( - Google Chrome)?$" }  # « L'Atelier » = ancien titre d'onglet, encore reconnu (repli) ; onglet normal
$ici = Split-Path -Parent $MyInvocation.MyCommand.Path
$ping = 'http://127.0.0.1:48000/api/ping'

function Test-Serveur { try { (Invoke-WebRequest $ping -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false } }

if (-not (Test-Serveur)) {
  Start-Process node -ArgumentList 'serveur.js' -WorkingDirectory $ici -WindowStyle Hidden
  $ok = $false
  for ($i = 0; $i -lt 15; $i++) { Start-Sleep -Seconds 1; if (Test-Serveur) { $ok = $true; break } }
  if (-not $ok) {
    (New-Object -ComObject WScript.Shell).Popup("Le serveur du Workshop ne repond pas (port 48000). Node.js est-il installe ? Voir LISEZMOI.md.", 0, "Workshop", 48) | Out-Null
    exit 1
  }
}

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class FenetreWorkshop {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr x);
  public static List<KeyValuePair<IntPtr, string>> Lister(HashSet<uint> pids) {
    var r = new List<KeyValuePair<IntPtr, string>>();
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!pids.Contains(pid)) return true;
      var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
      if (sb.Length > 0) r.Add(new KeyValuePair<IntPtr, string>(h, sb.ToString()));
      return true;
    }, IntPtr.Zero);
    return r;
  }
  public static void Amener(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);      // SW_RESTORE
    else ShowWindow(h, 5);                  // SW_SHOW
    keybd_event(0x12, 0, 0, UIntPtr.Zero);  // Alt enfonce puis relache : Windows permet alors SetForegroundWindow
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
  }
}
'@

function Get-FenetresWorkshop {
  $pids = New-Object 'System.Collections.Generic.HashSet[uint32]'
  Get-Process chrome -ErrorAction SilentlyContinue | ForEach-Object { [void]$pids.Add([uint32]$_.Id) }
  if ($pids.Count -eq 0) { return @() }
  @([FenetreWorkshop]::Lister($pids) | Where-Object { $_.Value -match $Motif })
}

$f = Get-FenetresWorkshop
if ($f.Count -gt 0) { [FenetreWorkshop]::Amener($f[0].Key); exit 0 }

$chrome = $null
foreach ($cle in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
  try { $v = (Get-ItemProperty $cle -ErrorAction Stop).'(default)'; if ($v -and (Test-Path $v)) { $chrome = $v; break } } catch { }
}
if ($chrome) {
  Start-Process $chrome -ArgumentList "--app=$Url"
  # Chrome deja lance rend la main tout de suite : on attend la fenetre pour la ramener devant.
  for ($i = 0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 250; $f = Get-FenetresWorkshop; if ($f.Count -gt 0) { [FenetreWorkshop]::Amener($f[0].Key); break } }
} else {
  Start-Process $Url
}
