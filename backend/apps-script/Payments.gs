/**
 * Optimizer Step — paid enrolment through Razorpay or Cashfree (the site's /cohort/ page).
 *
 *   GET  ?action=products&ids=cohort1,cohort1-review
 *        -> { ok, mode: live|test|off, gateways: [{ id: razorpay|cashfree, mode: live|test }],
 *             products: [{ id, name, price, founding_price, seats, left, state, opens, closes }] }
 *        state: before | open | full | closed. Counts only, never names.
 *   POST { kind: "order", gateway, product, name, email, phone, terms, preview, attribution, page, device, elapsedMs, meta }
 *        Razorpay -> { ok, gateway, order_id, key_id, amount (paise), currency, product, price, description, founding, prefill, test }
 *        Cashfree -> { ok, gateway, order_id, payment_session_id, cf_mode, currency, product, price, description, founding, prefill, test }
 *        The price always comes from the Products sheet, never from the browser. A founding student (an active
 *        founding row in Signups with the same email) pays the founding price.
 *   POST { kind: "payment", order_id, payment_id, signature }   (Razorpay)
 *   POST { kind: "cfpayment", order_id }                         (Cashfree)
 *        -> { ok, paid, product, amount, payment_id } once the gateway confirms the payment.
 *
 * The keys live in Project Settings -> Script properties, never in this file or on the website:
 *   RAZORPAY_KEY_ID      rzp_test_... while testing, rzp_live_... once the account is activated
 *   RAZORPAY_KEY_SECRET  the secret Razorpay shows once, when the key is generated
 *   CASHFREE_APP_ID      the App ID from Cashfree's Developers > API Keys (sandbox or production)
 *   CASHFREE_SECRET      the Secret Key shown next to it
 *   CASHFREE_ENV         optional: sandbox or production. Without it, a TEST... App ID or a _test_ secret means sandbox.
 * A gateway in test mode only takes orders from the page opened with ?checkout=test, so a real buyer never pays
 * in test mode; there a product also takes orders before it opens. Those rows are flagged "test": they never
 * count as seats and never reach Meta.
 *
 * Products sheet: one row per thing for sale (price, founding price, seats, the dates it is on sale).
 * Payments sheet: one row per order. Status: created -> paid, or abandoned after a day without payment.
 * Type "refunded" or "removed" into Status by hand; either frees the seat.
 *
 * paymentsTick() records payments whose browser never reported back (a closed tab, a lost connection)
 * and marks unpaid orders "abandoned". Give it a time-driven trigger every 10 minutes.
 * Run setupPayments() once from the editor: it adds both sheets.
 */

const PRODUCTS_SHEET = 'Products';
const PAYMENTS_SHEET = 'Payments';
const PRODUCT_HEADERS = [
  'ID', 'Name', 'Price (INR)', 'Founding price (INR)', 'Seats', 'Seat group', 'Group seats',
  'Opens (IST)', 'Closes (IST)', 'Status', 'Email details'
];
const PRCOL = PRODUCT_HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});
const PAY_HEADERS = [
  'Timestamp', 'Status', 'Product', 'Amount (INR)', 'Price', 'Name', 'Email', 'Phone', 'Order ID', 'Payment ID',
  'Method', 'Paid at', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'Click ID',
  'Referrer', 'Landing page', 'First touch', 'Page', 'Device', 'Email sent', 'Meta', 'Flags', 'Ad match'
];
const PAYCOL = PAY_HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});
const RAZORPAY_API = 'https://api.razorpay.com/v1';
const CASHFREE_API = { sandbox: 'https://sandbox.cashfree.com/pg', production: 'https://api.cashfree.com/pg' };
const CASHFREE_API_VERSION = '2025-01-01';
const GATEWAY_NAMES = { razorpay: 'Razorpay', cashfree: 'Cashfree' };
const HOLD_MINUTES = 20;          // an unpaid order keeps its seat this long, so two buyers can't take the last one
const ABANDON_AFTER_HOURS = 24;   // paymentsTick() gives up on an unpaid order after this
const PRODUCTS_CACHE_SECONDS = 30;

const COHORT1_DETAILS = 'Sessions: Saturdays 30 Jan, 6 Feb, 13 Feb and 20 Feb 2027, 1:00 to 3:30 PM IST, live on Google Meet, ' +
  'with half an hour of live help right after each session, 3:30 to 4:00 PM IST. Every session is recorded for the cohort. ' +
  'The Meet link and the setup steps come by email before Session 1. Questions between sessions: reply to any cohort email, or bring them to the live help. ' +
  'Cohort 1 runs if at least 6 people enrol by Wed 27 Jan. If fewer do, it moves to Cohort 2 from Sat 27 Mar and you choose: the new dates or a full refund. ' +
  'You can get a full refund until Session 2 starts: reply to this email with your payment ID.';
const FIRST_PRODUCTS = [
  ['cohort1', 'Cohort 1: Applied AI Engineering (LLMs, RAG & Agents)', 3999, 2399, 25, 'cohort1', 25,
    '2027-01-09T11:00:00+05:30', '2027-01-27T23:59:00+05:30', 'open', COHORT1_DETAILS],
  ['cohort1-review', 'Cohort 1 + Code Review: Applied AI Engineering (LLMs, RAG & Agents)', 6999, 4199, 8, 'cohort1', 25,
    '2027-01-09T11:00:00+05:30', '2027-01-27T23:59:00+05:30', 'open',
    COHORT1_DETAILS + ' Your Code Review seat adds two written reviews of your project repo and one 20-minute call during the cohort.']
];

// The Builder Lab: a small paid class. What someone paid for it comes off a Cohort 1 seat bought with the same
// email, and Cohort 1 seats bought before LAB_INCLUDED_UNTIL include a lab seat.
const LAB_ID = 'lab1';
const LAB_GROUP = 'lab1';
const LAB_COHORT_GROUP = 'cohort1';
const LAB_INCLUDED_UNTIL = '2027-01-10T23:59:59+05:30';
const LAB_PRODUCT = [LAB_ID, 'Builder Lab: your own PDF app, working in 3 hours', 499, 299, 30, LAB_GROUP, 30,
  '2027-01-09T11:00:00+05:30', '2027-01-15T18:00:00+05:30', 'open',
  'The lab is on Saturday 16 January 2027, 1:00 to 4:00 PM IST, live on Google Meet. The Meet link and the setup steps come by email ' +
  'by Friday 15 January. Bring a laptop, a Google account and one PDF with text you can select (not a scan, nothing private). ' +
  'What you paid comes off the price of a Cohort 1 seat if you enrol by Wed 27 January: use this same email. ' +
  'You can get a full refund until Friday 15 January, 6:00 PM IST: reply to this email with your payment ID.'];

