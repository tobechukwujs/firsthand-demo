'use strict';
const express = require('express');
const QRCode = require('qrcode');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'demo-admin';
if (!process.env.ADMIN_TOKEN) console.warn('WARNING: ADMIN_TOKEN not set, using "demo-admin"');

const SEATS = 10;
const PILOT_NAMES = ['Aisha', 'Chidinma', 'Tunde', 'Halima', 'Emeka', 'Bola', 'Ngozi', 'Yusuf', 'Funke', 'Ifeanyi'];

let circle;
let events;
let txnCounter;
let orderCounter = 0;
let fundedTimer = null;

function freshCircle() {
  return {
    id: 'circle-1',
    name: 'Akoka Tailors Circle 1',
    seatCount: SEATS,
    tool: 'Industrial sewing machine',
    toolPrice: 400000,
    status: 'OPEN',
    members: [],
    order: null,
    version: 1,
  };
}

function resetState() {
  if (fundedTimer) { clearTimeout(fundedTimer); fundedTimer = null; }
  const v = circle ? circle.version : 0;
  circle = freshCircle();
  circle.version = v + 1;
  events = [];
  txnCounter = 0;
}
resetState();

function log(text) {
  events.unshift({ time: new Date().toISOString(), text });
  if (events.length > 50) events.length = 50;
}
function bump() { circle.version++; }
const pad = (n, w) => String(n).padStart(w, '0');

function lowestFreeSeat() {
  const taken = new Set(circle.members.map((m) => m.seat));
  for (let s = 1; s <= SEATS; s++) if (!taken.has(s)) return s;
  return null;
}

function addMember(name, paid) {
  const seat = lowestFreeSeat();
  if (seat === null) return null;
  const m = {
    id: crypto.randomBytes(8).toString('hex'),
    seat, name,
    joinedAt: new Date().toISOString(),
    paid: false, amount: 100, paidAt: null, ref: null,
  };
  circle.members.push(m);
  circle.members.sort((a, b) => a.seat - b.seat);
  log(`${name} joined seat ${seat}`);
  if (paid) markPaid(m, true);
  return m;
}

function markPaid(m, quiet) {
  if (m.paid) return;
  m.paid = true;
  m.paidAt = new Date().toISOString();
  m.ref = `FH-TXN-${pad(++txnCounter, 4)}`;
  log(`${m.name} contributed ₦${m.amount}`);
}

function checkFunded() {
  if (circle.status !== 'OPEN') return;
  if (circle.members.length === SEATS && circle.members.every((m) => m.paid)) {
    circle.status = 'FUNDED';
    log('All 10 seats paid. Circle funded.');
    fundedTimer = setTimeout(() => {
      fundedTimer = null;
      if (circle.status !== 'FUNDED') return;
      const total = circle.toolPrice * SEATS;
      circle.order = {
        id: `PO-${pad(++orderCounter, 4)}`,
        dealer: 'Tool dealer, Yaba',
        qty: SEATS,
        amount: total,
        downPayments: Math.round(total * 0.1),
        financed: total - Math.round(total * 0.1),
        createdAt: new Date().toISOString(),
      };
      circle.status = 'ORDER_SENT';
      log(`Bulk order ${circle.order.id} sent to ${circle.order.dealer}`);
      bump();
    }, 2000);
  }
}

// ---------- app ----------
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '2kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: [] }));

// rate limit for /api/join: 5 per IP per minute
const JOIN_LIMIT = parseInt(process.env.JOIN_LIMIT, 10) || 5;
const joinHits = new Map();
setInterval(() => {
  const cutoff = Date.now() - 60000;
  for (const [ip, arr] of joinHits) {
    const rest = arr.filter((t) => t > cutoff);
    if (rest.length) joinHits.set(ip, rest); else joinHits.delete(ip);
  }
}, 30000).unref();
function joinLimiter(req, res, next) {
  const now = Date.now();
  const arr = (joinHits.get(req.ip) || []).filter((t) => t > now - 60000);
  if (arr.length >= JOIN_LIMIT) return res.status(429).json({ error: 'Too many attempts, wait a minute.' });
  arr.push(now);
  joinHits.set(req.ip, arr);
  next();
}

function adminAuth(req, res, next) {
  if (req.get('x-admin-token') !== ADMIN_TOKEN) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

const page = (f) => (req, res) => res.sendFile(path.join(__dirname, 'public', f));
app.get('/', (req, res) => res.redirect('/screen'));
app.get('/join', page('join.html'));
app.get('/screen', page('screen.html'));
app.get('/bank', page('bank.html'));
app.get('/admin', page('admin.html'));

app.get('/api/circle', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ...circle, events: events.slice(0, 20) });
});

app.get('/api/qr', async (req, res) => {
  try {
    const svg = await QRCode.toString(`${PUBLIC_URL}/join`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=60').send(svg);
  } catch (e) {
    res.status(500).json({ error: 'QR failed' });
  }
});

app.get('/api/config', (req, res) => res.json({ joinUrl: `${PUBLIC_URL}/join` }));

app.post('/api/join', joinLimiter, (req, res) => {
  const raw = req.body && req.body.name;
  const name = typeof raw === 'string' ? raw.trim().slice(0, 20).trim() : '';
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (circle.status !== 'OPEN' || circle.members.length >= SEATS) {
    return res.status(409).json({ error: 'This circle is full.' });
  }
  const m = addMember(name, false);
  bump();
  res.json({ memberId: m.id, seat: m.seat });
});

app.post('/api/contribute', (req, res) => {
  const id = req.body && req.body.memberId;
  const m = typeof id === 'string' ? circle.members.find((x) => x.id === id) : null;
  if (!m) return res.status(404).json({ error: 'Unknown member' });
  if (!m.paid) {
    markPaid(m);
    checkFunded();
    bump();
  }
  res.json({ ok: true, ref: m.ref, seat: m.seat });
});

app.post('/api/admin/seed', adminAuth, (req, res) => {
  let n = parseInt(req.query.n, 10);
  if (!Number.isFinite(n)) n = 6;
  n = Math.max(0, Math.min(SEATS - 1, n));
  resetState();
  for (let i = 0; i < n; i++) addMember(PILOT_NAMES[i % PILOT_NAMES.length], true);
  checkFunded();
  bump();
  res.json({ ok: true, members: circle.members.length });
});

app.post('/api/admin/fill', adminAuth, (req, res) => {
  if (circle.status === 'OPEN') {
    circle.members.forEach((m) => markPaid(m));
    const used = new Set(circle.members.map((m) => m.name));
    let i = 0;
    while (circle.members.length < SEATS) {
      let name = PILOT_NAMES[i++ % PILOT_NAMES.length];
      if (used.has(name)) name = `${name} ${i}`.slice(0, 20);
      used.add(name);
      addMember(name, true);
    }
    checkFunded();
    bump();
  }
  res.json({ ok: true, status: circle.status });
});

app.post('/api/admin/reset', adminAuth, (req, res) => {
  resetState();
  joinHits.clear();
  res.json({ ok: true });
});

// error handling: bad JSON etc. never crashes
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (res.headersSent) return next(err);
  res.status(status).json({ error: status === 500 ? 'Server error' : 'Bad request' });
});
process.on('uncaughtException', (e) => console.error('uncaught', e));
process.on('unhandledRejection', (e) => console.error('unhandled', e));

app.listen(PORT, () => console.log(`FirstHand demo on ${PUBLIC_URL} (port ${PORT})`));
