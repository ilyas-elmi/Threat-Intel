#requires -version 5.1
<#
  Threat Intel collector
  ----------------------
  Downloads public security news feeds (RSS/Atom), the CISA Known Exploited
  Vulnerabilities list and the ransomware.live victim feed, merges them with
  the local cache and writes app\data.js for the dashboard to display.

  It only DOWNLOADS public feeds. Nothing about you or your PC is uploaded.
  Sources are listed in sources.json next to this script.
#>

$ErrorActionPreference = 'Continue'
$ProgressPreference    = 'SilentlyContinue'

$Root        = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir      = Join-Path $Root 'app'
$CachePath   = Join-Path $Root 'cache.json'
$LogPath     = Join-Path $Root 'collector.log'
$SourcesPath = Join-Path $Root 'sources.json'

$KeepDays       = 14    # how long news stories are kept
$RansomKeepDays = 10    # how long ransomware victim claims are kept
$KevRecentDays  = 45    # "recently added" window for CISA KEV
$MaxPerSource   = 50    # max stories taken from one feed per run
$MaxItems       = 2500
$UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ThreatIntelReader/1.0'

# Only one copy runs at a time (scheduled task + "open app" could overlap)
$mutex = New-Object System.Threading.Mutex($false, 'Local\ThreatIntelCollector')
$haveLock = $false
try { $haveLock = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $haveLock = $true }
if (-not $haveLock) { exit 0 }

Add-Type -AssemblyName System.Web.Extensions
$Json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Json.MaxJsonLength  = [int]::MaxValue
$Json.RecursionLimit = 100
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Inv  = [Globalization.CultureInfo]::InvariantCulture

try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13 }
catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }

$NowUtc = [DateTime]::UtcNow

# ---------------------------------------------------------------- helpers

function Write-Log([string]$m) {
  try {
    if ((Test-Path $LogPath) -and ((Get-Item $LogPath).Length -gt 512KB)) {
      $tail = Get-Content $LogPath -Tail 400
      [IO.File]::WriteAllLines($LogPath, $tail, $Utf8)
    }
    [IO.File]::AppendAllText($LogPath, ("{0}  {1}`r`n" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m), $Utf8)
  } catch {}
}

function Get-Val($d, [string]$k) { if ($d -and $d.ContainsKey($k)) { return $d[$k] } return $null }

