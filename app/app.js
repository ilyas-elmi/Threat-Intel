/* Threat Intel - dashboard logic
   Reads window.TI_DATA (written by collect.ps1 into data.js), groups duplicate
   stories from different outlets, tags them, and renders the page. */
'use strict';
(function () {

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '#';
const store = {
  get(k, d) { try { const v = localStorage.getItem('ti.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('ti.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
};

/* ---------------------------------------------------------- categories */
const TAGS = [
  { id: 'exploited', label: 'Actively exploited', color: '#ff3b5c', re: /zero[- ]?day|0-day|actively exploited|exploited in the wild|in-the-wild|under active (?:attack|exploitation)|exploitation attempts|mass exploitation/i },
  { id: 'ransomware', label: 'Ransomware', color: '#ff6b81', re: /ransomware|\bransom\b|extortion|lockbit|akira|qilin|alphv|blackcat|rhysida|cl0p|\bclop\b|black ?basta|medusa|scattered spider|shinyhunters|8base|hunters international|ransomhub|dragonforce|safepay|interlock|incransom|lynx/i },
  { id: 'breach', label: 'Data breach', color: '#ffa94d', re: /breach|data leak|leaked|\bleaks?\b|stolen data|data theft|exposed (?:data|records|database|info)|records exposed|personal (?:data|information)|customer data|compromised (?:data|accounts|records)|\bhacked\b|data of [\d.,]+/i },
  { id: 'attack', label: 'Cyberattack', color: '#ff8787', re: /cyber ?attack|cyber incident|\bhackers?\b|\bddos\b|outage|disrupt|intrusion|attack on|attacked|compromise/i },
  { id: 'vuln', label: 'Vulnerability', color: '#ffd43b', re: /vulnerab|\bcve-\d{4}|\bflaws?\b|\bbugs?\b|\bpatch(?:es|ed)?\b|security update|remote code|\brce\b|privilege escalation|advisory|advisories/i },
  { id: 'malware', label: 'Malware', color: '#b197fc', re: /malware|trojan|botnet|infostealer|stealer|backdoor|\brat\b|\bloader\b|spyware|\bworm\b|wiper|rootkit|malicious (?:package|extension|app|npm|pypi)|supply[- ]chain/i },
  { id: 'phishing', label: 'Phishing & scams', color: '#63e6be', re: /phish|smishing|vishing|scam|fraud|social engineering|impersonat|fake (?:site|app|login|website)|credential theft|account takeover/i },
  { id: 'nation', label: 'Nation-state', color: '#74c0fc', re: /\bchina\b|chinese|russia|russian|north korea|\bdprk\b|lazarus|kimsuky|\biran(?:ian)?\b|\bapt ?\d+|state[- ]sponsored|state[- ]backed|nation[- ]state|espionage|typhoon\b|fancy bear|cozy bear|sandworm|\bgru\b|\bnsa\b/i },
  { id: 'law', label: 'Arrests & law', color: '#91a7ff', re: /arrest|charged|sentenced|extradit|takedown|taken down|seized|seizure|indict|pleads? guilty|europol|interpol|\bfbi\b|\bdoj\b|sanction|convicted|\bjail|prison|lawsuit|fined?\b|regulator/i },
  { id: 'ai', label: 'AI', color: '#f783ac', re: /\bai\b|\bllms?\b|chatgpt|openai|gemini|claude|deepfake|artificial intelligence|agentic|copilot|prompt injection/i }
];
const TAG = Object.fromEntries(TAGS.map(t => [t.id, t]));
const TYPE_LABEL = { news: 'News', gov: 'Government', research: 'Research', mainstream: 'Mainstream', community: 'Community', ransomware: 'Ransomware' };
const TYPE_RANK = { news: 4, gov: 4, research: 3, mainstream: 2, community: 1 };

const ICON = {
  exploited: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  ransomware: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1.3"/>',
  breach: '<ellipse cx="12" cy="5.5" rx="7" ry="2.8"/><path d="M5 5.5v13c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-13"/><path d="M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/>',
  attack: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
  vuln: '<path d="M9 9V7a3 3 0 0 1 6 0v2"/><rect x="7" y="9" width="10" height="11" rx="5"/><path d="M12 13v4M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 20l3-2M20 20l-3-2"/>',
  malware: '<circle cx="12" cy="12" r="5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5 19 19M5 19l3.5-3.5M15.5 8.5 19 5"/>',
  phishing: '<path d="M14 3v9a5 5 0 0 1-10 0v-1"/><path d="M4 11 2 13M4 11l2 2"/><circle cx="14" cy="3" r="1.5"/><path d="M17 8h4M17 12h4"/>',
  nation: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/>',
  law: '<path d="M12 3v18M7 21h10M5 7h14"/><path d="M5 7 2 14a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
  ai: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/><path d="M10 10h4v4h-4z"/>',
  none: '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="M9 12l2 2 4-4"/>'
};

const STOP = new Set(('a an the and or but of to in on at by for with from as is are was were be been has have had it its this that these those into over after before about than more most new news says said say report reports reported week weekly via how why what who when where which will can could may might would should not no yes up out off just also amid against under amid across their them they his her you your our we us all any some one two three first last latest update updates warns warn warning alert alerts security cyber cybersecurity attack attacks hackers hacker hacking hacked data threat threats vulnerability vulnerabilities flaw flaws users user company companies firm firms million thousands').split(' '));

/* ---------------------------------------------------------- state */
const state = {
  q: '',
  tag: store.get('tag', ''),
  range: store.get('range', 3),
  stype: store.get('stype', ''),
  sort: store.get('sort', 'new'),
  unread: store.get('unread', false),
  saved: false,
  shown: 30
};
let DATA = null, CLUSTERS = [], KEVSET = new Set(), KEVMAP = new Map(), GEN = '';
let readSet = new Set(store.get('read', []));
let savedSet = new Set(store.get('saved', []));
const prevVisit = store.get('lastVisit', 0);
store.set('lastVisit', Date.now());

/* ---------------------------------------------------------- helpers */
function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : d + 'd ago';
}
function fmtDate(ts) {
  return new Date(ts).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function hue(name) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function initials(name) {
  const w = name.replace(/\(.*?\)/g, '').replace(/^the\s+/i, '').split(/[\s.\-]+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
}
function srcBadge(name) {
  return `<span class="src"><span class="mono-badge" style="--h:${hue(name)}">${esc(initials(name))}</span>${esc(name)}</span>`;
}
function stem(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
function tokens(t) {
  const out = new Set();
  t.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9\- ]+/g, ' ').split(/\s+/).forEach(w => {
    w = w.replace(/^-+|-+$/g, '');
    if (w.length > 2 && !STOP.has(w) && !/^\d{1,3}$/.test(w)) out.add(stem(w));
  });
  return [...out];
}
function tagHtml(ids, max = 4) {
  return ids.slice(0, max).map(id => `<span class="tag${id === 'exploited' ? ' exploit' : ''}" style="--c:${TAG[id].color}">${esc(TAG[id].label)}</span>`).join('');
}
function cover(c, big) {
  const t = c.tags[0] || 'none';
  const col = t === 'none' ? '#3ee6c4' : TAG[t].color;
  const col2 = c.tags[1] ? TAG[c.tags[1]].color : '#5aa9ff';
  const img = c.image ? `<img src="${esc(safeUrl(c.image))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
  return `<div class="cover" style="--c:${col};--c2:${col2}"><svg viewBox="0 0 24 24">${ICON[t] || ICON.none}</svg></div>${img}`;
}

/* ---------------------------------------------------------- processing */
function process(data) {
  KEVSET = new Set((data.kev && data.kev.ids) || []);
  KEVMAP = new Map(((data.kev && data.kev.recent) || []).map(k => [k.cve, k]));
  const items = (data.items || []).map(it => {
    const ts = Date.parse(it.date) || Date.now();
    const text = it.title + ' ' + (it.summary || '').slice(0, 240);
    const cves = [...new Set(((it.title + ' ' + (it.summary || '')).toUpperCase().match(/CVE-\d{4}-\d{4,7}/g)) || [])];
    const tags = TAGS.filter(t => t.re.test(t.id === 'ai' ? it.title : text)).map(t => t.id);
    if (!tags.includes('exploited') && cves.some(c => KEVSET.has(c))) tags.unshift('exploited');
    return Object.assign({}, it, { ts, seenTs: Date.parse(it.seen) || ts, cves, tags, tok: tokens(it.title) });
  });

  // Rare words matter more than common ones when deciding if two headlines are the same story
  const df = new Map();
  items.forEach(it => it.tok.forEach(t => df.set(t, (df.get(t) || 0) + 1)));
  const N = Math.max(items.length, 1);
  const idf = t => Math.log(1 + N / (df.get(t) || 1));
  const commonCut = Math.max(6, N * 0.04);

  items.sort((a, b) => a.ts - b.ts);
  const clusters = [];
  const index = new Map();
  const WINDOW = 3 * 864e5;
  for (const it of items) {
    it.w = new Map(it.tok.map(t => [t, idf(t)]));
    it.wsum = [...it.w.values()].reduce((a, b) => a + b, 0) || 1;
    const cand = new Set();
    for (const t of it.tok) {
      if ((df.get(t) || 0) > commonCut) continue;
      const l = index.get(t); if (l) l.forEach(c => cand.add(c));
    }
    let best = null, bestScore = 0;
    for (const c of cand) {
      if (it.ts - c.last > WINDOW) continue;
      let s = 0;
      for (const m of c.members) {
        let shared = 0, cnt = 0;
        for (const [t, v] of it.w) if (m.w.has(t)) { shared += v; cnt++; }
        const score = shared / Math.min(it.wsum, m.wsum);
        if ((cnt >= 3 && score >= 0.5) || (cnt >= 2 && score >= 0.66)) s = Math.max(s, score);
      }
      if (it.cves.length && it.cves.length <= 3 && it.cves.some(x => c.cves.has(x))) s = Math.max(s, 0.6) + 0.5;
      if (s > bestScore) { best = c; bestScore = s; }
    }
    if (!best) {
      best = { members: [], items: [], cves: new Set(), last: it.ts };
      clusters.push(best);
    }
    best.items.push(it);
    if (best.members.length < 4) best.members.push(it);
    best.last = Math.max(best.last, it.ts);
    it.cves.forEach(x => best.cves.add(x));
    for (const t of it.tok) {
      if ((df.get(t) || 0) > commonCut) continue;
      if (!index.has(t)) index.set(t, new Set());
      index.get(t).add(best);
    }
  }

  CLUSTERS = clusters.map(finishCluster);
}

function finishCluster(c) {
  const items = c.items.slice().sort((a, b) => b.ts - a.ts);
  const sources = [...new Set(items.map(i => i.source))];
  const tagSet = new Set(items.flatMap(i => i.tags));
  const tags = TAGS.filter(t => tagSet.has(t.id)).map(t => t.id);
  const rep = items.slice().sort((a, b) =>
    (TYPE_RANK[b.type] || 0) - (TYPE_RANK[a.type] || 0) ||
    (b.image ? 1 : 0) - (a.image ? 1 : 0) ||
    (b.summary || '').length - (a.summary || '').length)[0];
  const first = Math.min(...items.map(i => i.ts));
  const seen = Math.min(...items.map(i => i.seenTs));
  const longest = items.reduce((a, b) => ((b.summary || '').length > (a.summary || '').length ? b : a));
  const cl = {
    id: items[items.length - 1].id,
    ids: items.map(i => i.id),
    items, sources, tags, rep,
    title: rep.title,
    link: rep.link,
    summary: rep.summary || longest.summary || '',
    image: rep.image || (items.find(i => i.image) || {}).image || '',
    cves: [...c.cves],
    first, last: c.last, seen,
    types: new Set(items.map(i => i.type)),
    text: (items.map(i => i.title + ' ' + i.source).join(' ') + ' ' + (rep.summary || '') + ' ' + [...c.cves].join(' ')).toLowerCase()
  };
  const hrs = (Date.now() - cl.last) / 36e5;
  cl.score = sources.length * 3 + (tags.includes('exploited') ? 3 : 0) +
    (tags.includes('ransomware') || tags.includes('breach') ? 1.5 : 0) +
    (tags.includes('attack') ? 1 : 0) + Math.max(0, 6 - hrs / 6);
  return cl;
}

const isRead = c => c.ids.some(id => readSet.has(id));
const isNew = c => prevVisit > 0 && c.seen > prevVisit;

function markRead(c) {
  if (isRead(c)) return;
  c.ids.forEach(id => readSet.add(id));
  saveRead();
}
function saveRead() {
  const live = new Set(CLUSTERS.flatMap(c => c.ids));
  readSet = new Set([...readSet].filter(id => live.has(id)));
  store.set('read', [...readSet]);
}

/* ---------------------------------------------------------- filtering */
function filtered(ignoreTag) {
  const cut = Date.now() - state.range * 864e5;
  const q = state.q.trim().toLowerCase();
  const terms = q ? q.split(/\s+/) : [];
  let list = CLUSTERS.filter(c => c.last >= cut);
  if (state.stype) list = list.filter(c => c.types.has(state.stype));
  if (terms.length) list = list.filter(c => terms.every(t => c.text.includes(t)));
  if (state.unread) list = list.filter(c => !isRead(c));
  if (state.saved) list = list.filter(c => savedSet.has(c.id));
  if (!ignoreTag && state.tag) list = list.filter(c => c.tags.includes(state.tag));
  return list.sort(state.sort === 'cov'
    ? (a, b) => b.sources.length - a.sources.length || b.last - a.last
    : (a, b) => b.last - a.last);
}

/* ---------------------------------------------------------- rendering */
function renderStatus() {
  const g = Date.parse(DATA.generated);
  const mins = (Date.now() - g) / 6e4;
  const ok = (DATA.sources || []).filter(s => s.ok).length;
  const el = $('#status');
  const stale = mins > (DATA.intervalMinutes || 30) * 3;
  el.classList.toggle('stale', stale);
  $('#statusText').textContent = stale
    ? `Data is ${ago(g).replace(' ago', '')} old. The background updater may not be running.`
    : `Updated ${ago(g)} · ${ok}/${(DATA.sources || []).length} sources live · refreshes every ${DATA.intervalMinutes || 30} min`;
}

function renderStats() {
  const day = Date.now() - 864e5, week = Date.now() - 7 * 864e5;
  const s24 = CLUSTERS.filter(c => c.last >= day).length;
  const multi = CLUSTERS.filter(c => c.last >= day && c.sources.length > 1).length;
  const kev7 = ((DATA.kev && DATA.kev.recent) || []).filter(k => Date.parse(k.added) >= week - 864e5).length;
  const kevR = ((DATA.kev && DATA.kev.recent) || []).filter(k => k.ransomware === 'Known').length;
  const r24 = (DATA.ransom || []).filter(r => Date.parse(r.date) >= day).length;
  const groups = new Set((DATA.ransom || []).filter(r => Date.parse(r.date) >= day).map(r => r.group)).size;
  const exp = CLUSTERS.filter(c => c.last >= week && c.tags.includes('exploited')).length;
  $('#stats').innerHTML = [
    { n: s24, l: 'Stories in the last 24h', s: `${multi} covered by several outlets`, c: '#3ee6c4', act: 'stories', go: 'Show stories' },
    { n: kev7, l: 'Newly exploited vulnerabilities', s: `Added to CISA KEV this week · ${kevR} used by ransomware`, c: '#ff3b5c', act: 'kev', go: 'See the list' },
    { n: r24, l: 'Ransomware victims claimed (24h)', s: `Posted by ${groups} different ransomware groups`, c: '#ff8f3b', act: 'ransom', go: 'See all victims' },
    { n: exp, l: 'Zero-day and exploited stories', s: 'In the last 7 days', c: '#b197fc', act: 'exploited', go: 'Show stories' }
  ].map(x => `<button class="stat" data-stat="${x.act}" style="--c:${x.c}" title="${x.go}"><div class="n">${x.n.toLocaleString()}</div><div class="l">${x.l}</div><div class="s">${x.s}</div><span class="go">${x.go} →</span></button>`).join('');
}

/* ---------------------------------------------------------- clickable stat tiles */
function scrollToFeed() {
  const y = $('main').getBoundingClientRect().top + scrollY - 84;
  scrollTo({ top: y, behavior: 'smooth' });
}
function resetFilters() {
  state.q = ''; $('#q').value = ''; state.stype = ''; state.unread = false; state.saved = false; state.shown = 30;
  store.set('stype', ''); store.set('unread', false);
}
function statAction(a) {
  if (a === 'stories') {
    resetFilters(); state.range = 1; state.tag = ''; state.sort = 'new';
    store.set('range', 1); store.set('tag', ''); store.set('sort', 'new');
    renderAll(); scrollToFeed(); toast('Showing every story from the last 24 hours');
  } else if (a === 'exploited') {
    resetFilters(); state.range = 7; state.tag = 'exploited';
    store.set('range', 7); store.set('tag', 'exploited');
    renderAll(); scrollToFeed(); toast('Showing zero-day and actively exploited stories from the last 7 days');
  } else if (a === 'kev') openKevList();
  else if (a === 'ransom') openRansomList();
}

function showDrawer(html) {
  const r = $('#reader');
  r.innerHTML = `<button class="close" data-close title="Close (Esc)">✕</button>${html}`;
  $('#scrim').hidden = false;
  r.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => { r.classList.add('open'); r.scrollTop = 0; r.focus(); });
}

function openKevList() {
  const week = Date.now() - 7 * 864e5;
  const list = ((DATA.kev && DATA.kev.recent) || []).filter(k => Date.parse(k.added) >= week - 864e5);
  const rows = list.map(k => {
    const stories = CLUSTERS.filter(c => c.cves.includes(k.cve)).sort((a, b) => b.last - a.last);
    const due = k.due ? new Date(k.due + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    return `
      <div class="lst">
        <div class="lst-top">
          <a class="cve" href="https://nvd.nist.gov/vuln/detail/${esc(k.cve)}" target="_blank" rel="noopener noreferrer">${esc(k.cve)} ↗</a>
          ${k.ransomware === 'Known' ? '<span class="rw">USED BY RANSOMWARE</span>' : ''}
          <span class="lst-when">Added ${esc(new Date(k.added + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
        </div>
        <div class="lst-title">${esc(k.vendor)} ${esc(k.product)}</div>
        <div class="lst-sub">${esc(k.name)}</div>
        <p>${esc(k.summary)}</p>
        ${due ? `<div class="lst-sub">US government agencies must fix this by <b>${esc(due)}</b></div>` : ''}
        ${stories.length ? `<div class="rel"><span>In the news:</span>${stories.slice(0, 4).map(c => `<button data-cid="${esc(c.id)}">${esc(c.title)}</button>`).join('')}</div>` : ''}
      </div>`;
  }).join('');
  showDrawer(`
    <div class="rbody" style="padding-top:28px">
      <div class="meta"><span class="tag exploit" style="--c:#ff3b5c">Actively exploited</span><span>Source: CISA Known Exploited Vulnerabilities list</span></div>
      <h2>${list.length} newly exploited ${list.length === 1 ? 'vulnerability' : 'vulnerabilities'} this week</h2>
      <p class="rsum" style="margin:6px 0 18px">These are security holes that CISA (the US cyber security agency) has confirmed criminals or hackers are using right now. If you use any of these products, install the latest update as soon as you can.</p>
      ${rows || '<div class="empty">None added this week.</div>'}
    </div>`);
}

function openRansomList() {
  const day = Date.now() - 864e5;
  const list = (DATA.ransom || []).filter(r => Date.parse(r.date) >= day);
  const counts = {};
  list.forEach(r => counts[r.group] = (counts[r.group] || 0) + 1);
  const groups = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  showDrawer(`
    <div class="rbody" style="padding-top:28px">
      <div class="meta"><span class="tag" style="--c:#ff8f3b">Ransomware</span><span>Source: ransomware.live</span></div>
      <h2>${list.length} ransomware victims claimed in the last 24 hours</h2>
      <p class="rsum" style="margin:6px 0 14px">Ransomware groups (also called threat actors) post the names of organisations they say they've hacked on their own "leak sites" to pressure them into paying. These are the criminals' claims, so some may be false, old or exaggerated.</p>
      <div class="rel" style="margin-bottom:18px"><span>Groups:</span>${groups.map(([g, n]) => `<button data-rq="${esc(g)}">${esc(g)} <b>${n}</b></button>`).join('')}</div>
      <div id="rlist">${ransomRows(list)}</div>
    </div>`);
  $('#reader').dataset.view = 'ransom';
}
function ransomRows(list) {
  return list.map(x => `
    <a class="lst" href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener noreferrer">
      <div class="lst-top"><span class="lst-title" style="margin:0">${esc(x.victim)}</span>${x.country ? `<span class="cc">${esc(x.country)}</span>` : ''}<span class="lst-when">${ago(Date.parse(x.date))}</span></div>
      <div class="vg">claimed by ${esc(x.group)}</div>
      ${x.summary ? `<p>${esc(x.summary)}</p>` : ''}
    </a>`).join('') || '<div class="empty">No claims in the last 24 hours.</div>';
}

function metaHtml(c, extra) {
  const more = c.sources.length > 1 ? `<span class="plus" title="${esc(c.sources.join(', '))}">+${c.sources.length - 1}</span>` : '';
  return `<div class="meta">${srcBadge(c.rep.source)}${more}<span>·</span><time title="${esc(fmtDate(c.last))}">${ago(c.last)}</time>${isNew(c) && !isRead(c) ? '<span class="new">NEW</span>' : ''}${extra || ''}</div>`;
}

function renderHero() {
  const cut = Date.now() - 2 * 864e5;
  let pool = CLUSTERS.filter(c => c.last >= cut).sort((a, b) => b.score - a.score);
  if (!pool.length) pool = CLUSTERS.slice().sort((a, b) => b.last - a.last);
  const [top, ...rest] = pool.slice(0, 5);
  if (!top) { $('#hero').innerHTML = '<div class="empty">No stories yet. The first update can take a minute.</div>'; return; }
  $('#hero').innerHTML = `
    <article class="feature" data-id="${esc(top.id)}">
      <div class="media">${cover(top, true)}</div>
      <div class="body">
        ${metaHtml(top, top.sources.length > 1 ? `<span>·</span><span>Covered by ${top.sources.length} outlets</span>` : '')}
        <h3>${esc(top.title)}</h3>
        <p>${esc(top.summary)}</p>
        <div class="tags">${tagHtml(top.tags, 5)}</div>
      </div>
    </article>
    <div class="hero-side">
      ${rest.map(c => `
        <article class="mini" data-id="${esc(c.id)}">
          <div class="thumb">${cover(c)}</div>
          <div>${metaHtml(c)}<h4>${esc(c.title)}</h4></div>
        </article>`).join('')}
    </div>`;
}

function renderChips() {
  const base = filtered(true);
  const counts = {};
  base.forEach(c => c.tags.forEach(t => counts[t] = (counts[t] || 0) + 1));
  $('#tagChips').innerHTML =
    `<button class="chip${state.tag ? '' : ' on'}" data-tag=""><i style="--c:#3ee6c4"></i>All<b>${base.length}</b></button>` +
    TAGS.map(t => `<button class="chip${state.tag === t.id ? ' on' : ''}" data-tag="${t.id}" style="--c:${t.color}"><i></i>${esc(t.label)}<b>${counts[t.id] || 0}</b></button>`).join('');
}

function cardHtml(c) {
  const read = isRead(c);
  const saved = savedSet.has(c.id);
  return `
    <article class="card${read ? ' is-read' : ''}" data-id="${esc(c.id)}">
      <div class="card-media">${cover(c)}</div>
      <div class="card-body">
        ${metaHtml(c)}
        <h3><a href="${esc(safeUrl(c.link))}" target="_blank" rel="noopener noreferrer" data-open>${esc(c.title)}</a></h3>
        <p>${esc(c.summary)}</p>
        <div class="row">
          <div class="tags">${tagHtml(c.tags)}</div>
          ${c.sources.length > 1 ? `<span class="cov">Covered by ${c.sources.length} sources</span>` : ''}
          <button class="star${saved ? ' on' : ''}" data-star title="${saved ? 'Remove from saved' : 'Save for later'}">${saved ? '★' : '☆'}</button>
        </div>
      </div>
    </article>`;
}

function renderFeed() {
  const list = filtered(false);
  $('#feedCount').textContent = `${list.length} ${list.length === 1 ? 'story' : 'stories'}${state.range ? ` in the last ${state.range === 1 ? '24 hours' : state.range + ' days'}` : ''}`;
  $('#feed').innerHTML = list.length
    ? list.slice(0, state.shown).map(cardHtml).join('')
    : `<div class="empty">Nothing matches these filters.${state.q ? ' Try a shorter search.' : ''}</div>`;
  $('#more').hidden = list.length <= state.shown;
}

function renderKev() {
  const recent = (DATA.kev && DATA.kev.recent) || [];
  const all = $('#kevPanel').dataset.all === '1';
  const list = all ? recent : recent.slice(0, 7);
  $('#kevPanel').innerHTML = `
    <div class="ph"><h3><span class="dot hot"></span>Actively exploited</h3>${recent.length > 7 ? `<button class="lnk" data-kevall>${all ? 'Show less' : `Show all ${recent.length}`}</button>` : ''}</div>
    <p class="pd">Security holes that CISA has confirmed attackers are using right now. If you use one of these products, update it.</p>
    ${list.map(k => `
      <a class="kev" href="https://nvd.nist.gov/vuln/detail/${esc(k.cve)}" target="_blank" rel="noopener noreferrer" title="${esc(k.summary)}">
        <div class="top1"><span class="cve">${esc(k.cve)}</span>${k.ransomware === 'Known' ? '<span class="rw">RANSOMWARE</span>' : ''}<span class="date">${esc(new Date(k.added + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}</span></div>
        <div class="what"><b>${esc(k.vendor)}</b> ${esc(k.product)}</div>
      </a>`).join('') || '<p class="pd">No data yet.</p>'}
    <p class="pd" style="margin:10px 0 0">${(DATA.kev && DATA.kev.total || 0).toLocaleString()} vulnerabilities on the full list</p>`;
}

function renderRansom() {
  const r = DATA.ransom || [];
  const week = Date.now() - 7 * 864e5, day = Date.now() - 864e5;
  const counts = {};
  r.filter(x => Date.parse(x.date) >= week).forEach(x => counts[x.group] = (counts[x.group] || 0) + 1);
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = top.length ? top[0][1] : 1;
  const n24 = r.filter(x => Date.parse(x.date) >= day).length;
  $('#ransomPanel').innerHTML = `
    <div class="ph"><h3><span class="dot" style="background:#ff8f3b;box-shadow:0 0 10px #ff8f3b"></span>Ransomware victims</h3><a class="lnk" href="https://www.ransomware.live/" target="_blank" rel="noopener noreferrer">ransomware.live</a></div>
    <p class="pd">${n24} organisations claimed on ransomware leak sites in the last 24 hours. These are the criminals' own claims.</p>
    <div class="subh">Most active ransomware groups this week</div>
    <div class="bars">${top.map(([g, n]) => `<div class="bar" title="${esc(g)}: ${n} claimed victims"><span>${esc(g)}</span><div class="track"><div class="fill" style="width:${(n / max * 100).toFixed(1)}%"></div></div><span class="v">${n}</span></div>`).join('')}</div>
    <div class="subh">Latest claims</div>
    ${r.slice(0, 8).map(x => `
      <a class="vict" href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener noreferrer" title="${esc(x.summary)}">
        <span class="vn">${esc(x.victim)}${x.country ? `<span class="cc">${esc(x.country)}</span>` : ''}</span><span class="vt">${ago(Date.parse(x.date))}</span>
        <span class="vg">claimed by ${esc(x.group)}</span>
      </a>`).join('')}`;
}

const ENT_STOP = new Set(('The A An And Or But Of To In On At By For With From As Is Are Was New How Why What Who When Where Which This That These Those It Its Over After Before About Into Amid Against Under Says Said Warns Report Reports Week Weekly Update Updates Latest Hackers Hacker Attack Attacks Attackers Cyber Cyberattack Security Data Breach Ransomware Malware Phishing Vulnerability Vulnerabilities Flaw Flaws Bug Bugs Patch Patches Zero Day Critical Threat Threats Users User Customers Million Billion Group Gang Gangs Researchers Experts Firm Company Companies Government Police Networks Network Systems System Exploited Exploit Exploits Actively Campaign Targets Targeted Targeting Fake Leak Leaked Stolen Global World UK US EU You Your Our We They Their Here Now More Most Top Major Big Inside Tuesday Monday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Episode Podcast ISC Stormcast SANS Advisory Advisories Alert Alerts Release Releases Releases Multiple Products Vulnerable Remote Code Execution AI').split(' ').map(s => s.toLowerCase()));
function renderTrend() {
  const week = Date.now() - 7 * 864e5;
  const counts = new Map();
  // Words that ever appear in lowercase are ordinary words, not names
  const plain = new Set();
  CLUSTERS.forEach(c => c.items.forEach(i => i.title.split(/[^A-Za-z\-]+/).forEach(w => { if (/^[a-z]/.test(w)) plain.add(w.toLowerCase()); })));
  CLUSTERS.filter(c => c.last >= week).forEach(c => {
    const seen = new Set();
    const words = c.title.replace(/[‘’'"“”:,.!?()\[\]|]/g, ' ').split(/\s+/);
    words.forEach((w, i) => {
      w = w.replace(/^-+|-+$/g, '').replace(/'s$/, '');
      if (w.length < 3 || !/^[A-Z]/.test(w) || /^CVE-/i.test(w)) return;
      const lw = w.toLowerCase();
      if (ENT_STOP.has(lw) || STOP.has(lw) || (plain.has(lw) && w !== w.toUpperCase())) return;
      if (/^\d/.test(w)) return;
      seen.add(w);
    });
    seen.forEach(w => counts.set(w, (counts.get(w) || 0) + 1));
  });
  const top = [...counts.entries()].filter(e => e[1] >= 3).sort((a, b) => b[1] - a[1]).slice(0, 18);
  $('#trendPanel').innerHTML = `
    <div class="ph"><h3><span class="dot" style="background:#b197fc;box-shadow:0 0 10px #b197fc"></span>Trending this week</h3></div>
    <p class="pd">Names showing up in the most headlines. Click one to filter.</p>
    <div class="trend">${top.map(([w, n]) => `<button data-q="${esc(w)}">${esc(w)}<b>${n}</b></button>`).join('') || '<span class="pd">Not enough data yet.</span>'}</div>`;
}

function renderSources() {
  const s = DATA.sources || [];
  const ok = s.filter(x => x.ok).length;
  $('#srcPanel').innerHTML = `
    <div class="ph"><h3><span class="dot" style="background:var(--ok);box-shadow:0 0 10px var(--ok)"></span>Sources</h3><span class="pd" style="margin:0">${ok}/${s.length} live</span></div>
    <p class="pd">Edit sources.json in the Threat Intel folder to add or remove feeds.</p>
    <div class="srcs">${s.map(x => `<div class="${x.ok ? '' : 'bad'}" title="${esc(x.ok ? `${TYPE_LABEL[x.type] || x.type} · ${x.count} items · ${x.ms} ms` : `Failed: ${x.error}${x.lastOk ? ` (last worked ${ago(Date.parse(x.lastOk))})` : ''}`)}"><i></i>${esc(x.name)}<b>${x.ok ? x.count : '!'}</b></div>`).join('')}</div>`;
}

function renderAll() {
  renderStatus(); renderStats(); renderHero(); renderChips(); renderFeed();
  renderKev(); renderRansom(); renderTrend(); renderSources();
  document.querySelectorAll('#range button').forEach(b => b.classList.toggle('on', +b.dataset.v === state.range));
  $('#stype').value = state.stype; $('#sort').value = state.sort; $('#unread').checked = state.unread; $('#saved').checked = state.saved;
}
function refreshLists() { renderChips(); renderFeed(); }

/* ---------------------------------------------------------- reader drawer */
let openCluster = null;
function openReader(c) {
  openCluster = c;
  markRead(c);
  const kevCves = c.cves.filter(x => KEVSET.has(x));
  $('#reader').innerHTML = `
    <div class="rmedia">${cover(c, true)}</div>
    <button class="close" data-close title="Close (Esc)">✕</button>
    <div class="rbody">
      ${metaHtml(c)}
      <h2>${esc(c.title)}</h2>
      <div class="tags">${tagHtml(c.tags, 10)}</div>
      <div class="rsum">${esc(c.summary || 'This outlet did not include a summary. Open the article to read it.')}</div>
      <div class="ract">
        <a class="cta" href="${esc(safeUrl(c.link))}" target="_blank" rel="noopener noreferrer">Read on ${esc(c.rep.source)} ↗</a>
        <button class="ghost" data-star>${savedSet.has(c.id) ? '★ Saved' : '☆ Save for later'}</button>
        ${c.rep.comments ? `<a class="ghost" style="display:inline-flex;align-items:center" href="${esc(safeUrl(c.rep.comments))}" target="_blank" rel="noopener noreferrer">Discussion</a>` : ''}
      </div>
      ${c.cves.length ? `<h4>CVEs mentioned${kevCves.length ? ` · ${kevCves.length} actively exploited` : ''}</h4>
        <div class="cvelist">${c.cves.map(x => `<a class="${KEVSET.has(x) ? 'kevd' : ''}" href="https://nvd.nist.gov/vuln/detail/${esc(x)}" target="_blank" rel="noopener noreferrer" title="${KEVSET.has(x) ? 'On the CISA actively exploited list' : 'Open in the NIST vulnerability database'}">${esc(x)}</a>`).join('')}</div>` : ''}
      <h4>Coverage · ${c.items.length} ${c.items.length === 1 ? 'article' : 'articles'} from ${c.sources.length} ${c.sources.length === 1 ? 'source' : 'sources'}</h4>
      ${c.items.map(i => `
        <a class="cvg" href="${esc(safeUrl(i.link))}" target="_blank" rel="noopener noreferrer">
          <div class="meta">${srcBadge(i.source)}<span>·</span><span>${esc(TYPE_LABEL[i.type] || i.type)}${i.via ? ' via ' + esc(i.via) : ''}</span><span>·</span><time>${esc(fmtDate(i.ts))}</time></div>
          <div class="t">${esc(i.title)}</div>
        </a>`).join('')}
    </div>`;
  $('#scrim').hidden = false;
  const r = $('#reader');
  r.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => { r.classList.add('open'); r.scrollTop = 0; r.focus(); });
  const card = document.querySelector(`.card[data-id="${CSS.escape(c.id)}"]`);
  if (card) card.classList.add('is-read');
}
function closeReader() {
  const r = $('#reader');
  r.classList.remove('open');
  r.setAttribute('aria-hidden', 'true');
  $('#scrim').hidden = true;
  openCluster = null;
}

/* ---------------------------------------------------------- events */
function byId(id) { return CLUSTERS.find(c => c.id === id); }
function toggleSave(c) {
  if (savedSet.has(c.id)) savedSet.delete(c.id); else savedSet.add(c.id);
  store.set('saved', [...savedSet]);
}

document.addEventListener('click', e => {
  const t = e.target;
  const st = t.closest('[data-stat]');
  if (st) { statAction(st.dataset.stat); return; }
  const rel = t.closest('[data-cid]');
  if (rel) { const c = byId(rel.dataset.cid); if (c) openReader(c); return; }
  const rq = t.closest('[data-rq]');
  if (rq) {
    const on = !rq.classList.contains('on');
    document.querySelectorAll('[data-rq]').forEach(b => b.classList.remove('on'));
    const day = Date.now() - 864e5;
    let list = (DATA.ransom || []).filter(r => Date.parse(r.date) >= day);
    if (on) { rq.classList.add('on'); list = list.filter(r => r.group === rq.dataset.rq); }
    $('#rlist').innerHTML = ransomRows(list);
    return;
  }
  const chip = t.closest('.chip');
  if (chip) { state.tag = chip.dataset.tag; store.set('tag', state.tag); state.shown = 30; refreshLists(); return; }
  const rb = t.closest('#range button');
  if (rb) { state.range = +rb.dataset.v; store.set('range', state.range); state.shown = 30; renderAll(); return; }
  const tq = t.closest('.trend button');
  if (tq) { state.q = tq.dataset.q; $('#q').value = state.q; state.tag = ''; state.shown = 30; refreshLists(); scrollToFeed(); return; }
  if (t.closest('[data-kevall]')) { const p = $('#kevPanel'); p.dataset.all = p.dataset.all === '1' ? '0' : '1'; renderKev(); return; }
  if (t.closest('[data-close]') || t.id === 'scrim') { closeReader(); return; }

  const starBtn = t.closest('[data-star]');
  if (starBtn) {
    const host = t.closest('[data-id]');
    const c = host ? byId(host.dataset.id) : openCluster;
    if (c) { toggleSave(c); if (openCluster === c) openReader(c); refreshLists(); }
    return;
  }
  const host = t.closest('.card, .feature, .mini');
  if (host) {
    const c = byId(host.dataset.id);
    if (!c) return;
    if (t.closest('a[data-open]')) { markRead(c); host.classList.add('is-read'); return; }
    openReader(c);
  }
});
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if ($('#reader').classList.contains('open')) closeReader(); else if (document.activeElement === $('#q')) { $('#q').value = ''; state.q = ''; refreshLists(); $('#q').blur(); } }
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#q').focus(); }
});
let qTimer;
$('#q').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value; state.shown = 30; refreshLists(); }, 140); });
$('#stype').addEventListener('change', e => { state.stype = e.target.value; store.set('stype', state.stype); state.shown = 30; refreshLists(); });
$('#sort').addEventListener('change', e => { state.sort = e.target.value; store.set('sort', state.sort); refreshLists(); });
$('#unread').addEventListener('change', e => { state.unread = e.target.checked; store.set('unread', state.unread); state.shown = 30; refreshLists(); });
$('#saved').addEventListener('change', e => { state.saved = e.target.checked; state.shown = 30; refreshLists(); });
$('#more').addEventListener('click', () => { state.shown += 30; renderFeed(); });
$('#markAll').addEventListener('click', () => {
  const list = filtered(false);
  list.forEach(c => c.ids.forEach(id => readSet.add(id)));
  saveRead(); renderHero(); renderFeed();
  toast(`Marked ${list.length} stories as read`);
});
$('#reloadBtn').addEventListener('click', () => {
  const b = $('#reloadBtn'); b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
  loadData(true);
});

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------------------------------------------------------- data loading */
function loadData(manual) {
  const old = document.getElementById('dataScript');
  if (old) old.remove();
  const s = document.createElement('script');
  s.id = 'dataScript';
  s.src = 'data.js?t=' + Date.now();
  s.onload = () => {
    const d = window.TI_DATA;
    if (!d) return;
    if (d.generated === GEN) { if (manual) toast('Already showing the latest data'); renderStatus(); return; }
    const before = new Set(CLUSTERS.map(c => c.id));
    const first = !GEN;
    GEN = d.generated; DATA = d;
    process(d);
    if (openCluster) closeReader();
    renderAll();
    if (!first) {
      const added = CLUSTERS.filter(c => !before.has(c.id)).length;
      toast(added ? `${added} new ${added === 1 ? 'story' : 'stories'} just arrived` : 'Feeds refreshed');
    }
  };
  s.onerror = () => {
    $('#statusText').textContent = 'No data yet. The first update is running, this page will fill in shortly.';
    $('#status').classList.add('stale');
  };
  document.body.appendChild(s);
}

function skeleton() {
  $('#feed').innerHTML = Array.from({ length: 5 }, () => '<div class="skeleton"></div>').join('');
  $('#hero').innerHTML = '<div class="skeleton" style="height:340px"></div><div class="hero-side"><div class="skeleton" style="height:84px"></div><div class="skeleton" style="height:84px"></div><div class="skeleton" style="height:84px"></div></div>';
}

skeleton();
loadData(false);
setInterval(() => loadData(false), 60 * 1000);
setInterval(() => { if (DATA) renderStatus(); }, 30 * 1000);

/* ---------------------------------------------------------- animated background */
(function background() {
  const cv = $('#bg'), ctx = cv.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W, H, nodes = [], pulses = [], last = 0;
  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(90, W * H / 22000));
    nodes = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .18, vy: (Math.random() - .5) * .18, r: Math.random() * 1.4 + .6, hot: Math.random() < .06 }));
  }
  function draw(t) {
    if (!reduce) requestAnimationFrame(draw);
    if (document.hidden || t - last < 33) return;
    last = t;
    ctx.clearRect(0, 0, W, H);
    // faint grid
    ctx.strokeStyle = 'rgba(90,140,220,0.035)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < W; x += 48) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); }
    for (let y = 0; y < H; y += 48) { ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); }
    ctx.stroke();
    const D = 150;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      if (!reduce) { a.x += a.vx; a.y += a.vy; if (a.x < 0 || a.x > W) a.vx *= -1; if (a.y < 0 || a.y > H) a.vy *= -1; }
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
        if (d < D) {
          ctx.strokeStyle = `rgba(62,230,196,${(1 - d / D) * 0.12})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          if (!reduce && Math.random() < 0.00025 && pulses.length < 8) pulses.push({ a, b, p: 0 });
        }
      }
    }
    for (const n of nodes) {
      ctx.fillStyle = n.hot ? 'rgba(255,59,92,0.75)' : 'rgba(120,190,255,0.55)';
      ctx.beginPath(); ctx.arc(n.x, n.y, n.hot ? n.r + .8 : n.r, 0, Math.PI * 2); ctx.fill();
      if (n.hot) { ctx.fillStyle = 'rgba(255,59,92,0.08)'; ctx.beginPath(); ctx.arc(n.x, n.y, 9, 0, Math.PI * 2); ctx.fill(); }
    }
    pulses = pulses.filter(p => (p.p += 0.012) < 1);
    for (const p of pulses) {
      const x = p.a.x + (p.b.x - p.a.x) * p.p, y = p.a.y + (p.b.y - p.a.y) * p.p;
      ctx.fillStyle = 'rgba(62,230,196,0.9)'; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
    }
  }
  addEventListener('resize', size);
  size();
  requestAnimationFrame(draw);
})();

})();
