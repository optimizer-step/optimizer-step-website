// Runs Code.gs + Payments.gs in Node against fake Apps Script services and a fake Razorpay API.
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert');

const dir = process.argv[2];
const src = fs.readFileSync(dir + '/Code.gs', 'utf8') + '\n' + fs.readFileSync(dir + '/Payments.gs', 'utf8');

// ---------- fake spreadsheet ----------
class Range {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr: nr || 1, nc: nc || 1 }); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sheet.cell(this.r + i, this.c + j)); out.push(row); } return out; }
  setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sheet.set(this.r + i, this.c + j, x))); return this; }
  setValue(x) { this.sheet.set(this.r, this.c, x); return this; }
  getValue() { return this.sheet.cell(this.r, this.c); }
  setFontWeight() { return this; } setNote() { return this; } setNumberFormat() { return this; }
  createTextFinder(text) {
    const self = this; let entire = false, mc = true;
    const f = {
      matchEntireCell(b) { entire = b; return f; }, matchCase(b) { mc = b; return f; },
      findAll() {
        const hits = [];
        for (let i = 0; i < self.nr; i++) for (let j = 0; j < self.nc; j++) {
          let v = String(self.sheet.cell(self.r + i, self.c + j)); let t = String(text);
          if (!mc) { v = v.toLowerCase(); t = t.toLowerCase(); }
          if (entire ? v === t : v.includes(t)) hits.push({ getRow: () => self.r + i });
        }
        return hits;
      },
      findNext() { return f.findAll()[0] || null; }
    };
    return f;
  }
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  cell(r, c) { const row = this.rows[r - 1]; const v = row ? row[c - 1] : undefined; return v === undefined ? '' : v; }
  set(r, c, x) { while (this.rows.length < r) this.rows.push([]); this.rows[r - 1][c - 1] = x; }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  getLastRow() { return this.rows.length; }
  getMaxRows() { return 1000; }
  appendRow(row) { this.rows.push(row.slice()); }
  setFrozenRows() {} setColumnWidth() {}
}
const sheets = {};
const ss = {
  getSheetByName: (n) => sheets[n] || null,
  insertSheet: (n) => (sheets[n] = new Sheet(n)),
  getSpreadsheetTimeZone: () => 'Asia/Kolkata'
};

// ---------- fake Razorpay ----------
const rz = { orders: {}, payments: {}, n: 0, calls: [] };
let SECRET = 'test_secret_abc';
function rzFetch(url, opts) {
  const path = url.replace('https://api.razorpay.com/v1', '');
  const method = (opts.method || 'get').toLowerCase();
  rz.calls.push(method + ' ' + path);
  const auth = Buffer.from(opts.headers.Authorization.slice(6), 'base64').toString();
  if (!auth.endsWith(':' + SECRET)) return resp(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } });
  if (method === 'post' && path === '/orders') {
    const body = JSON.parse(opts.payload); const id = 'order_T' + (++rz.n);
    rz.orders[id] = Object.assign({ id, status: 'created' }, body); return resp(200, rz.orders[id]);
  }
  if (method === 'get' && path.startsWith('/orders?')) return resp(200, { items: [] });
  let m;
  if (method === 'get' && (m = path.match(/^\/orders\/(order_\w+)\/payments$/))) {
    return resp(200, { items: Object.values(rz.payments).filter((p) => p.order_id === m[1]) });
  }
  if (method === 'get' && (m = path.match(/^\/payments\/(pay_\w+)$/))) {
    return rz.payments[m[1]] ? resp(200, rz.payments[m[1]]) : resp(400, { error: { description: 'not found' } });
  }
  if (method === 'post' && (m = path.match(/^\/payments\/(pay_\w+)\/capture$/))) {
    const p = rz.payments[m[1]]; p.status = 'captured'; return resp(200, p);
  }
  return resp(404, { error: { description: 'no route ' + path } });
}
function resp(code, body) { return { getResponseCode: () => code, getContentText: () => JSON.stringify(body) }; }
function pay(orderId, status) {
  const id = 'pay_P' + (++rz.n);
  rz.payments[id] = { id, order_id: orderId, status: status || 'captured', amount: rz.orders[orderId].amount, currency: 'INR', method: 'upi', created_at: Math.floor(Date.now() / 1000) };
  return id;
}
const sign = (o, p, s) => crypto.createHmac('sha256', s || SECRET).update(o + '|' + p).digest('hex');

