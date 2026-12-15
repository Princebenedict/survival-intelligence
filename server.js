const http = require('http'), fs = require('fs'), path = require('path');
const DATA = path.join(__dirname, 'data');
try { fs.mkdirSync(DATA, { recursive: true }); } catch {}
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n').forEach(l => {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch {}
const KEY = process.env.COINGECKO_API_KEY || '', PRO = process.env.COINGECKO_PLAN === 'pro';
const HOSTED = !!process.env.VERCEL;
const BASE = PRO ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const HDR = { accept: 'application/json', [PRO ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: KEY };
const DAY = 864e5, DEAD_DAYS = 30, MIN_VOL = 500, GAP = PRO ? 250 : 2300;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let q = Promise.resolve();
function cg(p) { const run = q.then(() => go(p)); q = run.catch(() => {}).then(() => sleep(GAP)); return run; }
async function go(p, t = 0) {
  const r = await fetch(BASE + p, { headers: HDR });
  if (r.status === 429 && t < 3) { await sleep(20000); return go(p, t + 1); }
  if (!r.ok) { const e = new Error('CoinGecko returned ' + r.status); e.status = r.status; throw e; }
  return r.json();
}

// One token to one survival record. Birth is the first day with price data.
// Death is the last day with 24h volume >= MIN_VOL, confirmed only if the token stays dormant for DEAD_DAYS.
async function analyze(id) {
  const d = await cg(`/coins/${id}/market_chart?vs_currency=usd&days=max&interval=daily`);
  const P = (d.prices || []).filter(x => x[1] > 0), V = d.total_volumes || [];
  if (P.length < 10 || V.length < 10) return { skip: 'not enough history' };
  const born = P[0][0], lastTs = V[V.length - 1][0];
  if (!PRO && born < Date.now() - 355 * DAY) return { skip: 'born before free history window' };
  let la = 0; V.forEach((v, i) => { if (v[1] >= MIN_VOL) la = i; });
  const endTs = V[la][0], dead = (lastTs - endTs) / DAY >= DEAD_DAYS;
  const stop = dead ? endTs : lastTs;
  const early = V.slice(0, 14).reduce((s, v) => s + v[1], 0) / Math.min(14, V.length);
  const upto = P.filter(p => p[0] <= stop), peak = Math.max(...upto.map(p => p[1]));
  const dur = Math.max(1, (stop - born) / DAY);
  return { id, born, dur, dead, earlyVol: early, drawdown: Math.max(0, 1 - upto[upto.length - 1][1] / peak) };
}

const cfile = path.join(DATA, 'cohort.json');
const loadC = () => fs.existsSync(cfile) ? JSON.parse(fs.readFileSync(cfile)) : { records: [], tried: [] };
const chainOf = pl => Object.keys(pl || {}).find(k => k && pl[k]) || null;

async function candidates() {
  const f = path.join(DATA, 'list.json');
  if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 7 * DAY) return JSON.parse(fs.readFileSync(f));
  const out = [];
  for (const status of ['active', 'inactive']) {
    const l = await cg(`/coins/list?include_platform=true&status=${status}`);
    l.forEach(c => { const ch = chainOf(c.platforms); if (ch) out.push({ id: c.id, name: c.name, symbol: c.symbol, chain: ch, inactive: status === 'inactive' }); });
  }
  fs.writeFileSync(f, JSON.stringify(out)); return out;
}

let job = { running: false, added: 0, tried: 0, target: 0, skipped: {}, error: null };
async function build(n) {
  job = { running: true, added: 0, tried: 0, target: n, skipped: {}, error: null };
  try {
    const c = loadC(), seen = new Set(c.tried), all = await candidates();
    const pool = all.filter(x => !seen.has(x.id)).sort(() => Math.random() - 0.5);
    const inact = pool.filter(x => x.inactive), act = pool.filter(x => !x.inactive), order = [];
    while (inact.length || act.length) { if (inact.length) order.push(inact.pop()); if (act.length) order.push(act.pop()); }
    for (const x of order) {
      if (job.added >= n || job.tried >= n * 6) break;
      job.tried++; c.tried.push(x.id);
      try {
        const r = await analyze(x.id);
        if (r.skip) job.skipped[r.skip] = (job.skipped[r.skip] || 0) + 1;
        else { c.records.push({ ...r, name: x.name, symbol: x.symbol, chain: x.chain }); job.added++; }
      } catch (e) { const k = 'api error ' + (e.status || ''); job.skipped[k] = (job.skipped[k] || 0) + 1; if (e.status === 401 || e.status === 403) throw e; }
      fs.writeFileSync(cfile, JSON.stringify(c));
    }
  } catch (e) { job.error = e.message; }
  job.running = false;
}

const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/status') return send(res, 200, { hasKey: !!KEY, plan: PRO ? 'pro' : 'demo', count: loadC().records.length, job });
    if (u.pathname === '/api/cohort') return send(res, 200, loadC().records);
    if (u.pathname === '/api/build' && req.method === 'POST') {
      if (HOSTED) return send(res, 400, { error: 'Cohort building runs locally. Build it on your machine, commit data/cohort.json, and redeploy.' });
      if (!KEY) return send(res, 400, { error: 'Missing COINGECKO_API_KEY in .env' });
      if (!job.running) build(Math.min(+u.searchParams.get('n') || 60, 300));
      return send(res, 200, { started: true });
    }
    if (u.pathname === '/api/token') {
      if (!KEY) return send(res, 400, { error: 'Missing COINGECKO_API_KEY' });
      const chain = (u.searchParams.get('chain') || '').trim(), addr = (u.searchParams.get('address') || '').trim();
      if (!chain || !addr) return send(res, 400, { error: 'Chain and address are required.' });
      let coin;
      try { coin = await cg(`/coins/${encodeURIComponent(chain)}/contract/${encodeURIComponent(addr)}`); }
      catch (e) { return send(res, 404, { error: e.status === 404 ? 'CoinGecko has no token with that address on this chain.' : e.message }); }
      const rec = await analyze(coin.id);
      if (rec.skip) return send(res, 422, { error: 'Cannot score this token: ' + rec.skip + '.', coin: { name: coin.name, symbol: coin.symbol } });
      return send(res, 200, { coin: { id: coin.id, name: coin.name, symbol: coin.symbol }, rec: { ...rec, chain } });
    }
    const f = path.join(__dirname, 'public', u.pathname === '/' ? 'index.html' : path.normalize(u.pathname).replace(/^(\.\.[\/\\])+/, ''));
    if (!f.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(f)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { send(res, 500, { error: e.message }); }
}

if (require.main === module) {
  http.createServer(handler).listen(process.env.PORT || 3000, () => console.log('Survival Intelligence running at http://localhost:' + (process.env.PORT || 3000)));
}
module.exports = handler;