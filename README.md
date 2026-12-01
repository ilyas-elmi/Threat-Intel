# 🛰️ Threat Intel: Local Cyber Threat Intelligence Dashboard

## Overview
Threat Intel is a lightweight **Windows dashboard** that pulls the latest **cyber security news, government advisories, actively exploited vulnerabilities and ransomware leak-site claims** into one page. Instead of checking a dozen sites every morning, it collects **27 public sources** every 30 minutes, groups stories that several outlets are covering, and ranks them by **coverage, severity and recency**.

It runs entirely on your own PC. It only downloads public feeds and sends nothing anywhere.

## Technologies Used
- **PowerShell 5.1** (feed collection, parsing and scheduling)
- **RSS / Atom feeds** (news outlets, research teams, government)
- **CISA Known Exploited Vulnerabilities (KEV)** JSON feed
- **Ransomware.live** (ransomware victim claims)
- **Windows Task Scheduler** (automatic refresh)
- **HTML, CSS & JavaScript** (dashboard UI, no frameworks or dependencies)
- **Microsoft Edge** app mode (runs like a desktop app)

## How It Works
- A **scheduled task** runs `collect.ps1` every **30 minutes** and at logon.
- The collector downloads every feed in `sources.json`, cleans the text, normalises dates and keeps **14 days** of stories.
- Stories about the same event from different outlets are **grouped together** and **auto-tagged** (ransomware, data breach, vulnerability, nation-state etc).
- Results are written to `app\data.js`, which the dashboard picks up automatically without a reload.
- The **Threat Intel** shortcut opens the dashboard in its own Edge window and triggers a fresh collection.

## Key Features
✔️ **Top stories** ranked by how many outlets are covering them, how severe and how recent.  
✔️ **Auto-tagging** into 10 categories: Actively exploited, Ransomware, Data breach, Cyberattack, Vulnerability, Malware, Phishing & scams, Nation-state, Arrests & law, AI.  
✔️ **Actively exploited panel** showing the newest additions to the **CISA KEV** catalogue.  
✔️ **Ransomware victims panel** with the latest leak-site claims.  
✔️ **Trending this week** and **source health** panels (see which feeds are live).  
✔️ **Search** across stories, CVEs, threat actors and companies (press `/`).  
✔️ Filter by **time range** (24h to 14 days) and **source type**, plus **unread** and **saved** tracking.

## Sources
| Type | Sources |
|---|---|
| **News** | The Hacker News, BleepingComputer, Krebs on Security, The Record, SecurityWeek, Dark Reading, The Register, Ars Technica, Help Net Security, Infosecurity Magazine, DataBreaches.net, Graham Cluley, Schneier on Security |
| **Government** | CISA Advisories, UK NCSC, CISA KEV |
| **Research** | Microsoft Security, Google Threat Intel, Cisco Talos, Unit 42, Check Point Research, ESET WeLiveSecurity, SANS ISC |
| **Community** | Hacker News (YC), filtered to security stories |
| **Mainstream** | BBC Technology, Google News |
| **Ransomware** | Ransomware.live |

Sources can be added or removed by editing `sources.json`.

## Installation
**Requirements:** Windows 10 or 11. PowerShell 5.1 and Microsoft Edge are built in. No admin rights needed.

1. Download this repo (**Code > Download ZIP**) and extract it somewhere permanent, for example `Documents\ThreatIntel`. Don't leave it in Downloads, as the app runs from this folder.
2. Right-click `install.ps1` and choose **Run with PowerShell**.
3. Open **Threat Intel** from the Desktop or Start Menu. The first load takes about a minute while it fetches the news.

If Windows blocks the script, run this once in PowerShell from the app folder, then try again:
```powershell
Get-ChildItem -Recurse | Unblock-File
```

## Uninstall
Run this in PowerShell, then delete the app folder:
```powershell
Unregister-ScheduledTask -TaskName 'Threat Intel Collector' -Confirm:$false
Remove-Item "$([Environment]::GetFolderPath('Desktop'))\Threat Intel.lnk", "$([Environment]::GetFolderPath('Programs'))\Threat Intel.lnk"
```

## Project Structure
| File | Purpose |
|---|---|
| `collect.ps1` | Downloads and parses all feeds, builds `app\data.js` |
| `sources.json` | List of feeds |
| `install.ps1` | Creates the icon, scheduled task and shortcuts |
| `open.ps1` | Opens the dashboard and triggers a refresh |
| `app\` | Dashboard UI (HTML, CSS, JavaScript) |

## Skills Demonstrated
✅ **Threat Intelligence**: Aggregating and triaging OSINT from news, vendor research, government and ransomware sources.  
✅ **Vulnerability Management**: Tracking actively exploited CVEs via the **CISA KEV** catalogue.  
✅ **PowerShell Automation**: Feed parsing, data normalisation and scheduled collection.  
✅ **Front-end Development**: Building a responsive dashboard with no external dependencies.

## Future Enhancements
- **Company watchlist** to flag stories mentioning specific organisations or suppliers.
- **Desktop notifications** for new actively exploited vulnerabilities.

## Architecture Diagram
```mermaid
graph TD
    A["Task Scheduler (every 30 min + logon)"] -->|Runs| B["collect.ps1"]
    S["sources.json"] -->|Feed list| B
    B -->|RSS / Atom| C["News, Research & Gov feeds"]
    B -->|JSON| D["CISA KEV"]
    B -->|RSS| E["Ransomware.live"]
    B -->|Group, tag, rank| F["app/data.js + cache.json"]
    F -->|Loaded by| G["Dashboard (Edge app window)"]
    H["Threat Intel shortcut"] -->|open.ps1| G
```

> **Note:** Ransomware entries are claims posted by criminal groups and may be false or exaggerated.