function ConvertTo-Iso([DateTime]$d) { return $d.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ', $Inv) }

function Get-Hash([string]$s) {
  $sha = [System.Security.Cryptography.SHA1]::Create()
  $b = $sha.ComputeHash($Utf8.GetBytes($s))
  return (-join ($b[0..7] | ForEach-Object { $_.ToString('x2') }))
}

function Get-NormName([string]$s) { return (($s.ToLower() -replace '^the\s+', '') -replace '[^a-z0-9]', '') }

function Get-Bytes([string]$url) {
  $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 25 -UserAgent $UA -ErrorAction Stop
  $ms = $r.RawContentStream
  $ms.Position = 0
  return ,$ms.ToArray()
}

function Read-Xml([byte[]]$bytes) {
  $settings = New-Object System.Xml.XmlReaderSettings
  $settings.DtdProcessing   = [System.Xml.DtdProcessing]::Ignore
  $settings.XmlResolver     = $null
  $settings.CheckCharacters = $false
  $doc = New-Object System.Xml.XmlDocument
  $doc.XmlResolver = $null
  try {
    $ms = New-Object System.IO.MemoryStream(,$bytes)
    $rd = [System.Xml.XmlReader]::Create($ms, $settings)
    try { $doc.Load($rd) } finally { $rd.Close() }
  } catch {
    # Repair common feed problems: control chars and HTML-only entities like &nbsp;
    $text = $Utf8.GetString($bytes).TrimStart([char]0xFEFF)
    $text = [regex]::Replace($text, '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')
    $text = [regex]::Replace($text, '&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)', '&amp;')
    $doc = New-Object System.Xml.XmlDocument
    $doc.XmlResolver = $null
    $sr = New-Object System.IO.StringReader($text)
    $rd = [System.Xml.XmlReader]::Create($sr, $settings)
    try { $doc.Load($rd) } finally { $rd.Close() }
  }
  return $doc
}

function Get-FirstText($node, [string[]]$locals) {
  foreach ($l in $locals) {
    foreach ($c in $node.ChildNodes) {
      if ($c.NodeType -eq 'Element' -and $c.LocalName -eq $l -and $c.InnerText.Trim()) { return $c.InnerText }
    }
  }
  return ''
}

function Get-CleanText([string]$s) {
  if (-not $s) { return '' }
  $s = [regex]::Replace($s, '(?is)<(script|style)[^>]*>.*?</\1>', ' ')
  $s = [regex]::Replace($s, '(?s)<[^>]+>', ' ')
  $s = [System.Net.WebUtility]::HtmlDecode($s)
  $s = [System.Net.WebUtility]::HtmlDecode($s)
  $s = [regex]::Replace($s, '(?s)<[^>]+>', ' ')
  $s = [regex]::Replace($s, '(?i)\s*The post .{0,400}? appeared first on .{0,120}$', '')
  $s = [regex]::Replace($s, '(?i)\s*(Read more|Continue reading)\s*(\.\.\.|&hellip;)?\s*$', '')
  $s = [regex]::Replace($s, '[ \s]+', ' ').Trim()
  return $s
}

function Get-Short([string]$s, [int]$max) {
  if (-not $s -or $s.Length -le $max) { return $s }
  $cut = $s.Substring(0, $max)
  $sp = $cut.LastIndexOf(' ')
  if ($sp -gt ($max * 0.6)) { $cut = $cut.Substring(0, $sp) }
  return ($cut.TrimEnd(' ', ',', ';', ':', '-') + '...')
}

$Months = @{ jan=1; feb=2; mar=3; apr=4; may=5; jun=6; jul=7; aug=8; sep=9; oct=10; nov=11; dec=12 }
$Zones  = @{ ut=0; utc=0; gmt=0; z=0; est=-300; edt=-240; cst=-360; cdt=-300; mst=-420; mdt=-360; pst=-480; pdt=-420; bst=60; cet=60; cest=120 }

function ConvertFrom-FeedDate([string]$s) {
  if (-not $s) { return $null }
  $s = $s.Trim()
  # RFC 822 style: "Tue, 17 Nov 2026 16:08:39 +0000"
  $m = [regex]::Match($s, '^(?:[A-Za-z]{3,9},?\s*)?(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{2}:?\d{2}|[A-Za-z]{1,5})?')
  if ($m.Success) {
    $mon = $Months[$m.Groups[2].Value.Substring(0, 3).ToLower()]
    if ($mon) {
      try {
        $yr = [int]$m.Groups[3].Value; if ($yr -lt 100) { $yr += 2000 }
        $sec = 0; if ($m.Groups[6].Success) { $sec = [int]$m.Groups[6].Value }
        $dt = New-Object DateTime($yr, $mon, [int]$m.Groups[1].Value, [int]$m.Groups[4].Value, [int]$m.Groups[5].Value, $sec, ([DateTimeKind]::Utc))
        $off = 0; $z = $m.Groups[7].Value
        $zm = [regex]::Match($z, '^([+-])(\d{2}):?(\d{2})$')
        if ($zm.Success) {
          $off = [int]$zm.Groups[2].Value * 60 + [int]$zm.Groups[3].Value
          if ($zm.Groups[1].Value -eq '-') { $off = -$off }
        } elseif ($z -and $Zones.ContainsKey($z.ToLower())) { $off = $Zones[$z.ToLower()] }
        return $dt.AddMinutes(-$off)
      } catch {}
    }
  }
  # ISO 8601 and anything else .NET understands
  $dto = [DateTimeOffset]::MinValue
  if ([DateTimeOffset]::TryParse($s, $Inv, [Globalization.DateTimeStyles]::AssumeUniversal, [ref]$dto)) { return $dto.UtcDateTime }
  return $null
}

function Find-Image($node, [string]$html) {
  $bad = 'feedburner|pixel|gravatar|\.gif(\?|$)|1x1|spacer|emoji|wp-includes|/avatar'
  foreach ($c in $node.SelectNodes('.//*')) {
    $ln = $c.LocalName
    if (($ln -eq 'content' -or $ln -eq 'thumbnail') -and $c.NamespaceURI -like '*mrss*') {
      $u = $c.GetAttribute('url'); $t = $c.GetAttribute('type'); $md = $c.GetAttribute('medium')
      if ($u -match '^https?://' -and $u -notmatch $bad -and (-not $t -or $t -like 'image/*') -and (-not $md -or $md -eq 'image')) { return $u }
    }
    if ($ln -eq 'enclosure' -or ($ln -eq 'link' -and $c.GetAttribute('rel') -eq 'enclosure')) {
      $u = $c.GetAttribute('url'); if (-not $u) { $u = $c.GetAttribute('href') }
      if ($u -match '^https?://' -and $c.GetAttribute('type') -like 'image/*' -and $u -notmatch $bad) { return $u }
    }
  }
  if ($html) {
    foreach ($mm in [regex]::Matches($html, '(?i)<img[^>]+?src\s*=\s*["'']([^"'']+)["'']')) {
      $u = [System.Net.WebUtility]::HtmlDecode($mm.Groups[1].Value)
      if ($u -match '^https?://' -and $u -notmatch $bad) { return $u }
    }
  }
  return ''
}

$SecRe = '(?i)cyber|hack|breach|ransom|malware|phish|scam|fraud|spyware|vulnerab|exploit|password|data leak|leaked|security|surveillance|ddos|stolen|privacy|spy\b|spies'

function Read-Feed($doc, $src, $directNames) {
  $out  = New-Object System.Collections.ArrayList
  $kind = Get-Val $src 'kind'
  $nodes = $doc.SelectNodes("//*[local-name()='item' or local-name()='entry']")
  foreach ($it in $nodes) {
    if ($out.Count -ge $MaxPerSource) { break }
    $title = Get-CleanText (Get-FirstText $it @('title'))
    if (-not $title) { continue }

    $link = ''
    foreach ($c in $it.ChildNodes) {
      if ($c.NodeType -ne 'Element' -or $c.LocalName -ne 'link') { continue }
      $href = $c.GetAttribute('href')
      if ($href) {
        $rel = $c.GetAttribute('rel')
        if (-not $rel -or $rel -eq 'alternate') { $link = $href; break }
      } elseif ($c.InnerText.Trim()) { $link = $c.InnerText.Trim(); break }
    }
    if (-not $link) { $g = (Get-FirstText $it @('guid', 'id')).Trim(); if ($g -match '^https?://') { $link = $g } }
    if ($link -notmatch '^https?://') { continue }

    $rawSum = Get-FirstText $it @('description', 'summary', 'encoded', 'content')
    $summary = Get-Short (Get-CleanText $rawSum) 700
    if ($summary -eq $title) { $summary = '' }

    $srcName = $src['name']; $via = ''
    if ($kind -eq 'googlenews') {
      $outlet = (Get-FirstText $it @('source')).Trim()
      if ($outlet) {
        $n = Get-NormName $outlet
        if ($directNames | Where-Object { $_ -eq $n -or ($n.Length -gt 5 -and ($_.StartsWith($n) -or $n.StartsWith($_))) }) { continue }
        if ($title.EndsWith(" - $outlet")) { $title = $title.Substring(0, $title.Length - $outlet.Length - 3).Trim() }
        $srcName = $outlet; $via = 'Google News'
      }
      $summary = ''
    }
    if ((Get-Val $src 'filter') -eq 'security' -and ("$title $summary" -notmatch $SecRe)) { continue }

    $d = ConvertFrom-FeedDate (Get-FirstText $it @('pubDate', 'published', 'updated', 'date', 'issued'))
    if ($d -and $d -gt $NowUtc.AddHours(1)) { $d = $NowUtc }

    $img = Find-Image $it ((Get-FirstText $it @('encoded', 'content', 'description', 'summary')))
    $comments = ''
    if ($src['type'] -eq 'community') { $comments = (Get-FirstText $it @('comments')).Trim() }

    $item = @{
      id       = (Get-Hash ($link.ToLower() -replace '[?#].*$', '' -replace '/+$', ''))
      title    = $title
      link     = $link
      source   = $srcName
      type     = $src['type']
      date     = $(if ($d) { ConvertTo-Iso $d } else { '' })
      summary  = $summary
      image    = $img
      comments = $comments
      via      = $via
    }
    [void]$out.Add($item)
  }
  return ,$out
}

function Read-Ransom($doc) {
  $out = New-Object System.Collections.ArrayList
  foreach ($it in $doc.SelectNodes("//*[local-name()='item']")) {
    $title = Get-CleanText (Get-FirstText $it @('title'))
    $m = [regex]::Match($title, '([\p{L}\p{N}][\p{L}\p{N} ._\-]*?)\s+has just published a new victim\s*:\s*(.+)$')
    if (-not $m.Success) { continue }
    $link = (Get-FirstText $it @('link')).Trim()
    $d = ConvertFrom-FeedDate (Get-FirstText $it @('pubDate'))
    if (-not $d) { $d = $NowUtc }
    [void]$out.Add(@{
      id      = (Get-Hash "$($m.Groups[1].Value)|$($m.Groups[2].Value)")
      group   = $m.Groups[1].Value.Trim()
      victim  = $m.Groups[2].Value.Trim()
      country = (Get-FirstText $it @('category')).Trim()
      date    = (ConvertTo-Iso $d)
      link    = $link
      summary = (Get-Short (Get-CleanText (Get-FirstText $it @('description'))) 320)
    })
  }
  return ,$out
}

function Read-Kev([byte[]]$bytes) {
  $obj = $Json.DeserializeObject($Utf8.GetString($bytes).TrimStart([char]0xFEFF))
  $vulns = $obj['vulnerabilities']
  $cut = $NowUtc.AddDays(-$KevRecentDays).ToString('yyyy-MM-dd', $Inv)
  $ids = New-Object System.Collections.ArrayList
  $recent = New-Object System.Collections.ArrayList
  foreach ($v in $vulns) {
    [void]$ids.Add($v['cveID'])
    if ([string]$v['dateAdded'] -ge $cut) {
      [void]$recent.Add(@{
        cve       = $v['cveID']
        vendor    = $v['vendorProject']
        product   = $v['product']
        name      = $v['vulnerabilityName']
        added     = $v['dateAdded']
        due       = $v['dueDate']
        ransomware= $v['knownRansomwareCampaignUse']
        summary   = (Get-Short ([string]$v['shortDescription']) 420)
      })
    }
  }
  $sorted = @($recent | Sort-Object -Property @{ Expression = { $_['added'] }; Descending = $true }, @{ Expression = { $_['cve'] }; Descending = $true })
  return @{ recent = $sorted; ids = $ids; total = $ids.Count; catalogVersion = (Get-Val $obj 'catalogVersion') }
}

# ---------------------------------------------------------------- load cache + sources

$cache = $null
if (Test-Path $CachePath) {
  try { $cache = $Json.DeserializeObject([IO.File]::ReadAllText($CachePath, $Utf8)) } catch { Write-Log "Cache unreadable, starting fresh: $($_.Exception.Message)" }
}
$oldItems = @{}; $oldRansom = @{}; $oldHealth = @{}; $oldKev = $null
if ($cache) {
  foreach ($i in @(Get-Val $cache 'items'))  { if ($i) { $oldItems[$i['id']] = $i } }
  foreach ($r in @(Get-Val $cache 'ransom')) { if ($r) { $oldRansom[$r['id']] = $r } }
  foreach ($h in @(Get-Val $cache 'sources')) { if ($h) { $oldHealth[$h['name']] = $h } }
  $oldKev = Get-Val $cache 'kev'
}

$sources = $Json.DeserializeObject([IO.File]::ReadAllText($SourcesPath, $Utf8))
$directNames = @($sources | Where-Object { -not (Get-Val $_ 'kind') } | ForEach-Object { Get-NormName $_['name'] })

# ---------------------------------------------------------------- fetch

$runStart = [Diagnostics.Stopwatch]::StartNew()
$fresh = New-Object System.Collections.ArrayList
$newRansom = $null; $newKev = $null
$health = New-Object System.Collections.ArrayList
$okCount = 0

foreach ($src in $sources) {
  $name = $src['name']; $kind = Get-Val $src 'kind'
  $sw = [Diagnostics.Stopwatch]::StartNew(); $count = 0; $err = ''
  try {
    $bytes = Get-Bytes $src['url']
    switch ($kind) {
      'kev'        { $newKev = Read-Kev $bytes; $count = $newKev['recent'].Count }
      'ransomware' { $newRansom = Read-Ransom (Read-Xml $bytes); $count = $newRansom.Count }
      default {
        $items = Read-Feed (Read-Xml $bytes) $src $directNames
        foreach ($i in $items) { [void]$fresh.Add($i) }
        $count = $items.Count
      }
    }
  } catch {
    $err = $_.Exception.Message
    if ($err.Length -gt 160) { $err = $err.Substring(0, 160) }
  }
  $ok = (-not $err)
  if ($ok) { $okCount++ }
  $prev = $oldHealth[$name]
  [void]$health.Add(@{
    name   = $name
    type   = $src['type']
    ok     = $ok
    count  = $count
    ms     = [int]$sw.ElapsedMilliseconds
    error  = $err
    lastOk = $(if ($ok) { ConvertTo-Iso $NowUtc } elseif ($prev) { Get-Val $prev 'lastOk' } else { '' })
  })
  if (-not $ok) { Write-Log "FAIL  $name : $err" }
}

# ---------------------------------------------------------------- merge

$nowIso = ConvertTo-Iso $NowUtc
$cutIso = ConvertTo-Iso $NowUtc.AddDays(-$KeepDays)
$merged = @{}
foreach ($k in $oldItems.Keys) { $merged[$k] = $oldItems[$k] }
foreach ($i in $fresh) {
  $prev = $merged[$i['id']]
  if ($prev) {
    $i['seen'] = Get-Val $prev 'seen'
    if (-not $i['date']) { $i['date'] = Get-Val $prev 'date' }
  }
  if (-not $i['seen']) { $i['seen'] = $nowIso }
  if (-not $i['date']) { $i['date'] = $i['seen'] }
  $merged[$i['id']] = $i
}
$items = @($merged.Values | Where-Object { [string]$_['date'] -ge $cutIso } |
           Sort-Object -Property @{ Expression = { $_['date'] }; Descending = $true } |
           Select-Object -First $MaxItems)

$rCut = ConvertTo-Iso $NowUtc.AddDays(-$RansomKeepDays)
$rMerged = @{}
foreach ($k in $oldRansom.Keys) { $rMerged[$k] = $oldRansom[$k] }
if ($newRansom) { foreach ($r in $newRansom) { $rMerged[$r['id']] = $r } }
$ransom = @($rMerged.Values | Where-Object { [string]$_['date'] -ge $rCut } |
            Sort-Object -Property @{ Expression = { $_['date'] }; Descending = $true } |
            Select-Object -First 1500)

$kev = $(if ($newKev) { $newKev } elseif ($oldKev) { $oldKev } else { @{ recent = @(); ids = @(); total = 0 } })

# ---------------------------------------------------------------- write

$data = @{
  generated       = $nowIso
  intervalMinutes = 30
  items           = $items
  ransom          = $ransom
  kev             = $kev
  sources         = $health
}
function ConvertTo-Plain($o) {
  # Strip PowerShell wrappers so the .NET JSON serializer sees plain objects
  if ($null -eq $o) { return $null }
  if ($o -is [System.Management.Automation.PSObject]) { $o = $o.psobject.BaseObject }
  if ($o -is [string] -or $o -is [ValueType]) { return $o }
  if ($o -is [System.Collections.IDictionary]) {
    $d = New-Object 'System.Collections.Generic.Dictionary[string,object]'
    foreach ($k in $o.Keys) {
      $v = ConvertTo-Plain $o[$k]
      if ($null -ne $v) { $v = $v.psobject.BaseObject }
      $d[[string]$k] = $v
    }
    return $d
  }
  if ($o -is [System.Collections.IEnumerable]) {
    $l = New-Object 'System.Collections.Generic.List[object]'
    foreach ($x in $o) {
      $v = ConvertTo-Plain $x
      if ($null -ne $v) { $v = $v.psobject.BaseObject }
      $l.Add($v)
    }
    return ,$l
  }
  return [string]$o
}
$jsonText = $Json.Serialize((ConvertTo-Plain $data))

try {
  $tmp = Join-Path $AppDir 'data.js.tmp'
  [IO.File]::WriteAllText($tmp, "window.TI_DATA = $jsonText;", $Utf8)
  Move-Item -Path $tmp -Destination (Join-Path $AppDir 'data.js') -Force
  $tmpC = "$CachePath.tmp"
  [IO.File]::WriteAllText($tmpC, $jsonText, $Utf8)
  Move-Item -Path $tmpC -Destination $CachePath -Force
} catch { Write-Log "WRITE FAILED: $($_.Exception.Message)" }

Write-Log ("OK    {0}/{1} sources, {2} fresh items, {3} stored, {4} ransomware, {5} KEV recent, {6:n1}s" -f `
  $okCount, $sources.Count, $fresh.Count, $items.Count, $ransom.Count, @($kev['recent']).Count, $runStart.Elapsed.TotalSeconds)

$mutex.ReleaseMutex()