// ---------- fake Apps Script services ----------
const mails = []; const meta = [];
const props = {};
const cacheStore = {};
const ctx = {
  console: { error: () => {}, log: console.log },
  Logger: { log: () => {} },
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush: () => {} },
  CacheService: { getScriptCache: () => ({ get: (k) => (k in cacheStore ? cacheStore[k] : null), put: (k, v) => { cacheStore[k] = v; }, remove: (k) => { delete cacheStore[k]; }, removeAll: (ks) => ks.forEach((k) => delete cacheStore[k]) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null) }) },
  UrlFetchApp: { fetch: (url, opts) => { if (url.includes('graph.facebook.com')) { meta.push(JSON.parse(opts.payload)); return resp(200, {}); } if (url.includes('cashfree.com')) return cfFetch(url, opts); return rzFetch(url, opts); } },
  MailApp: { sendEmail: (m) => mails.push(m), getRemainingDailyQuota: () => 100 },
  ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return JSON.parse(this.s); } }), MimeType: { JSON: 'json' } },
  Utilities: {
    computeHmacSha256Signature: (text, key) => Array.from(crypto.createHmac('sha256', key).update(text, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    computeDigest: (alg, text) => Array.from(crypto.createHash('sha256').update(text, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    base64Encode: (s) => Buffer.from(s).toString('base64'),
    formatDate: (d, tz, fmt) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
    Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' }
  }
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const run = (code) => vm.runInContext(code, ctx);
const post = (data) => run('doPost')({ postData: { contents: JSON.stringify(data) } });
const get = (params) => run('doGet')({ parameter: params });

// Signups sheet with one founding student.
const HEADERS = run('HEADERS');
sheets.Signups = new Sheet('Signups');
sheets.Signups.appendRow(HEADERS);
const signupRow = HEADERS.map((h) => ({ Timestamp: new Date(), Status: 'founding', Seat: 1, Name: 'Asha Founder', Email: 'asha@example.com' }[h] || ''));
sheets.Signups.appendRow(signupRow);
sheets.Settings = new Sheet('Settings'); sheets.Settings.appendRow(['Key', 'Value']);

// ---------- fake Cashfree (hoisted into the harness head) ----------
var cf;
function cfFetch(url, opts) {
  cf = cf || { orders: {}, payments: {}, n: 0, calls: [], base: '' };
  const base = url.startsWith('https://sandbox.cashfree.com/pg') ? 'sandbox' : 'production';
  const path = url.replace(/^https:\/\/(sandbox|api)\.cashfree\.com\/pg/, '');
  const method = (opts.method || 'get').toLowerCase();
  cf.calls.push(base + ' ' + method + ' ' + path);
  const h = opts.headers;
  if (!h['x-api-version']) return resp(400, { message: 'x-api-version missing' });
  if (h['x-client-id'] !== CF.id || h['x-client-secret'] !== CF.secret || base !== CF.env) return resp(401, { message: 'authentication Failed', code: 'request_failed' });
  let m;
  if (method === 'post' && path === '/orders') {
    const b = JSON.parse(opts.payload);
    if (!/^[A-Za-z0-9_-]{3,45}$/.test(b.order_id)) return resp(400, { message: 'order_id invalid' });
    if (!/^(\d{10}|\+\d{8,15})$/.test(b.customer_details.customer_phone)) return resp(400, { message: 'customer_phone invalid' });
    if (!/^[A-Za-z0-9_-]{3,50}$/.test(b.customer_details.customer_id)) return resp(400, { message: 'customer_id invalid' });
    if (cf.orders[b.order_id]) return resp(409, { message: 'order already exists' });
    cf.orders[b.order_id] = Object.assign({ order_status: 'ACTIVE', payment_session_id: 'session_' + (++cf.n) }, b);
    return resp(200, cf.orders[b.order_id]);
  }
  if (method === 'get' && (m = path.match(/^\/orders\/([^/]+)\/payments$/))) {
    const id = decodeURIComponent(m[1]);
    if (!cf.orders[id]) return resp(404, { message: 'order not found' });
    return resp(200, Object.values(cf.payments).filter((p) => p.order_id === id));
  }
  if (method === 'get' && (m = path.match(/^\/orders\/([^/]+)$/))) {
    const id = decodeURIComponent(m[1]);
    return cf.orders[id] ? resp(200, cf.orders[id]) : resp(404, { message: 'order not found' });
  }
  return resp(404, { message: 'no route ' + path });
}
function cfPay(orderId, status, amount) {
  const id = 1000 + (++cf.n);
  cf.payments[id] = { cf_payment_id: id, order_id: orderId, payment_status: status || 'SUCCESS', payment_amount: amount == null ? cf.orders[orderId].order_amount : amount, payment_group: 'upi', payment_time: '2026-12-18T12:15:06+05:30', payment_completion_time: '2026-12-18T12:15:30+05:30' };
  return String(id);
}
var CF = { id: 'TEST1234abcd', secret: 'cfsk_ma_test_abc', env: 'sandbox' };

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok  ' + name); }
const buyer = (email, extra) => Object.assign({ kind: 'order', product: 'cohort1', name: 'Test Buyer', email, phone: '98765 43210', terms: true, page: '/cohort/', device: 'desktop', elapsedMs: 9000, attribution: { utm_source: 'ig' }, meta: { fbp: 'fb.1.1.2', ua: 'UA' } }, extra || {});
const PAY = () => sheets.Payments.rows;
const col = (h) => run('PAYCOL')[h] - 1;
const fresh = () => Object.keys(cacheStore).forEach((k) => delete cacheStore[k]);
run('setupPayments()');

check('Cashfree sandbox keys alone: products list it as test', () => {
  props.CASHFREE_APP_ID = CF.id; props.CASHFREE_SECRET = CF.secret; fresh();
  const r = get({ action: 'products', ids: 'cohort1' });
  assert.strictEqual(r.mode, 'test');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.gateways)), [{ id: 'cashfree', mode: 'test' }]);
  assert.match(run('testCashfreeKeys()'), /Keys work \(sandbox\)/);
});

check('wrong Cashfree secret is reported', () => {
  props.CASHFREE_SECRET = 'cfsk_ma_test_wrong';
  assert.match(run('testCashfreeKeys()'), /refused the keys: 401/);
  props.CASHFREE_SECRET = CF.secret;
});

let o;
check('preview order through Cashfree: session id, sandbox, 10-digit phone, return url', () => {
  o = post(buyer('ravi@example.com', { preview: true, gateway: 'cashfree' }));
  assert.ok(o.ok, JSON.stringify(o));
  assert.strictEqual(o.gateway, 'cashfree');
  assert.strictEqual(o.cf_mode, 'sandbox');
  assert.match(o.order_id, /^cf-cohort1-\d+-[a-z0-9]+$/);
  assert.ok(o.payment_session_id);
  assert.ok(!('key_id' in o));
  const sent = cf.orders[o.order_id];
  assert.strictEqual(sent.order_amount, 3999);
  assert.strictEqual(sent.customer_details.customer_phone, '9876543210');
  assert.strictEqual(sent.order_meta.return_url, 'https://www.optimizerstep.com/cohort/?checkout=test&cf_order=' + o.order_id);
  const row = PAY()[PAY().length - 1];
  assert.strictEqual(row[col('Order ID')], o.order_id);
  assert.match(row[col('Flags')], /test/);
});

check('sandbox gateway refuses buyers without ?checkout=test once the sale is open', () => {
  const PR = run('PRCOL');
  sheets.Products.rows[1][PR['Opens (IST)'] - 1] = new Date(Date.now() - 3600e3); fresh();
  assert.match(post(buyer('real@example.com', { gateway: 'cashfree' })).error, /not switched on/);
  assert.match(post(buyer('real@example.com')).error, /not switched on/);
  sheets.Products.rows[1][PR['Opens (IST)'] - 1] = new Date(Date.now() + 30 * 86400e3); fresh();
});

check('closed window, no payment: unpaid, row stays created', () => {
  const r = post({ kind: 'cfpayment', order_id: o.order_id });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.unpaid, true);
  assert.strictEqual(PAY().find((x) => x[col('Order ID')] === o.order_id)[col('Status')], 'created');
});

