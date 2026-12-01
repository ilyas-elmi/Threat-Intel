#requires -version 5.1
<#
  Threat Intel installer (no admin needed)
  - draws the app icon
  - registers a scheduled task that runs collect.ps1 every 30 minutes (and at logon)
  - creates Desktop + Start Menu shortcuts that open the app in its own Edge window
#>
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$App  = Join-Path $Root 'app'

# ---------------------------------------------------------------- icon
Add-Type -AssemblyName System.Drawing
function New-IconPng([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap($s, $s)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $r = [int]($s * 0.22)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, $r, $r, 180, 90); $path.AddArc($s - $r - 1, 0, $r, $r, 270, 90)
  $path.AddArc($s - $r - 1, $s - $r - 1, $r, $r, 0, 90); $path.AddArc(0, $s - $r - 1, $r, $r, 90, 90); $path.CloseFigure()
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point(0, 0)), (New-Object System.Drawing.Point($s, $s)), [System.Drawing.Color]::FromArgb(255, 14, 26, 48), [System.Drawing.Color]::FromArgb(255, 5, 9, 18))
  $g.FillPath($bg, $path)
  $c = $s / 2.0
  $teal = [System.Drawing.Color]::FromArgb(255, 62, 230, 196)
  foreach ($k in @(@(0.36, 0.075, 255), @(0.24, 0.05, 150), @(0.12, 0.04, 100))) {
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb($k[2], 62, 230, 196), [float]([Math]::Max(1, $s * $k[1])))
    $rr = $s * $k[0]; $g.DrawEllipse($pen, [float]($c - $rr), [float]($c - $rr), [float]($rr * 2), [float]($rr * 2))
  }
  $rr = $s * 0.36
  $sweep = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(110, 62, 230, 196))
  $g.FillPie($sweep, [float]($c - $rr), [float]($c - $rr), [float]($rr * 2), [float]($rr * 2), -90, 70)
  $red = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 59, 92))
  $d = [Math]::Max(3, $s * 0.13)
  $g.FillEllipse($red, [float]($c + $s * 0.13), [float]($c - $s * 0.27), [float]$d, [float]$d)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  return ,$ms.ToArray()
}
$sizes = 16, 24, 32, 48, 64, 256
$pngs = @{}; foreach ($s in $sizes) { $pngs[$s] = New-IconPng $s }
[IO.File]::WriteAllBytes((Join-Path $App 'icon.png'), (New-IconPng 64))
$ico = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ico)
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
foreach ($s in $sizes) {
  $b = $pngs[$s]; $dim = $(if ($s -ge 256) { 0 } else { $s })
  $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]$b.Length); $bw.Write([UInt32]$offset)
  $offset += $b.Length
}
foreach ($s in $sizes) { $bw.Write($pngs[$s]) }
$bw.Flush()
$IconPath = Join-Path $Root 'ThreatIntel.ico'
[IO.File]::WriteAllBytes($IconPath, $ico.ToArray())
Write-Host "Icon created"

# ---------------------------------------------------------------- scheduled task
$TaskName = 'Threat Intel Collector'
$collect = Join-Path $Root 'collect.ps1'
$action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" `
  -Argument "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$collect`"" -WorkingDirectory $Root
$t1 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30)
$t2 = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew -RunOnlyIfNetworkAvailable
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $t1, $t2 -Settings $settings -Principal $principal `
  -Description 'Downloads public cyber security news feeds for the Threat Intel dashboard. Read-only, uploads nothing.' -Force | Out-Null
Write-Host "Scheduled task registered: $TaskName"

# ---------------------------------------------------------------- shortcuts
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path $edge)) { $edge = 'C:\Program Files\Microsoft\Edge\Application\msedge.exe' }
$launcher = Join-Path $Root 'open.ps1'
$ws = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Threat Intel.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Threat Intel.lnk')
)
foreach ($lnk in $targets) {
  $sc = $ws.CreateShortcut($lnk)
  $sc.TargetPath = "$env:WINDIR\System32\conhost.exe"
  $sc.Arguments = "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$launcher`""
  $sc.WorkingDirectory = $Root
  $sc.IconLocation = "$IconPath,0"
  $sc.Description = 'Threat Intel - latest cyber security news in one place'
  $sc.Save()
  Write-Host "Shortcut: $lnk"
}
Write-Host "Done."