/* ------------------------------------------------------------------ */
/* One-time setup (run from the editor)                                */
/* ------------------------------------------------------------------ */

function setupPayments() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let products = ss.getSheetByName(PRODUCTS_SHEET);
  if (!products) {
    products = ss.insertSheet(PRODUCTS_SHEET);
    products.getRange(1, 1, 1, PRODUCT_HEADERS.length).setValues([PRODUCT_HEADERS]).setFontWeight('bold');
    products.setFrozenRows(1);
    const rows = FIRST_PRODUCTS.map(function (p) {
      const row = p.slice();
      row[7] = new Date(p[7]);
      row[8] = new Date(p[8]);
      return row;
    });
    products.getRange(2, 1, rows.length, PRODUCT_HEADERS.length).setValues(rows);
    products.getRange(2, PRCOL['Opens (IST)'], rows.length, 2).setNumberFormat('ddd d mmm yyyy, hh:mm');
    products.getRange(1, PRCOL['Status']).setNote('open: on sale between Opens and Closes. closed: not on sale.');
    products.getRange(1, PRCOL['Seat group']).setNote('Products with the same group share "Group seats" (Cohort and Cohort + Code Review share 25).');
    products.getRange(1, PRCOL['Email details']).setNote('Goes into the confirmation email under "What happens next".');
    products.setColumnWidth(PRCOL['Name'], 320);
    products.setColumnWidth(PRCOL['Email details'], 420);
  }
  let payments = ss.getSheetByName(PAYMENTS_SHEET);
  if (!payments) {
    payments = ss.insertSheet(PAYMENTS_SHEET);
    payments.getRange(1, 1, 1, PAY_HEADERS.length).setValues([PAY_HEADERS]).setFontWeight('bold');
    payments.setFrozenRows(1);
    payments.getRange(1, PAYCOL['Status']).setNote('created -> paid, or abandoned after a day without payment. Type refunded or removed by hand: either frees the seat.');
    payments.getRange(2, PAYCOL['Order ID'], payments.getMaxRows() - 1, 2).setNumberFormat('@');
    payments.getRange(2, PAYCOL['Phone'], payments.getMaxRows() - 1, 1).setNumberFormat('@');
  }
  const zone = ss.getSpreadsheetTimeZone();
  const message = 'Payments sheets ready.' + (zone === TZ ? '' : ' Note: this spreadsheet uses the time zone ' + zone +
    ', so dates typed into Products are read in that zone. File > Settings > Time zone: (GMT+05:30) India keeps them in IST.');
  Logger.log(message);
  return message;
}

// Run from the editor after pasting the keys into Script properties: checks that Razorpay accepts them.
// Run once from the editor, after setupPayments(): adds the Builder Lab row to the Products sheet. Does nothing twice.
function setupLab() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  if (!sheet) throw new Error('Run setupPayments() first: the Products sheet is missing.');
  if (readProducts_()[LAB_ID]) { Logger.log('The lab is already in Products.'); return 'Already there'; }
  const row = LAB_PRODUCT.slice();
  row[7] = new Date(row[7]);
  row[8] = new Date(row[8]);
  sheet.appendRow(row);
  sheet.getRange(sheet.getLastRow(), PRCOL['Opens (IST)'], 1, 2).setNumberFormat('ddd d mmm yyyy, hh:mm');
  forgetProducts_();
  Logger.log('Builder Lab added to Products.');
  return 'Added';
}

function testRazorpayKeys() {
  const keys = razorpayKeys_();
  if (!keys) {
    Logger.log('Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Project Settings > Script properties first.');
    return 'no keys';
  }
  const res = razorpay_('get', '/orders?count=1', null, keys);
  const out = res.error ? 'Razorpay refused the keys: ' + res.error : 'Keys work (' + keys.mode + ' mode).';
  Logger.log(out);
  return out;
}

// Run from the editor after pasting the Cashfree keys into Script properties.
function testCashfreeKeys() {
  const keys = cashfreeKeys_();
  if (!keys) {
    Logger.log('Add CASHFREE_APP_ID and CASHFREE_SECRET in Project Settings > Script properties first.');
    return 'no keys';
  }
  // An order that doesn't exist answers 404 when the keys are right, 401 when they are not.
  const res = cashfree_('get', '/orders/os-key-check-' + Date.now(), null, keys);
  const out = res.error && res.code !== 404 ? 'Cashfree refused the keys: ' + res.error : 'Keys work (' + keys.env + ').';
  Logger.log(out);
  return out;
}

/* ------------------------------------------------------------------ */
/* Products and seats                                                  */
/* ------------------------------------------------------------------ */

function razorpayKeys_() {
  const props = PropertiesService.getScriptProperties();
  const id = String(props.getProperty('RAZORPAY_KEY_ID') || '').trim();
  const secret = String(props.getProperty('RAZORPAY_KEY_SECRET') || '').trim();
  if (!id || !secret) return null;
  return { id: id, secret: secret, mode: id.indexOf('rzp_live_') === 0 ? 'live' : 'test' };
}

function cashfreeKeys_() {
  const props = PropertiesService.getScriptProperties();
  const id = String(props.getProperty('CASHFREE_APP_ID') || '').trim();
  const secret = String(props.getProperty('CASHFREE_SECRET') || '').trim();
  if (!id || !secret) return null;
  const set = String(props.getProperty('CASHFREE_ENV') || '').trim().toLowerCase();
  const sandbox = set ? set !== 'production' : /^TEST/i.test(id) || /_test_/i.test(secret);
  return { id: id, secret: secret, env: sandbox ? 'sandbox' : 'production', mode: sandbox ? 'test' : 'live' };
}

