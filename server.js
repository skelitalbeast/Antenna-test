// Family Pie Contest — tiny no-dependency Node server.
// Run: node server.js   (Railway runs `npm start` automatically)
// Env (all optional): PORT, DATA_DIR, HOST_PIN, SECRET_PASS
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true });
const FILE = path.join(DIR, 'contest.json');
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'));

let D = {
  title: 'The Family Pie Contest', pies: [], status: 'open', votes: {},
  results: null, rig: '', hostHash: null, secretHash: null,
  salt: crypto.randomBytes(16).toString('hex'),
};
try { D = { ...D, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* first run */ }
function save() { const t = FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(D, null, 1)); fs.renameSync(t, FILE); }
save();

const hash = s => crypto.createHash('sha256').update(D.salt + ':' + s).digest('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// kind: 'host' | 'secret'
function check(kind, pw) {
  if (typeof pw !== 'string' || !pw) return false;
  const env = kind === 'host' ? process.env.HOST_PIN : process.env.SECRET_PASS;
  if (env) return same(hash(pw), hash(env));
  const h = kind === 'host' ? D.hostHash : D.secretHash;
  return !!h && same(hash(pw), h);
}
function isSet(kind) {
  return !!(kind === 'host' ? (process.env.HOST_PIN || D.hostHash) : (process.env.SECRET_PASS || D.secretHash));
}

// ---------- tallying ----------
function tally() {
  const t = {}; D.pies.forEach(p => { t[p.id] = 0; });
  Object.values(D.votes).forEach(v => { if (v.pie in t) t[v.pie]++; });
  return t;
}
// Moves votes from the leaders to the crowned pie until it leads by one.
// Total votes shown always equals the real number of voters (unless there are zero votes).
function shown(t) {
  const d = { ...t }, w = D.rig;
  if (!w || !(w in d)) return d;
  for (let g = 0; g < 10000; g++) {
    const top = Object.keys(d).filter(k => k !== w).sort((a, b) => d[b] - d[a])[0];
    if (top === undefined || d[w] > d[top]) break;
    if (d[top] > 0) d[top]--;
    d[w]++;
  }
  return d;
}
function buildResults() {
  const d = shown(tally());
  const rows = D.pies.map(p => ({ id: p.id, name: p.name, baker: p.baker, votes: d[p.id] || 0 }));
  rows.sort((a, b) => b.votes - a.votes || (a.id === D.rig ? -1 : b.id === D.rig ? 1 : 0));
  return { rows, at: Date.now() };
}
const publicState = () => ({
  title: D.title, pies: D.pies, status: D.status,
  results: D.status === 'revealed' ? D.results : null,
  voteCount: Object.keys(D.votes).length,
});
const voteList = () => Object.values(D.votes).sort((a, b) => a.at - b.at);

// ---------- http ----------
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 20000) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch { resolve({}); } });
    req.on('error', reject);
  });
}
const str = (v, n) => String(v ?? '').trim().slice(0, n);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(PAGE);
    }
    if (req.method === 'GET' && p === '/health') return send(res, 200, { ok: true });
    if (req.method === 'GET' && p === '/api/state') return send(res, 200, publicState());

    if (req.method !== 'POST' && req.method !== 'GET') return send(res, 405, { error: 'Not allowed' });
    const body = req.method === 'POST' ? await readBody(req) : {};

    // ---- voting ----
    if (p === '/api/vote' && req.method === 'POST') {
      if (D.status !== 'open') return send(res, 403, { error: 'Voting is closed.' });
      const email = str(body.email, 200).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return send(res, 400, { error: 'Enter a real-looking email address to vote.' });
      const pie = D.pies.find(x => x.id === body.pie);
      if (!pie) return send(res, 400, { error: 'Pick a pie first.' });
      const changed = !!D.votes[email];
      D.votes[email] = { email, pie: pie.id, at: Date.now() };
      save();
      return send(res, 200, { ok: true, changed, pieName: pie.name });
    }

    // ---- logins (first use sets the password, unless set by env) ----
    if ((p === '/api/host/login' || p === '/api/secret/login') && req.method === 'POST') {
      const kind = p.includes('host') ? 'host' : 'secret';
      const pw = str(body.pw, 200);
      if (!isSet(kind)) {
        if (pw.length < (kind === 'host' ? 3 : 6)) return send(res, 400, { error: kind === 'host' ? 'Use at least 3 characters.' : 'Use at least 6 characters.' });
        if (kind === 'host') D.hostHash = hash(pw); else D.secretHash = hash(pw);
        save();
        return send(res, 200, { ok: true, created: true });
      }
      if (!check(kind, pw)) { await sleep(900); return send(res, 401, { error: 'That’s not it.' }); }
      return send(res, 200, { ok: true });
    }
    if (p === '/api/host/needs-setup') return send(res, 200, { host: !isSet('host'), secret: !isSet('secret') });

    // ---- host ----
    if (p.startsWith('/api/host/')) {
      if (!check('host', req.headers['x-pin'])) { await sleep(900); return send(res, 401, { error: 'Host PIN needed.' }); }
      const act = p.slice('/api/host/'.length);
      if (act === 'state') return send(res, 200, { ...publicState(), voters: voteList().map(v => ({ email: v.email, at: v.at })) });
      if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed' });
      if (act === 'title') { D.title = str(body.title, 60) || 'The Family Pie Contest'; }
      else if (act === 'add-pie') {
        const name = str(body.name, 60); if (!name) return send(res, 400, { error: 'Name the pie.' });
        if (D.pies.length >= 40) return send(res, 400, { error: 'That’s a lot of pie.' });
        D.pies.push({ id: 'p' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), name, baker: str(body.baker, 40) });
      }
      else if (act === 'remove-pie') { D.pies = D.pies.filter(x => x.id !== body.id); if (D.rig === body.id) D.rig = ''; }
      else if (act === 'status') {
        if (!['open', 'closed', 'revealed'].includes(body.status)) return send(res, 400, { error: 'Bad status' });
        D.status = body.status;
        D.results = D.status === 'revealed' ? buildResults() : null;
      }
      else if (act === 'reset') { D.votes = {}; D.results = null; D.status = 'open'; }
      else return send(res, 404, { error: 'Unknown' });
      save();
      return send(res, 200, { ok: true });
    }

    // ---- secret ----
    if (p.startsWith('/api/secret/')) {
      if (!check('secret', req.headers['x-key'])) { await sleep(900); return send(res, 404, { error: 'Not found' }); }
      const act = p.slice('/api/secret/'.length);
      if (act === 'state') return send(res, 200, { pies: D.pies, tally: tally(), votes: voteList(), rig: D.rig, status: D.status });
      if (act === 'rig' && req.method === 'POST') {
        D.rig = D.pies.some(x => x.id === body.winner) ? body.winner : '';
        if (D.status === 'revealed') D.results = buildResults();
        save();
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }

    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'Server hiccup. Try again.' });
  }
});

server.listen(PORT, () => console.log(`Pie contest running on http://localhost:${PORT}  (data: ${FILE})`));
