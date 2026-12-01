# Opens the Threat Intel app in its own Edge window, then fetches fresh feeds.
# The page notices the new data by itself within a minute.
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$page = 'file:///' + ((Join-Path $Root 'app\index.html') -replace '\\', '/')
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path $edge)) { $edge = 'C:\Program Files\Microsoft\Edge\Application\msedge.exe' }
Start-Process -FilePath $edge -ArgumentList "--app=`"$page`"", '--window-size=1500,950'
try { Start-ScheduledTask -TaskName 'Threat Intel Collector' -ErrorAction Stop }
catch { & (Join-Path $Root 'collect.ps1') }