// Every gateway that has keys: [{ id, mode, keys }].
function gateways_() {
  const out = [];
  const rz = razorpayKeys_();
  if (rz) out.push({ id: 'razorpay', mode: rz.mode, keys: rz });
  const cf = cashfreeKeys_();
  if (cf) out.push({ id: 'cashfree', mode: cf.mode, keys: cf });
  return out;
}

function gatewayOf_(orderId) {
  return /^cf-/.test(String(orderId || '')) ? 'cashfree' : 'razorpay';
}

function readProducts_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRODUCTS_SHEET);
  const out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, PRODUCT_HEADERS.length).getValues().forEach(function (row) {
    const id = String(row[PRCOL['ID'] - 1] || '').trim();
    const price = Math.round(Number(row[PRCOL['Price (INR)'] - 1]));
    if (!id || !(price > 0)) return;
    const founding = Math.round(Number(row[PRCOL['Founding price (INR)'] - 1]));
    const seats = Number(row[PRCOL['Seats'] - 1]);
    const groupSeats = Number(row[PRCOL['Group seats'] - 1]);
    out[id] = {
      id: id,
      name: String(row[PRCOL['Name'] - 1] || id).trim(),
      price: price,
      foundingPrice: founding > 0 && founding < price ? founding : 0,
      seats: seats > 0 ? Math.floor(seats) : Infinity,
      group: String(row[PRCOL['Seat group'] - 1] || '').trim(),
      groupSeats: groupSeats > 0 ? Math.floor(groupSeats) : Infinity,
      opens: timeOf_(row[PRCOL['Opens (IST)'] - 1]),
      closes: timeOf_(row[PRCOL['Closes (IST)'] - 1]),
      status: statusOf_(row[PRCOL['Status'] - 1]) || 'open',
      details: String(row[PRCOL['Email details'] - 1] || '').trim()
    };
  });
  return out;
}

function timeOf_(value) {
  if (value instanceof Date) return value.getTime();
  const t = Date.parse(String(value || ''));
  return Number.isFinite(t) ? t : 0;
}

function paymentsSheet_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENTS_SHEET);
  if (!sheet) throw new Error('Run setupPayments() first: the Payments sheet is missing.');
  return sheet;
}

// One read of the Payments sheet: paid seats per product and per group, and the seats unpaid orders hold
// for HOLD_MINUTES. Test rows never count. A person holds at most one seat per group, and none once they
// have paid (a retry leaves their first order unpaid). `email` (optional) leaves that person's own hold out,
// so someone who closes the payment window and tries again isn't blocked by their own first order.
function seatCounts_(email) {
  const out = { paid: {}, groupPaid: {}, held: {}, groupHeld: {}, paidEmails: {} };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENTS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const products = readProducts_();
  const holdSince = Date.now() - HOLD_MINUTES * 60e3;
  const me = String(email || '').toLowerCase();
  const holds = {};
  sheet.getRange(2, 1, sheet.getLastRow() - 1, PAY_HEADERS.length).getValues().forEach(function (row) {
    if (/\btest\b/i.test(String(row[PAYCOL['Flags'] - 1] || ''))) return;
    const status = statusOf_(row[PAYCOL['Status'] - 1]);
    const id = String(row[PAYCOL['Product'] - 1] || '').trim();
    const group = (products[id] && products[id].group) || id;
    const rowEmail = String(row[PAYCOL['Email'] - 1] || '').replace(/^'/, '').trim().toLowerCase();
    if (status === 'paid') {
      out.paid[id] = (out.paid[id] || 0) + 1;
      out.groupPaid[group] = (out.groupPaid[group] || 0) + 1;
      out.paidEmails[group + '|' + rowEmail] = true;
    } else if (status === 'created' && timeOf_(row[PAYCOL['Timestamp'] - 1]) >= holdSince && rowEmail !== me) {
      holds[group + '|' + rowEmail] = { id: id, group: group };   // the latest order wins
    }
  });
  Object.keys(holds).forEach(function (key) {
    if (out.paidEmails[key]) return;
    const h = holds[key];
    out.held[h.id] = (out.held[h.id] || 0) + 1;
    out.groupHeld[h.group] = (out.groupHeld[h.group] || 0) + 1;
  });
  return out;
}

// Seats still free: the smaller of the product's own cap and its group's cap. withHolds also takes off the
// seats that unpaid orders are holding right now.
function seatsLeft_(p, counts, withHolds) {
  const group = p.group || p.id;
  const own = p.seats - (counts.paid[p.id] || 0) - (withHolds ? counts.held[p.id] || 0 : 0);
  const shared = p.groupSeats - (counts.groupPaid[group] || 0) - (withHolds ? counts.groupHeld[group] || 0 : 0);
  return Math.max(0, Math.min(own, shared));
}

function productState_(p, left, now) {
  if (p.status !== 'open') return 'closed';
  if (p.opens && now < p.opens) return 'before';
  if (p.closes && now > p.closes) return 'closed';
  if (left <= 0) return 'full';
  return 'open';
}

function productsInfo_(idsParam) {
  const ids = clean_(idsParam, 300).split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 10);
  const cache = CacheService.getScriptCache();
  const cacheKey = 'products:' + (cache.get('products-gen') || '0') + ':' + ids.join(',');
  const hit = cache.get(cacheKey);
  if (hit) return JSON.parse(hit);
  const gateways = gateways_();
  const products = readProducts_();
  const counts = seatCounts_('');
  const now = Date.now();
  const out = {
    ok: true,
    mode: gateways.some(function (g) { return g.mode === 'live'; }) ? 'live' : gateways.length ? 'test' : 'off',
    gateways: gateways.map(function (g) { return { id: g.id, mode: g.mode }; }),
    products: ids.filter(function (id) { return products[id]; }).map(function (id) {
      const p = products[id];
      const left = seatsLeft_(p, counts, false);
      return {
        id: id,
        name: p.name,
        price: p.price,
        founding_price: p.foundingPrice || null,
        seats: Number.isFinite(p.seats) ? p.seats : null,
        group_seats: Number.isFinite(p.groupSeats) ? p.groupSeats : null,
        left: Number.isFinite(left) ? left : null,
        state: productState_(p, left, now),
        opens: p.opens ? new Date(p.opens).toISOString() : null,
        closes: p.closes ? new Date(p.closes).toISOString() : null
      };
    })
  };
  cache.put(cacheKey, JSON.stringify(out), PRODUCTS_CACHE_SECONDS);
  return out;
}

