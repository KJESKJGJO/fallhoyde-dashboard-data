'use strict';
// Fallhøyde – enkel mobilapp. Leser de offentlige JSON-filene i datarepoet
// (samme mappe som appen ligger under på GitHub Pages). Aksjene du eier
// lagres bare i nettleseren på telefonen (localStorage), aldri på GitHub.

const DATA = new URLSearchParams(location.search).get('data') || '../';
const KEY = 'fallhoyde-mine';
const STRATS = [['momentum', 'Momentum'], ['kontrarian', 'Kontrarian'], ['teknisk_nyheter', 'Teknisk'], ['fundamental', 'Fundamental']];
const STATUS = {
  STRATEGI_MATCH_MED_HOY_RISIKO: 'Strategi-match, høy risiko', STRATEGI_MATCH_LAV_RISIKO: 'Strategi-match, lav risiko',
  SVAKT_SIGNAL_HOY_RISIKO: 'Svakt signal, høy risiko', SVAKT_SIGNAL_LAV_RISIKO: 'Svakt signal, lav risiko', INGEN_MATCH: 'Ingen match'
};

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  kids.forEach((k) => e.append(k));
  return e;
};
const nf1 = new Intl.NumberFormat('nb-NO', {minimumFractionDigits: 1, maximumFractionDigits: 1});
const nf2 = new Intl.NumberFormat('nb-NO', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const pct = (v) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + nf1.format(v) + ' %';
const kr = (v) => v == null ? '—' : nf2.format(v) + ' kr';
const cls = (v) => v > 0 ? 'up' : v < 0 ? 'down' : '';
const dato = (s) => s ? new Date(s + 'T12:00:00Z').toLocaleDateString('nb-NO', {day: 'numeric', month: 'short', year: 'numeric'}) : '';
const safeUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null;

let D = null; // alle data, samlet per ticker

function loadMine() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function saveMine(list) { localStorage.setItem(KEY, JSON.stringify(list)); }

async function getJson(name) {
  const r = await fetch(DATA + name, {cache: 'no-cache'});
  if (!r.ok) throw new Error(name + ': ' + r.status);
  return r.json();
}

async function load() {
  const [dd, series, signals, news, meta] = await Promise.all([
    getJson('drawdown_stats.json'), getJson('price_series.json'), getJson('signals.json'),
    getJson('news_feed.json').catch(() => ({})), getJson('meta.json').catch(() => ({}))
  ]);
  const by = {};
  for (const r of dd) {
    const s = series[r.ticker] || {dates: [], close: []};
    const close = s.close.map(Number);
    const n = close.length;
    const peak = n ? Math.max(...close) : null;
    by[r.ticker] = {
      ...r, dates: s.dates, close,
      last: n ? close[n - 1] : null, lastDate: n ? s.dates[n - 1] : null,
      day: n > 1 ? (close[n - 1] / close[n - 2] - 1) * 100 : null,
      peak, fromPeak: n ? (close[n - 1] / peak - 1) * 100 : null,
      sig: {}, news: ((news[r.ticker] || {}).nyheter || []).slice().sort((a, b) => (a.dato < b.dato ? 1 : -1))
    };
  }
  for (const [k] of STRATS) for (const s of (signals[k] || {}).signals || []) if (by[s.ticker]) by[s.ticker].sig[k] = s;
  for (const s of (signals.risikofilter || {}).signals || []) if (by[s.ticker]) by[s.ticker].risk = s;
  D = {by, meta, generated: signals.generated_at};
}

function spark(t, since) {
  // Siste ~6 måneder, med kjøpskurs/-dato som stiplet linje.
  const n = t.close.length, start = Math.max(0, n - 126);
  const xs = t.close.slice(start), ds = t.dates.slice(start);
  if (xs.length < 2) return el('div');
  const W = 300, H = 70, pad = 3;
  const lo = Math.min(...xs, since?.price ?? Infinity), hi = Math.max(...xs, since?.price ?? -Infinity);
  const x = (i) => pad + (i / (xs.length - 1)) * (W - 2 * pad);
  const y = (v) => H - pad - ((v - lo) / ((hi - lo) || 1)) * (H - 2 * pad);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Kursutvikling siste seks måneder');
  const up = xs[xs.length - 1] >= xs[0];
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', xs.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(''));
  path.setAttribute('fill', 'none'); path.setAttribute('stroke', up ? 'var(--up)' : 'var(--down)');
  path.setAttribute('stroke-width', '2'); path.setAttribute('vector-effect', 'non-scaling-stroke');
  if (since?.price) {
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', 0); l.setAttribute('x2', W); l.setAttribute('y1', y(since.price)); l.setAttribute('y2', y(since.price));
    l.setAttribute('stroke', 'var(--muted)'); l.setAttribute('stroke-dasharray', '4 4'); l.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(l);
  }
  if (since?.date) {
    const i = ds.findIndex((d) => d >= since.date);
    if (i >= 0) {
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('y1', 0); l.setAttribute('y2', H);
      l.setAttribute('stroke', 'var(--muted)'); l.setAttribute('stroke-dasharray', '2 3'); l.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(l);
    }
  }
  svg.append(path);
  return svg;
}

function card(t, holding) {
  const c = $('#tpl-card').content.firstElementChild.cloneNode(true);
  c.querySelector('.name').textContent = t.navn;
  c.querySelector('.ticker').textContent = `${t.ticker} · ${t.sektor || ''}`;
  c.querySelector('.price').textContent = kr(t.last);
  const day = c.querySelector('.day');
  day.textContent = `${pct(t.day)} · ${dato(t.lastDate)}`; day.className = 'day small ' + cls(t.day);

  // Kjøp: oppgitt kurs, ellers sluttkursen på kjøpsdagen.
  let since = null;
  if (holding) {
    let price = holding.kjopskurs ? Number(holding.kjopskurs) : null;
    if (!price && holding.kjopsdato) {
      const i = t.dates.indexOf(holding.kjopsdato);
      if (i >= 0) price = t.close[i];
    }
    since = {price, date: holding.kjopsdato};
  }
  c.querySelector('.spark').append(spark(t, since));

  const facts = c.querySelector('.facts');
  const fact = (k, v, cl = '') => facts.append(el('div', {}, el('dt', {textContent: k}), el('dd', {textContent: v, className: cl})));
  if (since) {
    const ch = since.price ? (t.last / since.price - 1) * 100 : null;
    fact('Siden kjøp', since.price ? pct(ch) : 'Venter på sluttkurs', cls(ch));
    if (since.price) fact(holding.kjopskurs ? 'Kjøpskurs' : 'Sluttkurs kjøpsdag', kr(since.price));
  }
  fact('Fra toppen', pct(t.fromPeak), cls(t.fromPeak));
  fact('Største fall', pct(t.max_drawdown_pct));
  if (t.kvalitetsscore != null) fact('Kvalitet', `${t.kvalitetsscore} av 5`);
  if (t.risk) fact('Risikofilter', STATUS[t.risk.status] || t.risk.status);

  const sig = c.querySelector('.sig');
  for (const [k, name] of STRATS) {
    const l = t.sig[k]?.label || '—';
    sig.append(el('span', {className: 'chip ' + (l === 'Kjøp' ? 'buy' : l === 'Selg' ? 'sell' : ''), textContent: `${name}: ${l}`, title: t.sig[k]?.rationale || ''}));
  }
  const risk = c.querySelector('.risk');
  for (const f of t.risk?.risikofaktorer || []) {
    if (f.utlost) risk.append(el('span', {className: 'chip flag', textContent: '⚠ ' + f.navn, title: f.forklaring || ''}));
  }
  const ul = c.querySelector('.news');
  for (const nItem of t.news.slice(0, holding ? 8 : 6)) {
    const url = safeUrl(nItem.url);
    const a = el(url ? 'a' : 'span', {textContent: nItem.tittel || ''});
    if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    const meta = el('span', {className: 'muted small', textContent: `${dato(nItem.dato)} · ${nItem.kilde || ''}`});
    if (nItem.type === 'børsmelding') meta.prepend(el('span', {className: 'chip flag', textContent: 'Børsmelding'}), ' ');
    const li = el('li', {}, meta);
    if (nItem.tekst || (nItem.vedlegg || []).length) {
      // Børsmelding med tekst: trykk på tittelen for å lese den her.
      const d = el('details', {className: 'msg'}, el('summary', {textContent: nItem.tittel || ''}));
      if (nItem.tekst) d.append(el('div', {className: 'msg-text', textContent: nItem.tekst}));
      if ((nItem.vedlegg || []).length) d.append(el('p', {className: 'muted small', textContent: 'Vedlegg: ' + nItem.vedlegg.join(', ')}));
      if (url) d.append(el('a', {className: 'small', href: url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Åpne på Newsweb'}));
      li.append(d);
    } else {
      li.append(a);
    }
    ul.append(li);
  }
  if (!t.news.length) ul.append(el('li', {className: 'muted', textContent: 'Ingen nyheter funnet.'}));

  const act = c.querySelector('.actions');
  if (holding) {
    act.append(el('button', {type: 'button', className: 'link', textContent: 'Fjern', onclick: () => {
      saveMine(loadMine().filter((h) => h.ticker !== t.ticker)); renderMine();
    }}));
  } else if (!loadMine().some((h) => h.ticker === t.ticker)) {
    act.append(el('button', {type: 'button', className: 'link', textContent: 'Legg til i mine aksjer', onclick: () => openForm(t.ticker)}));
  }
  return c;
}

function renderMine() {
  const box = $('#mine-list');
  box.replaceChildren();
  const mine = loadMine().filter((h) => D.by[h.ticker]);
  if (!mine.length) {
    box.append(el('div', {className: 'card muted', textContent: 'Ingen aksjer lagt til ennå. Trykk «Legg til» og velg aksjen du eier.'}));
    return;
  }
  for (const h of mine) box.append(card(D.by[h.ticker], h));
}

function showDetail(ticker) {
  const t = D.by[ticker];
  if (!t) return;
  $('#detail').hidden = false;
  $('#detail-title').textContent = t.navn;
  $('#detail-body').replaceChildren(card(t, loadMine().find((h) => h.ticker === ticker)));
  $('#detail').scrollIntoView({behavior: 'smooth', block: 'start'});
}

function listItem(t, right, rightCls = '') {
  const li = el('li', {},
    el('div', {}, el('div', {textContent: t.navn}), el('div', {className: 'muted small', textContent: t.ticker})),
    el('div', {className: 'r'}, el('div', {textContent: right, className: rightCls}), el('div', {className: 'muted small', textContent: kr(t.last)})));
  li.addEventListener('click', () => showDetail(t.ticker));
  return li;
}

function renderLists() {
  const all = Object.values(D.by);
  const buys = all.filter((t) => (t.risk?.strategi_score ?? 0) >= 67)
    .sort((a, b) => b.risk.strategi_score - a.risk.strategi_score || a.risk.risiko_score - b.risk.risiko_score);
  $('#buy-list').replaceChildren(...(buys.length ? buys.map((t) => listItem(t,
    `${(t.risk.strategi_stemmer || []).join(', ')}` + (t.risk.risiko_score ? ' ⚠' : ''), t.risk.risiko_score ? 'down' : 'up'))
    : [el('li', {className: 'empty', textContent: 'Ingen aksjer har minst to kjøpsstemmer i dag.'})]));
  const falls = all.filter((t) => t.fromPeak != null).sort((a, b) => a.fromPeak - b.fromPeak).slice(0, 15);
  $('#fall-list').replaceChildren(...falls.map((t) => listItem(t, pct(t.fromPeak), 'down')));
  const dl = $('#tickers');
  dl.replaceChildren(...all.sort((a, b) => a.navn.localeCompare(b.navn, 'nb'))
    .map((t) => el('option', {value: `${t.navn} (${t.ticker})`})));
}

const tickerFrom = (s) => {
  const m = /\(([^)]+)\)\s*$/.exec(s || '');
  const q = (m ? m[1] : s || '').trim().toUpperCase();
  if (D.by[q]) return q;
  if (D.by[q + '.OL']) return q + '.OL';
  const hit = Object.values(D.by).find((t) => t.navn.toUpperCase() === q);
  return hit ? hit.ticker : null;
};

function openForm(ticker) {
  const f = $('#add-form');
  f.hidden = false;
  if (ticker) $('#add-ticker').value = `${D.by[ticker].navn} (${ticker})`;
  $('#add-date').value ||= new Date().toISOString().slice(0, 10);
  f.scrollIntoView({behavior: 'smooth', block: 'start'});
}

function wire() {
  $('#edit-toggle').addEventListener('click', () => { const f = $('#add-form'); f.hidden ? openForm() : (f.hidden = true); });
  $('#add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = tickerFrom($('#add-ticker').value);
    if (!t) { $('#add-ticker').setCustomValidity('Fant ikke aksjen'); $('#add-ticker').reportValidity(); return; }
    const list = loadMine().filter((h) => h.ticker !== t);
    list.push({ticker: t, kjopskurs: $('#add-price').value ? Number($('#add-price').value) : null, kjopsdato: $('#add-date').value || null});
    saveMine(list);
    e.target.reset(); e.target.hidden = true;
    renderMine();
  });
  $('#add-ticker').addEventListener('input', (e) => e.target.setCustomValidity(''));
  $('#search').addEventListener('change', (e) => { const t = tickerFrom(e.target.value); if (t) { showDetail(t); e.target.value = ''; } });
  $('#detail-close').addEventListener('click', () => { $('#detail').hidden = true; });
}

(async () => {
  wire();
  try {
    await load();
  } catch (err) {
    $('#updated').textContent = 'Kunne ikke laste dataene: ' + err.message;
    return;
  }
  const u = D.meta.last_updated_utc || D.generated;
  const lastDate = Object.values(D.by).reduce((m, t) => (t.lastDate > m ? t.lastDate : m), '');
  $('#updated').textContent = `Sluttkurser til ${dato(lastDate)}` + (u ? ` · oppdatert ${new Date(u).toLocaleString('nb-NO', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}` : '');
  renderMine();
  renderLists();
})();
