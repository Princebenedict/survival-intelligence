const $ = s => document.querySelector(s);
const COL = ['--c0', '--c1', '--c2', '--c3', '--c4', '--c5'].map(v => getComputedStyle(document.documentElement).getPropertyValue(v).trim());
let cohort = [], token = null, mode = 'chain', poll = null;
const days = d => d >= 365 ? (d / 365).toFixed(1) + ' yr' : Math.round(d) + ' d';
const pct = x => Math.round(x * 100) + '%';
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const liq = v => v < 1e3 ? 'Under $1K' : v < 1e4 ? '$1K to $10K' : v < 1e5 ? '$10K to $100K' : v < 1e6 ? '$100K to $1M' : 'Over $1M';
const keyOf = r => mode === 'chain' ? r.chain : mode === 'liq' ? liq(r.earlyVol) : mode === 'year' ? new Date(r.born).getUTCFullYear() + ' H' + (new Date(r.born).getUTCMonth() < 6 ? 1 : 2) : 'All tokens';

// Kaplan-Meier: sorted by duration, censored tokens leave the risk set without a drop.
function km(rs) {
  const s = [...rs].sort((a, b) => a.dur - b.dur); let n = s.length, S = 1, i = 0; const pts = [[0, 1, n]];
  while (i < s.length) { const t = s[i].dur; let d = 0, c = 0; while (i < s.length && s[i].dur === t) { s[i].dead ? d++ : c++; i++; } if (d) { S *= 1 - d / n; pts.push([t, S, n]); } n -= d + c; }
  return pts;
}
const at = (p, t) => { let v = 1; for (const x of p) { if (x[0] <= t) v = x[1]; else break; } return v; };
const medSurv = p => { const x = p.find(q => q[1] <= .5); return x ? days(x[0]) : 'not reached'; };
function groups() {
  const m = {}; cohort.forEach(r => (m[keyOf(r)] = m[keyOf(r)] || []).push(r));
  return Object.entries(m).filter(([, v]) => v.length >= 5).sort((a, b) => b[1].length - a[1].length).slice(0, 6);
}

function draw() {
  const g = groups(), svg = $('#chart'); $('#chartwrap').hidden = !g.length;
  if (!g.length) { $('#legend').innerHTML = `<p class="muted">No group has 5 or more tokens yet. Build a larger cohort or switch to All tokens.</p>`; return; }
  const xmax = Math.max(...cohort.map(r => r.dur)), W = 800, H = 400, m = { l: 46, r: 16, t: 14, b: 34 };
  const X = t => m.l + t / xmax * (W - m.l - m.r), Y = s => m.t + (1 - s) * (H - m.t - m.b);
  let h = '';
  for (let k = 0; k <= 4; k++) h += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(k / 4)}" y2="${Y(k / 4)}"/><text class="ax" x="${m.l - 8}" y="${Y(k / 4) + 4}" text-anchor="end">${k * 25}%</text>`;
  for (let k = 0; k <= 5; k++) h += `<text class="ax" x="${X(xmax * k / 5)}" y="${H - 10}" text-anchor="middle">${days(xmax * k / 5)}</text>`;
  const curves = g.map(([name, rs], i) => { const p = km(rs); p.push([Math.max(...rs.map(r => r.dur)), p[p.length - 1][1]]); return { name, rs, p, c: COL[i] }; });
  curves.forEach((c, i) => { let d = `M${X(0)},${Y(1)}`; c.p.slice(1).forEach(([t, s]) => d += `H${X(t)}V${Y(s)}`); h += `<path class="curve" pathLength="1" stroke="${c.c}" style="animation-delay:${i * .15}s" d="${d}"/>`; });
  if (token && token.peers) { const s = at(token.peers.curve, token.rec.dur); h += `<line x1="${X(token.rec.dur)}" x2="${X(token.rec.dur)}" y1="${Y(1)}" y2="${Y(0)}" stroke="#13201f" stroke-dasharray="4 4"/><circle class="marker" cx="${X(token.rec.dur)}" cy="${Y(s)}" r="7" fill="#13201f" stroke="#f8f9f6" stroke-width="2"/>`; }
  h += `<line class="hov" id="hov" y1="${Y(1)}" y2="${Y(0)}"/>`; svg.innerHTML = h;
  svg.onmousemove = svg.ontouchmove = e => {
    const pt = e.touches ? e.touches[0] : e, r = svg.getBoundingClientRect(), fx = (pt.clientX - r.left) / r.width * W;
    const t = Math.max(0, Math.min(xmax, (fx - m.l) / (W - m.l - m.r) * xmax)), hv = $('#hov');
    hv.setAttribute('x1', X(t)); hv.setAttribute('x2', X(t)); hv.style.opacity = .5;
    const tip = $('#tip'); tip.hidden = false; tip.style.left = (pt.clientX - r.left + 10) + 'px'; tip.style.top = '40%';
    tip.innerHTML = `<b>Age ${days(t)}</b><br>` + curves.map(c => `${c.name}: ${pct(at(c.p, t))}`).join('<br>');
  };
  svg.onmouseleave = () => { $('#tip').hidden = true; $('#hov').style.opacity = 0; };
  $('#legend').innerHTML = curves.map(c => `<div class="lg" style="border-left-color:${c.c}"><b>${c.name}</b><span>${c.rs.length} tokens, ${c.rs.filter(r => r.dead).length} dead, median life ${medSurv(c.p)}</span></div>`).join('');
  $('#meta').textContent = `${cohort.length} tokens in the cohort`;
}