// A new generation number makes every cached products answer stale at once, whatever ids it was asked for.
function forgetProducts_() {
  CacheService.getScriptCache().put('products-gen', String(Date.now()), 21600);
}

// What this email has paid for the lab and not had refunded: { amount, cohort }. `test` picks test rows or real ones,
// so a test payment can never make a real seat cheaper. cohort: this email already has a paid Cohort 1 seat.
function labHistory_(email, test) {
  const out = { amount: 0, cohort: false, cohortBeforeDeadline: false };
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENTS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const products = readProducts_();
  const me = String(email || '').toLowerCase();
  sheet.getRange(2, 1, sheet.getLastRow() - 1, PAY_HEADERS.length).getValues().forEach(function (row) {
    if (/\btest\b/i.test(String(row[PAYCOL['Flags'] - 1] || '')) !== Boolean(test)) return;
    if (statusOf_(row[PAYCOL['Status'] - 1]) !== 'paid') return;
    if (String(row[PAYCOL['Email'] - 1] || '').replace(/^'/, '').trim().toLowerCase() !== me) return;
    const id = String(row[PAYCOL['Product'] - 1] || '').trim();
    if (id === LAB_ID) out.amount = Math.max(out.amount, Number(row[PAYCOL['Amount (INR)'] - 1]) || 0);
    if (products[id] && products[id].group === LAB_COHORT_GROUP) {
      out.cohort = true;
      if (timeOf_(row[PAYCOL['Paid at'] - 1]) <= Date.parse(LAB_INCLUDED_UNTIL)) out.cohortBeforeDeadline = true;
    }
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

function orderPost_(data) {
  const gateways = gateways_();
  const off = { ok: false, error: 'Payments are not switched on yet. Please try again soon, or email admin@optimizerstep.com.' };
  if (!gateways.length) return json_(off);
  const wanted = clean_(data.gateway, 20);
  const gw = wanted
    ? gateways.filter(function (g) { return g.id === wanted; })[0]
    : gateways.filter(function (g) { return g.mode === 'live'; })[0] || gateways[0];
  if (!gw) return json_({ ok: false, error: 'This way to pay isn\'t available right now. Please reload the page and pick another.' });
  const keys = gw.keys;
  const products = readProducts_();
  const product = products[clean_(data.product, 60)];
  if (!product) return json_({ ok: false, error: 'This course is not on sale. Please reload the page.' });

  // validate_ needs an experience level; the cohort form doesn't ask for one, so pass a fixed value (not stored).
  const entry = validate_({ name: data.name, email: data.email, experience: EXPERIENCE[1], track: 'undecided',
    attribution: data.attribution, page: data.page, device: data.device, elapsedMs: data.elapsedMs });
  if (entry.error) return json_({ ok: false, error: entry.error, field: entry.field });
  entry.phone = normalisePhone_(data.phone);
  if (!entry.phone) return json_({ ok: false, error: 'Please check your mobile number: 10 digits for India, or + and the country code.', field: 'phone' });
  if (data.terms !== true) return json_({ ok: false, error: 'Please tick the box to accept the terms and refund policy.', field: 'terms' });
  if (isFlooded_()) return json_({ ok: false, error: 'Lots of people are enrolling right now. Please try again in a minute.' });

  const test = gw.mode === 'test';
  const preview = test && data.preview === true;
  const counts = seatCounts_(entry.email);
  const group = product.group || product.id;
  const now = Date.now();
  const state = productState_(product, seatsLeft_(product, counts, false), now);
  if (state !== 'open' && !(preview && state !== 'closed')) {
    if (state === 'before') {
      return json_({ ok: false, error: 'Enrolment opens on ' + Utilities.formatDate(new Date(product.opens), TZ, "EEE d MMM 'at' h:mm a") + ' IST.' });
    }
    if (state === 'full') return json_({ ok: false, error: 'All seats are taken. Email admin@optimizerstep.com to hear about the next cohort first.' });
    return json_({ ok: false, error: 'Enrolment has closed. Email admin@optimizerstep.com to hear about the next cohort first.' });
  }
  if (test && !preview) return json_(off);
  if (!test && counts.paidEmails[group + '|' + entry.email]) {
    return json_({ ok: false, error: 'This email can\'t start another payment for this course. If you have already paid, your confirmation email has the details; otherwise email admin@optimizerstep.com.', field: 'email' });
  }
  if (!preview && seatsLeft_(product, counts, true) <= 0) {
    return json_({ ok: false, error: 'The last seats are being paid for right now. Please try again in ' + HOLD_MINUTES + ' minutes.' });
  }

  const signup = findByEmail_(signupsSheet_(), entry.email);
  const founding = Boolean(signup && signup.status === 'founding' && product.foundingPrice);
  const fullPrice = founding ? product.foundingPrice : product.price;
  const lab = product.group === LAB_COHORT_GROUP || product.id === LAB_ID ? labHistory_(entry.email, test) : { amount: 0 };
  if (product.id === LAB_ID && lab.cohortBeforeDeadline) {
    return json_({ ok: false, error: 'You already have a lab seat: it came with your cohort seat. No need to pay again.', field: 'email' });
  }
  const labCredit = product.group === LAB_COHORT_GROUP ? Math.min(lab.amount, fullPrice - 1) : 0;
  const price = fullPrice - labCredit;
  const pagePath = product.id === LAB_ID ? '/lab/' : '/cohort/';
  let order;
  if (gw.id === 'cashfree') {
    const cfId = ('cf-' + product.id + '-' + now + '-' + Math.random().toString(36).slice(2, 6)).slice(0, 45);
    const site = String(getSettings_().site_url || 'https://www.optimizerstep.com').replace(/\/+$/, '');
    const customer = { customer_id: 'os_' + sha256Hex_(entry.email).slice(0, 24), customer_email: entry.email, customer_phone: cashfreePhone_(entry.phone) };
    if (entry.name.length >= 3) customer.customer_name = entry.name.slice(0, 100);
    order = cashfree_('post', '/orders', {
      order_id: cfId,
      order_amount: price,
      order_currency: 'INR',
      customer_details: customer,
      order_meta: { return_url: site + pagePath + '?' + (preview ? 'checkout=test&' : '') + 'cf_order=' + cfId },
      order_note: product.name.slice(0, 200),
      order_tags: { product: product.id, price: founding ? 'founding' : 'regular' }
    }, keys);
    if (order.error || !order.payment_session_id) {
      console.error('Cashfree order failed: ' + (order.error || 'no session id'));
      return json_({ ok: false, error: 'We couldn\'t start the payment. Please try again in a minute.' });
    }
    order.id = cfId;
  } else {
    const receipt = ('os-' + product.id + '-' + now).slice(0, 40);
    order = razorpay_('post', '/orders', {
      amount: price * 100,
      currency: 'INR',
      receipt: receipt,
      notes: { product: product.id, email: entry.email, price: founding ? 'founding' : 'regular' }
    }, keys);
    if (order.error || !order.id) {
      console.error('Razorpay order failed: ' + order.error);
      return json_({ ok: false, error: 'We couldn\'t start the payment. Please try again in a minute.' });
    }
  }

  const m = (data.meta && typeof data.meta === 'object') ? data.meta : {};
  const adMatch = JSON.stringify({ fbp: clean_(m.fbp, 300), fbc: clean_(m.fbc, 300), url: clean_(m.url, 500), ua: clean_(m.ua, 400) });
  const flags = [entry.flags, test ? 'test' : '', labCredit ? 'lab-credit ' + labCredit : ''].filter(Boolean).join(', ');
  const values = {
    'Timestamp': new Date(),
    'Status': 'created',
    'Product': product.id,
    'Amount (INR)': price,
    'Price': founding ? 'founding' : 'regular',
    'Name': entry.name,
    'Email': entry.email,
    'Phone': entry.phone,
    'Order ID': order.id,
    'utm_source': entry.utm_source,
    'utm_medium': entry.utm_medium,
    'utm_campaign': entry.utm_campaign,
    'utm_content': entry.utm_content,
    'utm_term': entry.utm_term,
    'Click ID': entry.clickId,
    'Referrer': entry.referrer,
    'Landing page': entry.landing,
    'First touch': entry.firstTouch,
    'Page': entry.page,
    'Device': entry.device,
    'Flags': flags,
    'Ad match': adMatch
  };
  const row = PAY_HEADERS.map(function (h) {
    const value = values[h] === undefined ? '' : values[h];
    return typeof value === 'string' ? safeCell_(value) : value;
  });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ ok: false, error: 'The server is busy. Please try again.' });
  try {
    paymentsSheet_().appendRow(row);
    SpreadsheetApp.flush();
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'We couldn\'t start the payment. Please try again.' });
  } finally {
    lock.releaseLock();
  }
  forgetProducts_();

  const out = {
    ok: true,
    gateway: gw.id,
    order_id: order.id,
    currency: 'INR',
    product: product.id,
    price: price,
    description: product.name,
    founding: founding,
    lab_credit: labCredit,
    prefill: { name: entry.name, email: entry.email, contact: entry.phone },
    test: test
  };
  if (gw.id === 'cashfree') {
    out.payment_session_id = order.payment_session_id;
    out.cf_mode = keys.env;
  } else {
    out.key_id = keys.id;
    out.amount = price * 100;
  }
  return json_(out);
}

// Cashfree wants 10 digits for an Indian number and + with the country code for any other.
function cashfreePhone_(phone) {
  const p = String(phone || '');
  return p.indexOf('+91') === 0 ? p.slice(3) : p;
}

/* ------------------------------------------------------------------ */
/* Payments                                                            */
/* ------------------------------------------------------------------ */

function paymentPost_(data) {
  const keys = razorpayKeys_();
  if (!keys) return json_({ ok: false, error: 'Payments are not switched on.' });
  const orderId = clean_(data.order_id, 40);
  const paymentId = clean_(data.payment_id, 40);
  const signature = clean_(data.signature, 128).toLowerCase();
  const help = ' If money left your account, email admin@optimizerstep.com with the payment ID' + (paymentId ? ' (' + paymentId + ')' : '') + '.';
  if (!/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^[0-9a-f]{64}$/.test(signature)) {
    return json_({ ok: false, error: 'We could not read this payment.' + help });
  }
  // Razorpay signs order_id|payment_id with the key secret; a match proves the browser got it from Razorpay.
  if (!sameText_(hmacHex_(orderId + '|' + paymentId, keys.secret), signature)) {
    console.error('Bad payment signature for ' + orderId + ' / ' + paymentId);
    return json_({ ok: false, error: 'We could not verify this payment.' + help });
  }
  const payment = razorpay_('get', '/payments/' + paymentId, null, keys);
  const confirming = { ok: false, pending: true, error: 'Razorpay is still confirming your payment. Your confirmation email will follow within 30 minutes.' + help };
  if (payment.error || payment.order_id !== orderId) {
    console.error('Payment lookup failed: ' + (payment.error || 'order mismatch ' + payment.order_id));
    return json_(confirming);
  }
  const paid = razorpayPaid_(payment, keys);
  return json_(paid ? recordPayment_(orderId, paid) : confirming);
}

// The browser only says the Cashfree window closed; this asks Cashfree whether the order was paid.
function cashfreePaymentPost_(data) {
  const keys = cashfreeKeys_();
  if (!keys) return json_({ ok: false, error: 'Payments are not switched on.' });
  const orderId = clean_(data.order_id, 45);
  const help = ' If money left your account, email admin@optimizerstep.com.';
  if (!/^cf-[A-Za-z0-9_-]+$/.test(orderId)) return json_({ ok: false, error: 'We could not read this payment.' + help });
  const paid = cashfreePaid_(orderId, keys);
  if (paid.error) {
    console.error('Cashfree order check failed: ' + orderId + ' ' + paid.error);
    return json_({ ok: false, pending: true, error: 'Cashfree is still confirming your payment. Your confirmation email will follow within 30 minutes.' + help });
  }
  if (paid.pending) {
    return json_({ ok: false, pending: true, error: 'Your bank is still processing the payment. If it goes through, your confirmation email arrives within 30 minutes; if it doesn\'t, nothing is charged.' });
  }
  if (!paid.id) return json_({ ok: false, unpaid: true, error: 'The payment wasn\'t completed, so nothing was charged. You can try again whenever you\'re ready.' });
  return json_(recordPayment_(orderId, paid));
}

// A captured Razorpay payment (capturing it first if it is only authorized), or null while it isn't.
function razorpayPaid_(payment, keys) {
  let p = payment;
  if (p.status === 'authorized') {
    const captured = razorpay_('post', '/payments/' + p.id + '/capture', { amount: p.amount, currency: p.currency || 'INR' }, keys);
    if (!captured.error) p = captured;
  }
  if (p.status !== 'captured') return null;
  return { id: p.id, amount: Number(p.amount) / 100, method: String(p.method || ''), paidAt: (Number(p.created_at) || Date.now() / 1000) * 1000, gateway: 'razorpay' };
}

// The successful Cashfree payment for an order: { id, amount, ... }, { pending: true } while the bank decides,
// {} when nothing succeeded, { error } when Cashfree can't be asked.
function cashfreePaid_(orderId, keys) {
  const list = cashfree_('get', '/orders/' + encodeURIComponent(orderId) + '/payments', null, keys);
  if (list.error) return { error: list.error };
  const items = Array.isArray(list) ? list : [];
  const ok = items.filter(function (p) { return String(p.payment_status) === 'SUCCESS'; })[0];
  if (ok) {
    return {
      id: String(ok.cf_payment_id),
      amount: Number(ok.payment_amount),
      method: String(ok.payment_group || ''),
      paidAt: Date.parse(ok.payment_completion_time || ok.payment_time || '') || Date.now(),
      gateway: 'cashfree'
    };
  }
  return items.some(function (p) { return String(p.payment_status) === 'PENDING'; }) ? { pending: true } : {};
}

// Marks the order paid and sends the emails. `paid` = { id, amount (rupees), method, paidAt (ms), gateway }.
// Safe to call twice for the same order: the second call changes nothing.
function recordPayment_(orderId, paid) {
  const p = paid;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, pending: true, error: 'The server is busy. Your confirmation email will follow within 30 minutes.' };
  let entry;
  try {
    const sheet = paymentsSheet_();
    const rowIndex = findOrderRow_(sheet, orderId);
    if (!rowIndex) {
      console.error('Paid order not in the sheet: ' + orderId + ' / ' + p.id + ' (' + p.gateway + ')');
      return { ok: false, error: 'We received your payment but could not find your order. Please email admin@optimizerstep.com with the payment ID ' + p.id + '.' };
    }
    const values = sheet.getRange(rowIndex, 1, 1, PAY_HEADERS.length).getValues()[0];
    const get = function (h) { return values[PAYCOL[h] - 1]; };
    entry = {
      row: rowIndex,
      product: String(get('Product')).trim(),
      amount: Number(get('Amount (INR)')) || 0,
      price: String(get('Price') || ''),
      name: String(get('Name') || '').replace(/^'/, ''),
      email: String(get('Email') || '').replace(/^'/, ''),
      phone: String(get('Phone') || '').replace(/^'/, ''),
      orderId: orderId,
      paymentId: p.id,
      method: p.gateway === 'cashfree' ? (p.method ? p.method + ' (Cashfree)' : 'Cashfree') : p.method,
      gateway: p.gateway,
      test: /\btest\b/i.test(String(get('Flags') || '')),
      flags: String(get('Flags') || ''),
      adMatch: String(get('Ad match') || ''),
      source: [get('utm_source'), get('utm_medium'), get('utm_content')].filter(Boolean).join(' / ') || String(get('First touch') || get('Referrer') || 'direct'),
      alreadyPaid: statusOf_(get('Status')) === 'paid'
    };
    if (!entry.alreadyPaid) {
      const flags = entry.flags ? [entry.flags] : [];
      if (Math.round(p.amount * 100) !== Math.round(entry.amount * 100)) flags.push('amount-mismatch ' + p.amount);
      const bought = readProducts_()[entry.product];
      if (bought && bought.group === LAB_COHORT_GROUP && (p.paidAt || Date.now()) <= Date.parse(LAB_INCLUDED_UNTIL)) flags.push('lab-included');
      sheet.getRange(rowIndex, PAYCOL['Status']).setValue('paid');
      sheet.getRange(rowIndex, PAYCOL['Payment ID']).setValue(p.id);
      sheet.getRange(rowIndex, PAYCOL['Method']).setValue(entry.method);
      sheet.getRange(rowIndex, PAYCOL['Paid at']).setValue(new Date(p.paidAt || Date.now()));
      sheet.getRange(rowIndex, PAYCOL['Flags']).setValue(flags.join(', '));
      entry.flags = flags.join(', ');
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
  const result = { ok: true, paid: true, product: entry.product, amount: entry.amount, payment_id: entry.paymentId, test: entry.test };
  if (entry.alreadyPaid) return result;

  forgetProducts_();
  const products = readProducts_();
  const product = products[entry.product] || { id: entry.product, name: entry.product, details: '', group: '' };
  let overCap = false;
  if (!entry.test && products[entry.product]) {
    const counts = seatCounts_('');
    overCap = (counts.groupPaid[product.group || product.id] || 0) > product.groupSeats ||
      (counts.paid[product.id] || 0) > product.seats;
    if (overCap) setPaymentCell_(entry.row, 'Flags', [entry.flags, 'over-cap'].filter(Boolean).join(', '));
  }

  const settings = getSettings_();
  let note = 'off';
  if (settings.send_emails) {
    note = 'failed: no emails left today';
    if (MailApp.getRemainingDailyQuota() > 0) {
      try {
        sendEnrolmentEmail_(entry, product, settings);
        note = 'sent ' + stamp_();
      } catch (err) {
        note = 'failed: ' + String((err && err.message) || err).slice(0, 120);
        console.error(err);
      }
    }
  }
  setPaymentCell_(entry.row, 'Email sent', note);
  // Products whose ID starts with check- are small real payments that test the live gateway: never an ad conversion.
  const check = /^check-/.test(entry.product);
  setPaymentCell_(entry.row, 'Meta', entry.test ? 'skipped (test)' : check ? 'skipped (check)' : sendMetaPurchase_(entry, product));
  notifyNewPayment_(entry, product, overCap, settings);
  return result;
}

function findOrderRow_(sheet, orderId) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const hit = sheet.getRange(2, PAYCOL['Order ID'], last - 1, 1).createTextFinder(orderId).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : 0;
}

function setPaymentCell_(row, header, value) {
  try {
    paymentsSheet_().getRange(row, PAYCOL[header]).setValue(typeof value === 'string' ? safeCell_(value) : value);
  } catch (err) {
    console.error(err);
  }
}

/* ---------- Missed payments (time-driven trigger, every 10 minutes) ---------- */

// The browser reports each payment, but a closed tab or a lost connection can stop it. This asks Razorpay or
// Cashfree about every unpaid order from the last few days, records the paid ones (sending their emails) and marks
// orders older than ABANDON_AFTER_HOURS without a payment "abandoned". Orders made with a test key are only
// checked while that gateway's test key is in use.
function paymentsTick() {
  const gateways = {};
  gateways_().forEach(function (g) { gateways[g.id] = g; });
  if (!Object.keys(gateways).length) return 'no keys';
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENTS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return 'nothing to check';
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, PAY_HEADERS.length).getValues();
  const now = Date.now();
  let checked = 0;
  let recorded = 0;
  for (let i = 0; i < rows.length && checked < 25; i++) {
    const row = rows[i];
    if (statusOf_(row[PAYCOL['Status'] - 1]) !== 'created') continue;
    const orderId = String(row[PAYCOL['Order ID'] - 1] || '').trim();
    const age = now - timeOf_(row[PAYCOL['Timestamp'] - 1]);
    const testRow = /\btest\b/i.test(String(row[PAYCOL['Flags'] - 1] || ''));
    if (!orderId || age < 2 * 60e3) continue;   // leave fresh orders to the browser
    const gw = gateways[gatewayOf_(orderId)];
    if (!gw || testRow !== (gw.mode === 'test')) {
      if (age > ABANDON_AFTER_HOURS * 3600e3) sheet.getRange(i + 2, PAYCOL['Status']).setValue('abandoned');
      continue;
    }
    checked++;
    let paid = null;
    if (gw.id === 'cashfree') {
      const found = cashfreePaid_(orderId, gw.keys);
      if (found.error) { console.error('Order check failed: ' + orderId + ' ' + found.error); continue; }
      if (found.id) paid = found;
    } else {
      const list = razorpay_('get', '/orders/' + orderId + '/payments', null, gw.keys);
      if (list.error) { console.error('Order check failed: ' + orderId + ' ' + list.error); continue; }
      const items = list.items || [];
      const done = items.filter(function (p) { return p.status === 'captured'; })[0] ||
        items.filter(function (p) { return p.status === 'authorized'; })[0];
      if (done) {
        paid = razorpayPaid_(done, gw.keys);
        if (!paid) continue;   // authorized but not captured yet: try again next time
      }
    }
    if (paid) {
      const out = recordPayment_(orderId, paid);
      if (out.paid) recorded++;
    } else if (age > ABANDON_AFTER_HOURS * 3600e3) {
      sheet.getRange(i + 2, PAYCOL['Status']).setValue('abandoned');
    }
  }
  if (recorded) forgetProducts_();
  return 'checked ' + checked + ', recorded ' + recorded;
}

/* ------------------------------------------------------------------ */
/* Razorpay API, signatures                                            */
/* ------------------------------------------------------------------ */

function razorpay_(method, path, body, keys) {
  try {
    const options = {
      method: method,
      headers: { Authorization: 'Basic ' + Utilities.base64Encode(keys.id + ':' + keys.secret) },
      muteHttpExceptions: true
    };
    if (body) {
      options.contentType = 'application/json';
      options.payload = JSON.stringify(body);
    }
    const res = UrlFetchApp.fetch(RAZORPAY_API + path, options);
    const code = res.getResponseCode();
    let parsed = {};
    try { parsed = JSON.parse(res.getContentText() || '{}'); } catch (err) { parsed = {}; }
    if (code >= 300) {
      const reason = (parsed.error && (parsed.error.description || parsed.error.code)) || res.getContentText().slice(0, 200);
      return { error: code + ' ' + reason };
    }
    return parsed;
  } catch (err) {
    console.error(err);
    return { error: String((err && err.message) || err).slice(0, 200) };
  }
}

function cashfree_(method, path, body, keys) {
  try {
    const options = {
      method: method,
      headers: { 'x-client-id': keys.id, 'x-client-secret': keys.secret, 'x-api-version': CASHFREE_API_VERSION, accept: 'application/json' },
      muteHttpExceptions: true
    };
    if (body) {
      options.contentType = 'application/json';
      options.payload = JSON.stringify(body);
    }
    const res = UrlFetchApp.fetch(CASHFREE_API[keys.env] + path, options);
    const code = res.getResponseCode();
    let parsed = {};
    try { parsed = JSON.parse(res.getContentText() || '{}'); } catch (err) { parsed = {}; }
    if (code >= 300) {
      const reason = (parsed && (parsed.message || parsed.code)) || res.getContentText().slice(0, 200);
      return { error: code + ' ' + reason, code: code };
    }
    return parsed;
  } catch (err) {
    console.error(err);
    return { error: String((err && err.message) || err).slice(0, 200) };
  }
}

function hmacHex_(text, key) {
  return Utilities.computeHmacSha256Signature(text, key, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// Compares two strings in time that doesn't depend on where they first differ.
function sameText_(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ------------------------------------------------------------------ */
/* Emails and Meta                                                     */
/* ------------------------------------------------------------------ */

function sendEnrolmentEmail_(entry, product, settings) {
  const first = String(entry.name || '').split(' ')[0] || 'there';
  const rupees = '₹' + Number(entry.amount).toLocaleString('en-IN');
  const testTag = entry.test ? '[TEST] ' : '';
  const subject = testTag + 'You\'re in: ' + product.name;
  const gatewayName = GATEWAY_NAMES[entry.gateway] || 'Razorpay';
  const paidLine = entry.test
    ? 'This was a test payment of ' + rupees + ' in ' + gatewayName + '\'s test mode. Nothing was charged.'
    : 'We have received your payment of ' + rupees + (entry.price === 'founding' ? ' (your founding-student price)' : '') +
      ' through ' + gatewayName + '. Your payment ID is ' + entry.paymentId + '.' +
      (entry.gateway === 'razorpay' ? ' Razorpay also emails you its own receipt.' : '');
  const site = String(settings.site_url || 'https://www.optimizerstep.com').replace(/\/+$/, '');
  const pageUrl = site + (product.id === LAB_ID ? '/lab/' : '/cohort/');
  const creditMatch = /lab-credit (\d+)/.exec(entry.flags || '');
  const extras = [
    creditMatch ? 'The ₹' + creditMatch[1] + ' you paid for the Builder Lab has been taken off this price.' : '',
    /lab-included/.test(entry.flags || '') ? 'Your seat includes the Builder Lab on Saturday 16 January 2027, 1:00 to 4:00 PM IST. The Meet link comes by email by Friday 15 January.' : ''
  ].filter(Boolean).join(' ');
  const nextSteps = [extras, product.details || 'We will email you the dates and the joining link before the first session.'].filter(Boolean).join(' ');
  const text = [
    'Hi ' + first + ',',
    '',
    'You\'re enrolled in ' + product.name + '.',
    '',
    paidLine,
    '',
    'What happens next:',
    nextSteps,
    '',
    'Course page: ' + pageUrl,
    'Refund policy: ' + site + '/refund/',
    '',
    'Questions? Just reply to this email.',
    '',
    'Venkatesh',
    'Optimizer Step'
  ].join('\n');
  const p = 'margin:0 0 16px;font-size:16px;line-height:1.6;color:#1d2433;';
  const html = [
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:8px 4px;">',
    '<p style="' + p + '">Hi ' + escapeHtml_(first) + ',</p>',
    '<p style="' + p + '"><strong>You\'re enrolled in ' + escapeHtml_(product.name) + '.</strong></p>',
    '<p style="' + p + '">' + escapeHtml_(paidLine) + '</p>',
    '<p style="' + p + 'margin-bottom:8px;"><strong>What happens next</strong></p>',
    '<p style="' + p + '">' + escapeHtml_(nextSteps) + '</p>',
    '<p style="margin:0 0 24px;"><a href="' + pageUrl + '" style="display:inline-block;background:#6b4fe3;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:15px;">See the course page</a></p>',
    '<p style="' + p + '">Questions? Just reply to this email.</p>',
    '<p style="' + p + '">Venkatesh<br>Optimizer Step</p>',
    '<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">You are getting this email because you paid for a course at optimizerstep.com. ',
    'Refunds follow our <a href="' + site + '/refund/" style="color:#6b7280;">refund policy</a>.</p>',
    '</div>'
  ].join('');
  MailApp.sendEmail({ to: entry.email, subject: subject, body: text, htmlBody: html, name: settings.from_name, replyTo: settings.reply_to });
}

// One email to the team for every payment, even on a busy day: money matters more than the quota reserve.
function notifyNewPayment_(entry, product, overCap, settings) {
  try {
    const to = (PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL') || 'admin@optimizerstep.com').trim();
    if (!to || to.toLowerCase() === 'off' || MailApp.getRemainingDailyQuota() < 1) return;
    const counts = seatCounts_('');
    const group = product.group || product.id;
    const lines = [
      (entry.test ? 'TEST payment' : 'New payment') + ' for ' + product.name + '.',
      overCap ? 'OVER THE SEAT CAP: refund this payment in ' + (GATEWAY_NAMES[entry.gateway] || 'Razorpay') + ' or raise the seats in the Products sheet.' : null,
      '',
      'Name: ' + entry.name,
      'Email: ' + entry.email,
      'Phone: ' + entry.phone,
      'Amount: ₹' + Number(entry.amount).toLocaleString('en-IN') + ' (' + (entry.price || 'regular') + ' price)',
      entry.flags ? 'Flags: ' + entry.flags : null,
      'Payment ID: ' + entry.paymentId + (entry.method ? ' (' + entry.method + ')' : ''),
      'Came from: ' + entry.source,
      '',
      'Paid seats in ' + group + ': ' + (counts.groupPaid[group] || 0),
      'Time: ' + stamp_()
    ].filter(function (line) { return line !== null; });
    MailApp.sendEmail({
      to: to,
      subject: (overCap ? 'OVER CAP: ' : entry.test ? '[TEST] ' : '') + 'Payment ₹' + Number(entry.amount).toLocaleString('en-IN') + ': ' + entry.name + ' (' + product.id + ')',
      body: lines.join('\n'),
      name: (settings && settings.from_name) || 'Optimizer Step'
    });
  } catch (err) {
    console.error(err);
  }
}

// Meta Conversions API: the Purchase, sent from the server with the same event id as the browser's
// Purchase event, so Meta counts it once even when the pixel was blocked. Needs META_CAPI_TOKEN.
function sendMetaPurchase_(entry, product) {
  try {
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('META_CAPI_TOKEN');
    if (!token) return 'off';
    let match = {};
    try { match = JSON.parse(entry.adMatch || '{}') || {}; } catch (err) { match = {}; }
    const userData = { em: [sha256Hex_(entry.email)], external_id: [sha256Hex_(entry.email)] };
    if (entry.phone) userData.ph = [sha256Hex_(String(entry.phone).replace(/\D/g, ''))];
    if (match.fbc) userData.fbc = match.fbc;
    if (match.fbp) userData.fbp = match.fbp;
    if (match.ua) userData.client_user_agent = match.ua;
    const body = {
      data: [{
        event_name: 'Purchase',
        event_time: Math.floor(Date.now() / 1000),
        event_id: 'purchase-' + entry.paymentId,
        action_source: 'website',
        event_source_url: match.url || 'https://www.optimizerstep.com' + (product.id === LAB_ID ? '/lab/' : '/cohort/'),
        user_data: userData,
        custom_data: { value: entry.amount, currency: 'INR', content_ids: [product.id], content_type: 'product', content_name: product.name }
      }]
    };
    const testCode = props.getProperty('META_TEST_EVENT_CODE');
    if (testCode) body.test_event_code = testCode;
    const res = UrlFetchApp.fetch('https://graph.facebook.com/' + META_PIXEL_ID + '/events?access_token=' + encodeURIComponent(token), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code !== 200) console.error('Meta Purchase failed: ' + code + ' ' + res.getContentText().slice(0, 300));
    return code === 200 ? 'sent' : 'failed ' + code;
  } catch (err) {
    console.error(err);
    return 'error';
  }
}