check('pending UPI payment answers pending', () => {
  const pid = cfPay(o.order_id, 'PENDING');
  assert.strictEqual(post({ kind: 'cfpayment', order_id: o.order_id }).pending, true);
  delete cf.payments[pid];
});

check('bad order ids are refused without a Cashfree call', () => {
  const n = cf.calls.length;
  assert.match(post({ kind: 'cfpayment', order_id: '../orders' }).error, /could not read/);
  assert.match(post({ kind: 'cfpayment', order_id: 'order_ABC' }).error, /could not read/);
  assert.strictEqual(cf.calls.length, n);
});

check('paid: row paid with Cashfree method, test email names Cashfree, Meta skipped, idempotent', () => {
  cfPay(o.order_id, 'FAILED');
  const pid = cfPay(o.order_id, 'SUCCESS');
  const r = post({ kind: 'cfpayment', order_id: o.order_id });
  assert.ok(r.ok && r.paid, JSON.stringify(r));
  assert.strictEqual(r.payment_id, pid);
  const row = PAY().find((x) => x[col('Order ID')] === o.order_id);
  assert.strictEqual(row[col('Status')], 'paid');
  assert.strictEqual(String(row[col('Payment ID')]), pid);
  assert.strictEqual(row[col('Method')], 'upi (Cashfree)');
  assert.strictEqual(row[col('Meta')], 'skipped (test)');
  assert.ok(!/amount-mismatch/.test(row[col('Flags')]));
  const mine = mails.filter((m) => m.to === 'ravi@example.com');
  assert.strictEqual(mine.length, 1);
  assert.match(mine[0].body, /Cashfree's test mode/);
  const n = mails.length;
  assert.ok(post({ kind: 'cfpayment', order_id: o.order_id }).paid);
  assert.strictEqual(mails.length, n);
});

check('both gateways: products list both; the browser picks; razorpay still works', () => {
  props.RAZORPAY_KEY_ID = 'rzp_test_KEY'; props.RAZORPAY_KEY_SECRET = SECRET; fresh();
  const r = get({ action: 'products', ids: 'cohort1' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.gateways)).map((g) => g.id), ['razorpay', 'cashfree']);
  const a = post(buyer('a@example.com', { preview: true, gateway: 'razorpay' }));
  assert.strictEqual(a.gateway, 'razorpay');
  assert.match(a.order_id, /^order_/);
  assert.strictEqual(a.amount, 399900);
  const b = post(buyer('b@example.com', { preview: true, gateway: 'cashfree' }));
  assert.strictEqual(b.gateway, 'cashfree');
  assert.match(post(buyer('c@example.com', { preview: true, gateway: 'paypal' })).error, /isn't available/);
});

check('live Cashfree + test Razorpay: real buyers get Cashfree only, founding price applies', () => {
  CF = { id: '12345abcdef', secret: 'cfsk_ma_prod_xyz', env: 'production' };
  props.CASHFREE_APP_ID = CF.id; props.CASHFREE_SECRET = CF.secret;
  const PR = run('PRCOL');
  sheets.Products.rows[1][PR['Opens (IST)'] - 1] = new Date(Date.now() - 3600e3);
  sheets.Products.rows[1][PR['Closes (IST)'] - 1] = new Date(Date.now() + 86400e3); fresh();
  const r = get({ action: 'products', ids: 'cohort1' });
  assert.strictEqual(r.mode, 'live');
  assert.strictEqual(r.products[0].state, 'open');
  assert.match(post(buyer('x@example.com', { gateway: 'razorpay' })).error, /not switched on/);
  const d = post(buyer('asha@example.com'));
  assert.ok(d.ok, JSON.stringify(d));
  assert.strictEqual(d.gateway, 'cashfree');
  assert.strictEqual(d.cf_mode, 'production');
  assert.strictEqual(d.price, 2399);
  assert.strictEqual(d.test, false);
  assert.ok(cf.calls[cf.calls.length - 1].startsWith('production post /orders'));
});

check('live Cashfree payment: Meta Purchase sent, live email names Cashfree, seat taken', () => {
  props.META_CAPI_TOKEN = 'tok';
  const d = post(buyer('live1@example.com', { gateway: 'cashfree' }));
  const pid = cfPay(d.order_id, 'SUCCESS');
  const r = post({ kind: 'cfpayment', order_id: d.order_id });
  assert.ok(r.paid);
  assert.strictEqual(meta[meta.length - 1].data[0].event_id, 'purchase-' + pid);
  const m = mails.filter((x) => x.to === 'live1@example.com')[0];
  assert.match(m.body, /through Cashfree\. Your payment ID is /);
  assert.ok(!/Razorpay/.test(m.body));
  fresh();
  assert.strictEqual(get({ action: 'products', ids: 'cohort1' }).products[0].left, 24);
  assert.match(post(buyer('live1@example.com', { gateway: 'cashfree' })).error, /can't start another payment/);
});

check('paymentsTick: records a Cashfree payment the browser missed, abandons an old unpaid one', () => {
  const d = post(buyer('quiet@example.com', { gateway: 'cashfree' }));
  PAY()[PAY().length - 1][col('Timestamp')] = new Date(Date.now() - 5 * 60e3);
  cfPay(d.order_id, 'SUCCESS');
  const e = post(buyer('gone@example.com', { gateway: 'cashfree' }));
  PAY()[PAY().length - 1][col('Timestamp')] = new Date(Date.now() - 25 * 3600e3);
  const out = run('paymentsTick()');
  assert.match(out, /recorded 1/, out);
  assert.strictEqual(PAY().find((x) => x[col('Order ID')] === d.order_id)[col('Status')], 'paid');
  assert.strictEqual(PAY().find((x) => x[col('Order ID')] === e.order_id)[col('Status')], 'abandoned');
});

check('amount mismatch on Cashfree is flagged', () => {
  const d = post(buyer('odd@example.com', { gateway: 'cashfree' }));
  cfPay(d.order_id, 'SUCCESS', 1);
  post({ kind: 'cfpayment', order_id: d.order_id });
  assert.match(PAY().find((x) => x[col('Order ID')] === d.order_id)[col('Flags')], /amount-mismatch 1/);
});

check('CASHFREE_ENV overrides the guess', () => {
  props.CASHFREE_ENV = 'sandbox';
  assert.strictEqual(run('cashfreeKeys_()').env, 'sandbox');
  delete props.CASHFREE_ENV;
  assert.strictEqual(run('cashfreeKeys_()').env, 'production');
});


/* ---------------- Builder Lab ---------------- */
const lastRow = () => PAY()[PAY().length - 1];
const byOrder = (id) => PAY().find((x) => x[col('Order ID')] === id);
const labOrder = (email, extra) => post(buyer(email, Object.assign({ product: 'lab1', gateway: 'cashfree' }, extra || {})));
const cohortOrder = (email, extra) => post(buyer(email, Object.assign({ gateway: 'cashfree' }, extra || {})));
const settle = (order, when) => {
  const pid = cfPay(order.order_id, 'SUCCESS');
  if (when) { cf.payments[pid].payment_time = when; cf.payments[pid].payment_completion_time = when; }
  const r = post({ kind: 'cfpayment', order_id: order.order_id });
  assert.ok(r.paid, JSON.stringify(r));
};
const labRow = () => sheets.Products.rows.find((r) => r[0] === 'lab1');
const openLab = () => { const PR = run('PRCOL'); labRow()[PR['Opens (IST)'] - 1] = new Date(Date.now() - 3600e3); labRow()[PR['Closes (IST)'] - 1] = new Date(Date.now() + 86400e3); labRow()[PR['Status'] - 1] = 'open'; fresh(); };

check('setupLab adds one row, and only once', () => {
  assert.strictEqual(run('setupLab()'), 'Added');
  assert.strictEqual(run('setupLab()'), 'Already there');
  assert.strictEqual(sheets.Products.rows.filter((r) => r[0] === 'lab1').length, 1);
  assert.match(labOrder('early@example.com').error, /Enrolment opens on/);
  openLab();
});

check('lab price: 499, founding 299, returns to /lab/, email links to /lab/', () => {
  const a = labOrder('lab1@example.com');
  assert.strictEqual(a.price, 499);
  assert.match(cf.orders[a.order_id].order_meta.return_url, /\/lab\/\?cf_order=/);
  settle(a);
  const m = mails.filter((x) => x.to === 'lab1@example.com')[0];
  assert.match(m.body, /16 January 2027/); assert.match(m.body, /optimizerstep\.com\/lab\//); assert.ok(!/\/cohort\//.test(m.body));
  assert.strictEqual(labOrder('asha@example.com').price, 299);
});

check('a paid lab comes off the cohort price, by email, and the buyer is told', () => {
  const c = cohortOrder('LAB1@example.com');
  assert.strictEqual(c.price, 3500); assert.strictEqual(c.lab_credit, 499);
  assert.strictEqual(cf.orders[c.order_id].order_amount, 3500);
  settle(c, '2027-01-12T10:00:00+05:30');
  assert.match(byOrder(c.order_id)[col('Flags')], /lab-credit 499/);
  assert.ok(!/lab-included|amount-mismatch/.test(byOrder(c.order_id)[col('Flags')]));
  assert.match(mails.filter((x) => x.to === 'lab1@example.com').pop().body, /₹499 you paid for the Builder Lab has been taken off/);
  assert.strictEqual(cohortOrder('nolab@example.com').price, 3999);
});

check('unpaid, refunded and test lab rows give no credit', () => {
  labOrder('unpaid@example.com');
  assert.strictEqual(cohortOrder('unpaid@example.com').price, 3999);
  const r = labOrder('back@example.com'); settle(r);
  byOrder(r.order_id)[col('Status')] = 'refunded';
  assert.strictEqual(cohortOrder('back@example.com').price, 3999);
  const t = labOrder('tester@example.com'); settle(t);
  byOrder(t.order_id)[col('Flags')] = 'test';
  assert.strictEqual(cohortOrder('tester@example.com').price, 3999);
});

check('founding student: 299 lab, then 2100 for the cohort', () => {
  settle(labOrder('asha@example.com'));
  assert.strictEqual(cohortOrder('asha@example.com').price, 2100);
});

check('cohort bought by 10 Jan includes the lab; bought later it does not', () => {
  const a = cohortOrder('weekend@example.com'); settle(a, '2027-01-10T23:58:00+05:30');
  assert.match(byOrder(a.order_id)[col('Flags')], /lab-included/);
  assert.match(mails.filter((x) => x.to === 'weekend@example.com')[0].body, /includes the Builder Lab/);
  assert.match(labOrder('weekend@example.com').error, /already have a lab seat/);
  const b = cohortOrder('late@example.com'); settle(b, '2027-01-11T00:01:00+05:30');
  assert.ok(!/lab-included/.test(byOrder(b.order_id)[col('Flags')]));
  assert.ok(labOrder('late@example.com').ok);
});

check('lab: second payment refused, full and closed states, cohort seats untouched', () => {
  assert.match(labOrder('lab1@example.com').error, /can't start another payment/);
  const PR = run('PRCOL');
  labRow()[PR['Seats'] - 1] = 1; fresh();
  assert.match(labOrder('n1@example.com').error, /All seats are taken/);
  labRow()[PR['Seats'] - 1] = 30; labRow()[PR['Status'] - 1] = 'closed'; fresh();
  assert.match(labOrder('n1@example.com').error, /closed/);
  openLab();
  const paidCohort = PAY().slice(1).filter((x) => x[col('Product')] === 'cohort1' && x[col('Status')] === 'paid' && !/\btest\b/.test(x[col('Flags')])).length;
  assert.strictEqual(get({ action: 'products', ids: 'cohort1' }).products[0].left, 25 - paidCohort);
});

console.log(passed + ' checks passed');