function patterns(rs) {
  const dead = rs.filter(r => r.dead), alive = rs.filter(r => !r.dead);
  if (dead.length < 3) return [];
  const ml = med(dead.map(r => r.dur)), early = med(dead.map(r => r.earlyVol)), eA = med(alive.map(r => r.earlyVol));
  return [
    [pct(dead.filter(r => r.dur <= 90).length / dead.length), 'of dead tokens went quiet within 90 days of launch'],
    [days(ml), 'median lifetime among tokens that died'],
    [pct(dead.filter(r => r.drawdown > .9).length / dead.length), 'lost more than 90% from their peak before going quiet'],
    [early != null && eA != null ? (eA / Math.max(early, 1)).toFixed(1) + 'x' : 'n/a', 'higher first-two-week volume among survivors than among dead tokens']
  ].map(([a, b]) => `<div class="stat"><strong>${a}</strong><span>${b}</span></div>`);
}

async function refresh() {
  const s = await (await fetch('/api/status')).json(); cohort = await (await fetch('/api/cohort')).json();
  const j = s.job, st = $('#status'); $('#toolbar').hidden = !cohort.length;
  if (!s.hasKey) st.innerHTML = `<h3>Add your CoinGecko API key</h3><p>Copy <code>.env.example</code> to <code>.env</code>, set <code>COINGECKO_API_KEY</code>, then restart the server. No data is shown until real CoinGecko history is loaded.</p>`;
  else if (j.running) st.innerHTML = `<h3>Building cohort from CoinGecko</h3><p>${j.added} of ${j.target} tokens added, ${j.tried} checked. The free API allows about 25 calls a minute, so this takes a few minutes.</p><div class="bar"><i style="width:${Math.min(100, j.added / j.target * 100)}%"></i></div>`;
  else {
    const sk = Object.entries(j.skipped || {}).map(([k, v]) => `${v} ${k}`).join(', ');
    st.innerHTML = `<h3>${cohort.length ? cohort.length + ' tokens in your cohort' : 'No cohort yet'}</h3><p>${cohort.length ? 'Add more tokens to tighten the curves.' : 'Build a cohort to draw the first survival curves.'} ${j.error ? `<span class="warn">Last run stopped: ${j.error}.</span>` : ''} ${sk ? 'Skipped last run: ' + sk + '.' : ''}</p><button class="btn" id="build">${cohort.length ? 'Add 60 more tokens' : 'Build cohort (60 tokens)'}</button>`;
    $('#build').onclick = async () => { const r = await fetch('/api/build?n=60', { method: 'POST' }); if (!r.ok) alert((await r.json()).error); refresh(); };
  }
  if (j.running && !poll) poll = setInterval(refresh, 4000);
  if (!j.running && poll) { clearInterval(poll); poll = null; }
  draw(); const p = patterns(cohort); $('#patterns').innerHTML = p.length ? `<div class="sec-head" style="grid-column:1/-1;margin:0"><h2 style="font-size:30px">Common failure patterns</h2></div>` + p.join('') : '';
}
$('#mode').onchange = e => { mode = e.target.value; draw(); };

function peerSets(rec) {
  const sets = [['All tokens in cohort', cohort], ['Same chain', cohort.filter(r => r.chain === rec.chain)], ['Similar early liquidity', cohort.filter(r => liq(r.earlyVol) === liq(rec.earlyVol))]];
  return sets.map(([name, rs]) => { rs = rs.filter(r => r.id !== rec.id); if (rs.length < 8) return { name, n: rs.length, ok: false }; const curve = km(rs); return { name, n: rs.length, ok: true, curve, S: at(curve, rec.dur), risk: rs.filter(r => r.dur >= rec.dur).length, rs }; });
}
$('#form').onsubmit = async e => {
  e.preventDefault(); const out = $('#result'), b = $('#go'); b.disabled = true; b.textContent = 'Scoring...';
  out.innerHTML = `<div class="card muted">Fetching history from CoinGecko. This takes a few seconds.</div>`;
  try {
    const r = await fetch(`/api/token?chain=${$('#chain').value}&address=${encodeURIComponent($('#addr').value)}`), d = await r.json();
    if (!r.ok) { out.innerHTML = `<div class="card"><h3>Could not score this token</h3><p class="warn">${d.error}</p></div>`; return; }
    if (cohort.length < 8) { out.innerHTML = `<div class="card"><h3>${d.coin.name} loaded</h3><p>Its lifetime is ${days(d.rec.dur)} (${d.rec.dead ? 'dead' : 'still active'}), but the cohort has fewer than 8 tokens, so no percentile can be computed. Build a cohort first.</p></div>`; return; }
    const sets = peerSets(d.rec), main = sets.find(s => s.ok && s.name !== 'All tokens in cohort') || sets[0];
    token = { ...d, sets, peers: main.ok ? main : null }; renderToken(); draw();
  } catch (err) { out.innerHTML = `<div class="card"><h3>Request failed</h3><p class="warn">${err.message}</p></div>`; }
  finally { b.disabled = false; b.textContent = 'Score token'; }
};
function renderToken() {
  const { coin, rec, sets, peers } = token, out = $('#result'), p = peers ? patterns(peers.rs) : [];
  const head = peers ? `<div class="big">${pct(peers.S)}</div><p>of ${peers.name.toLowerCase()} tokens (${peers.n}) are still active at ${days(rec.dur)}, the age ${coin.name} ${rec.dead ? 'stopped trading' : 'has reached'}.</p>` : `<p class="warn">Not enough peers for a reliable percentile.</p>`;
  out.innerHTML = `<div class="card"><p class="muted">${rec.dead ? 'Dormant' : 'Active'} token</p><h3>${coin.name} <span class="muted">${coin.symbol.toUpperCase()}</span></h3>${head}
  <div class="rows">${sets.map(s => `<div class="row"><span>${s.name} (${s.n})</span><span>${s.ok ? `${pct(s.S)} survive to this age, ${s.risk} still at risk` : 'Not enough peers'}</span></div>`).join('')}
  <div class="row"><span>Lifetime measured</span><span>${days(rec.dur)}</span></div><div class="row"><span>Drop from peak ${rec.dead ? 'at death' : 'now'}</span><span>${pct(rec.drawdown)}</span></div></div>
  ${peers && peers.risk < 5 ? '<p class="warn">Fewer than 5 peers are old enough to compare, so treat this as a rough read.</p>' : ''}
  <div class="pair"><div>${p.length ? '<h3 style="font-size:24px;margin-bottom:10px">How similar tokens failed</h3><div class="patterns" style="margin:0">' + p.join('') + '</div>' : '<p class="muted">Not enough dead peers to show failure patterns.</p>'}</div><div><button class="btn ghost" id="share">Download insight card</button></div></div></div>`;
  $('#share').onclick = shareCard;
}
function shareCard() {
  const { coin, rec, peers } = token, c = document.createElement('canvas'); c.width = 1200; c.height = 630; const x = c.getContext('2d');
  x.fillStyle = '#eef0ec'; x.fillRect(0, 0, 1200, 630); x.fillStyle = '#13201f'; x.font = '500 34px Newsreader, serif'; x.fillText('Survival Intelligence', 60, 80);
  x.font = '500 64px Newsreader, serif'; x.fillText(coin.name + ' (' + coin.symbol.toUpperCase() + ')', 60, 200);
  x.fillStyle = '#0f5c5a'; x.font = '500 170px Newsreader, serif'; x.fillText(peers ? pct(peers.S) : 'n/a', 60, 390);
  x.fillStyle = '#13201f'; x.font = '400 30px Hanken Grotesk, sans-serif';
  x.fillText(peers ? `of ${peers.n} ${peers.name.toLowerCase()} peers survive to ${days(rec.dur)}` : 'Not enough peers for a percentile', 60, 450);
  x.fillText(`${rec.dead ? 'Went dormant' : 'Still active'} after ${days(rec.dur)}. Drop from peak: ${pct(rec.drawdown)}`, 60, 500);
  x.fillStyle = '#5c6967'; x.font = '400 22px Hanken Grotesk, sans-serif'; x.fillText('Kaplan-Meier estimate from CoinGecko history. Not financial advice.', 60, 575);
  const a = document.createElement('a'); a.download = coin.symbol + '-survival.png'; a.href = c.toDataURL('image/png'); a.click();
}
refresh();
