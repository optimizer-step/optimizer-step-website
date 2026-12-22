/**
 * Optimizer Step — Founding 100 enrollment backend.
 *
 * A Google Apps Script web app bound to the "Optimizer Step — Founding 100 signups"
 * spreadsheet. The static site on GitHub Pages calls it directly from the browser.
 *
 *   GET  <web app URL>?action=stats   -> { ok, claimed, capacity, remaining, open, today, recent }
 *        today:  signups (founding + waitlist) in the last 24 hours
 *        recent: up to 6 signups from the last 72 hours, newest first, for the site's
 *                "seat claimed" notices: { seat, status, track, exp, ago }. No names or emails,
 *                ever. exp is the index of the experience level, ago is whole minutes in seconds.
 *   GET  <web app URL>?action=webinar&id=<webinar id> -> { ok, id, registered }  (count only, no names)
 *   POST <web app URL>                -> { ok, accepted, duplicate, status, seat, claimed, capacity, remaining, open }
 *        body: JSON sent as text/plain (no CORS preflight)
 *        { name, email, track, experience, company (honeypot), page, device, elapsedMs, attribution: {...} }
 *        A duplicate email gets { duplicate: true } without its seat or status, so nobody can look
 *        up another person's signup by typing their email address.
 *
 * Free founding seats closed in December 2026: every new signup joins the waitlist. If `founding_open` in the
 * Settings sheet is TRUE, a new signup gets the lowest free seat number from 1 to `capacity` instead, handed out
 * inside a script lock so two people can never get the same seat.
 * To exclude a row from the counts (a test or spam entry), change its Status to "removed".
 * Flags column: "no-notice" keeps a signup out of the site's notices (for students who ask),
 * "test" keeps it out of the notices and the 24-hour count; "fast-submit" is set automatically.
 *
 * Free webinars (the site's /webinar/ page) post { kind: "webinar", webinar, name, email, experience,
 * idea, whatsapp, wa_optin, ... } to the same URL. Registrations go to the "Webinar signups" sheet,
 * one row per person per webinar; each webinar is a row in the "Webinars" sheet (run setupWebinars()
 * once). webinarReminderTick() sends queued confirmations, the 24-hour and 1-hour reminders and the
 * replay email; give it a time-driven trigger every 15 minutes (Triggers page in the editor).
 *
 * Live quiz (the site's /webinar/quiz/ page) and certificates of participation:
 *   GET  ?action=quiz&id=<webinar id>  -> { ok, id, title, state: before|open|closed, opens, closes, total, now,
 *                                           questions (only while open, never the answers) }
 *   POST { kind: "quiz", webinar, email, answers: [option index, ...], elapsedMs, company (honeypot) }
 *        -> { ok, accepted, duplicate, score, total, certificate, url }. Only emails registered for that webinar
 *        count, and only their first submission. A repeat gets { duplicate: true } without the score.
 *   GET  ?action=certificate&code=<code> -> { ok, code, name, title, date, start, minutes }
 * Questions live in the "Quiz questions" sheet, answers in "Quiz answers", and "Quiz leaderboard" sorts them:
 * highest score first, then the earliest submission. Run setupQuiz() once (it also adds the Quiz column).
 *
 * Paid enrolment through Razorpay or Cashfree (the site's /cohort/ page): GET ?action=products, POST { kind: "order" } and
 * POST { kind: "payment" } are handled in Payments.gs, which explains the keys, sheets and trigger it needs.
 *
 * @OnlyCurrentDoc
 */

const SIGNUPS_SHEET = 'Signups';
const SETTINGS_SHEET = 'Settings';
const HEADERS = [
  'Timestamp', 'Status', 'Seat', 'Name', 'Email', 'Track', 'Experience',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'Click ID',
  'Referrer', 'Landing page', 'First touch', 'Signup page', 'Device', 'Email sent', 'Flags'
];
const COL = HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});

const TRACKS = {
  'foundations': 'ML Foundations',
  'deep-learning': 'Deep Learning & Vision',
  'nlp': 'NLP & Transformers',
  'rag': 'Build with RAG',
  'undecided': 'Not sure yet'
};
const EXPERIENCE = ['Just starting', 'Know some Python', 'Building ML projects'];
const TRACK_IDS = Object.keys(TRACKS).reduce(function (map, id) { map[TRACKS[id]] = id; return map; }, {});

const DEFAULT_SETTINGS = {
  founding_open: false,
  capacity: 100,
  campaign_open: true,
  send_emails: true,
  from_name: 'Optimizer Step',
  reply_to: 'admin@optimizerstep.com',
  site_url: 'https://www.optimizerstep.com',
  youtube_url: 'https://www.youtube.com/@optimizerstep'
};
const SETTING_NOTES = {
  founding_open: 'Free founding seats. FALSE (or no row): every new signup joins the waitlist. TRUE: free seats up to capacity.',
  capacity: 'Number of free founding seats while founding_open is TRUE. Signups after this join the waitlist.',
  campaign_open: 'Set to FALSE to pause new signups (the site shows a "paused" message).',
  send_emails: 'Set to FALSE to stop confirmation emails.',
  from_name: 'Sender name on confirmation emails.',
  reply_to: 'Where student replies to the confirmation email go.',
  site_url: 'Website address used in email links.',
  youtube_url: 'YouTube link used in the email.'
};

const STATS_CACHE_SECONDS = 30;
const FEED_MAX_ITEMS = 6;
const FEED_MAX_AGE_HOURS = 72;
const SETTINGS_CACHE_SECONDS = 60;
const FLOOD_LIMIT_PER_MINUTE = 150;

/* ------------------------------------------------------------------ */
/* Web app entry points                                                */
/* ------------------------------------------------------------------ */

function doGet(e) {
  const action = String((e && e.parameter && e.parameter.action) || 'stats');
  try {
    if (action === 'stats') {
      const stats = getStats_(false);
      const now = Date.now();
      return json_({
        ok: true,
        claimed: stats.claimed,
        capacity: stats.capacity,
        remaining: stats.remaining,
        open: stats.open,
        today: stats.today || 0,
        recent: (stats.recent || []).map(function (r) {
          return { seat: r.seat, status: r.status, track: r.track, exp: r.exp, ago: Math.max(0, Math.floor((now - r.t) / 60000)) * 60 };
        })
      });
    }
    if (action === 'webinar') {
      const id = clean_(e.parameter.id, 80);
      const webinar = webinarById_(id);
      if (!webinar) return json_({ ok: false, error: 'Unknown webinar.' });
      return json_({ ok: true, id: id, registered: countWebinarSignups_(id) });
    }
    if (action === 'quiz') return json_(quizInfo_(clean_(e.parameter.id, 80)));
    if (action === 'certificate') return json_(certificateInfo_(clean_(e.parameter.code || e.parameter.c, 20)));
    if (action === 'products') return json_(productsInfo_(e.parameter.ids));
    if (action === 'health') return json_({ ok: true, time: new Date().toISOString() });
    return json_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'The enrollment service is temporarily unavailable.' });
  }
}

function doPost(e) {
  let data;
  try {
    data = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {};
  } catch (err) {
    return json_({ ok: false, error: 'We could not read that request. Please try again.' });
  }

  // Bots fill the hidden "company" field: answer like a success, store nothing.
  if (String(data.company || '').trim()) {
    return json_({ ok: true, accepted: true, duplicate: false, status: 'waitlist', seat: 0 });
  }

  if (data.kind === 'webinar') return webinarPost_(data);
  if (data.kind === 'quiz') return quizPost_(data);
  if (data.kind === 'order') return orderPost_(data);
  if (data.kind === 'payment') return paymentPost_(data);
  if (data.kind === 'cfpayment') return cashfreePaymentPost_(data);

  const entry = validate_(data);
  if (entry.error) return json_({ ok: false, error: entry.error, field: entry.field });

  if (isFlooded_()) {
    return json_({ ok: false, error: 'Lots of people are signing up right now. Please try again in a minute.' });
  }

  const settings = getSettings_();
  if (!settings.campaign_open) {
    return json_({ ok: false, error: 'Signups are paused for a moment. Please try again soon.' });
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    return json_({ ok: false, error: 'The server is busy. Please try again.' });
  }

  let result;
  try {
    const sheet = signupsSheet_();
    const existing = findByEmail_(sheet, entry.email);
    if (existing) {
      result = { duplicate: true, status: existing.status, seat: existing.seat, row: existing.row };
    } else {
      const place = allocateSeat_(sheet, settings.founding_open ? settings.capacity : 0);
      sheet.appendRow(rowFor_(entry, place.status, place.seat));
      SpreadsheetApp.flush();
      result = { duplicate: false, status: place.status, seat: place.seat, row: sheet.getLastRow() };
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'We could not save your signup. Please try again.' });
  } finally {
    lock.releaseLock();
  }

  CacheService.getScriptCache().remove('stats');

  if (!result.duplicate && settings.send_emails) {
    let note = 'sent';
    try {
      sendConfirmation_(entry, result, settings);
    } catch (err) {
      note = 'failed: ' + String((err && err.message) || err).slice(0, 140);
      console.error(err);
    }
    try {
      signupsSheet_().getRange(result.row, COL['Email sent']).setValue(note);
    } catch (err) {
      console.error(err);
    }
  }

  const stats = getStats_(true);
  return json_({
    ok: true,
    accepted: true,
    duplicate: result.duplicate,
    // Never reveal an existing signup's seat or status: the original confirmation email has them.
    status: result.duplicate ? '' : result.status,
    seat: result.duplicate ? 0 : result.seat,
    claimed: stats.claimed,
    capacity: stats.capacity,
    remaining: stats.remaining,
    open: stats.open
  });
}

/* ------------------------------------------------------------------ */
/* One-time setup (run from the editor)                                */
/* ------------------------------------------------------------------ */

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone('Asia/Kolkata');

  let sheet = ss.getSheetByName(SIGNUPS_SHEET);
  if (!sheet) {
    const first = ss.getSheets()[0];
    if (first && first.getLastRow() === 0 && first.getLastColumn() === 0) {
      sheet = first.setName(SIGNUPS_SHEET);
    } else {
      sheet = ss.insertSheet(SIGNUPS_SHEET, 0);
    }
  }
  sheet.getRange(1, 1, 1, HEADERS.length)
    .setValues([HEADERS])
    .setFontWeight('bold')
    .setBackground('#101522')
    .setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.getRange('A:A').setNumberFormat('dd mmm yyyy, hh:mm');
  const widths = { Timestamp: 150, Status: 90, Seat: 60, Name: 170, Email: 230, Track: 170, Experience: 150, 'Landing page': 220, 'First touch': 220, 'Signup page': 140, 'Email sent': 110 };
  Object.keys(widths).forEach(function (header) { sheet.setColumnWidth(COL[header], widths[header]); });

  let settings = ss.getSheetByName(SETTINGS_SHEET);
  if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
  if (settings.getLastRow() < 2) {
    const rows = Object.keys(DEFAULT_SETTINGS).map(function (key) { return [key, DEFAULT_SETTINGS[key], SETTING_NOTES[key]]; });
    settings.getRange(1, 1, 1, 3).setValues([['Setting', 'Value', 'What it does']]).setFontWeight('bold');
    settings.getRange(2, 1, rows.length, 3).setValues(rows);
    settings.setColumnWidth(1, 150);
    settings.setColumnWidth(2, 260);
    settings.setColumnWidth(3, 480);
    settings.setFrozenRows(1);
  }

  CacheService.getScriptCache().removeAll(['stats', 'settings']);
  // Touching MailApp here makes Google ask for the send-email permission during setup.
  const quota = MailApp.getRemainingDailyQuota();
  Logger.log('Setup complete. Confirmation emails left today: ' + quota);
  return 'Setup complete';
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function validate_(d) {
  const name = clean_(d.name, 80);
  const email = clean_(d.email, 254).toLowerCase().replace(/\s+/g, '');
  const track = Object.prototype.hasOwnProperty.call(TRACKS, d.track) ? d.track : 'undecided';
  const experience = EXPERIENCE.indexOf(d.experience) >= 0 ? d.experience : '';

  if (name.length < 2) return { error: 'Please enter your name.', field: 'name' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: 'Please enter a valid email address.', field: 'email' };
  if (!experience) return { error: 'Please choose your experience level.', field: 'experience' };

  const a = (d.attribution && typeof d.attribution === 'object') ? d.attribution : {};
  const clickKey = ['gclid', 'fbclid', 'gbraid', 'wbraid', 'msclkid', 'ttclid'].filter(function (k) { return a[k]; })[0];
  const elapsed = Number(d.elapsedMs);
  const flags = [];
  if (Number.isFinite(elapsed) && elapsed > 0 && elapsed < 2500) flags.push('fast-submit');

  return {
    name: name,
    email: email,
    track: track,
    experience: experience,
    utm_source: clean_(a.utm_source, 120),
    utm_medium: clean_(a.utm_medium, 120),
    utm_campaign: clean_(a.utm_campaign, 160),
    utm_content: clean_(a.utm_content, 160),
    utm_term: clean_(a.utm_term, 160),
    clickId: clickKey ? clickKey + ':' + clean_(a[clickKey], 200) : '',
    referrer: clean_(a.referrer, 300),
    landing: clean_(a.landing, 300),
    firstTouch: clean_(a.first_touch, 300),
    page: clean_(d.page, 200),
    device: clean_(d.device, 20),
    flags: flags.join(', ')
  };
}

function rowFor_(entry, status, seat) {
  const values = {
    'Timestamp': new Date(),
    'Status': status,
    'Seat': seat,
    'Name': entry.name,
    'Email': entry.email,
    'Track': TRACKS[entry.track],
    'Experience': entry.experience,
    'utm_source': entry.utm_source,
    'utm_medium': entry.utm_medium,
    'utm_campaign': entry.utm_campaign,
    'utm_content': entry.utm_content,
    'utm_term': entry.utm_term,
    'Click ID': entry.clickId,
    'Referrer': entry.referrer,
    'Landing page': entry.landing,
    'First touch': entry.firstTouch,
    'Signup page': entry.page,
    'Device': entry.device,
    'Email sent': '',
    'Flags': entry.flags
  };
  return HEADERS.map(function (header) {
    const value = values[header];
    return typeof value === 'string' ? safeCell_(value) : value;
  });
}

function clean_(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

// Stop spreadsheet formula injection ("=HYPERLINK(...)" typed into a form field).
function safeCell_(text) {
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function signupsSheet_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SIGNUPS_SHEET);
  if (!sheet) throw new Error('Run setup() first: the Signups sheet is missing.');
  return sheet;
}

// One rule for reading the Status column everywhere ("Founding ", "WAITLIST" and "founding" all count).
function statusOf_(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

// The first row with this email that is not "removed" (a removed earlier row must not hide a later one).
function findByEmail_(sheet, email) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const hits = sheet.getRange(2, COL['Email'], last - 1, 1)
    .createTextFinder(email)
    .matchEntireCell(true)
    .matchCase(false)
    .findAll();
  for (let i = 0; i < hits.length; i++) {
    const row = hits[i].getRow();
    const values = sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0];
    const status = statusOf_(values[COL['Status'] - 1]);
    if (status === 'removed') continue;
    return { row: row, status: status === 'waitlist' ? 'waitlist' : 'founding', seat: Number(values[COL['Seat'] - 1]) || 0 };
  }
  return null;
}

// Called inside the script lock. A founding signup gets the lowest seat number from 1 to capacity
// that no active founding row holds, so numbers freed by removed rows are reused and never doubled.
// Once capacity is reached (or with capacity 0, when founding seats are closed), signups join the waitlist after its highest number.
function allocateSeat_(sheet, capacity) {
  const taken = {};
  let founding = 0;
  let waitlistMax = 0;
  const last = sheet.getLastRow();
  if (last >= 2) {
    // Status and Seat are neighbouring columns.
    sheet.getRange(2, COL['Status'], last - 1, 2).getValues().forEach(function (row) {
      const status = statusOf_(row[0]);
      const seat = Number(row[1]) || 0;
      if (status === 'founding') {
        founding++;
        if (seat > 0) taken[seat] = true;
      } else if (status === 'waitlist') {
        waitlistMax = Math.max(waitlistMax, seat);
      }
    });
  }
  if (founding < capacity) {
    for (let n = 1; n <= capacity; n++) {
      if (!taken[n]) return { status: 'founding', seat: n };
    }
  }
  return { status: 'waitlist', seat: waitlistMax + 1 };
}

function getStats_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    const hit = cache.get('stats');
    if (hit) return JSON.parse(hit);
  }
  const settings = getSettings_();
  const activity = readActivity_(signupsSheet_());
  const stats = {
    claimed: Math.min(activity.founding, settings.capacity),
    capacity: settings.capacity,
    remaining: settings.founding_open ? Math.max(0, settings.capacity - activity.founding) : 0,
    open: Boolean(settings.campaign_open),
    today: activity.today,
    recent: activity.recent
  };
  cache.put('stats', JSON.stringify(stats), STATS_CACHE_SECONDS);
  return stats;
}

// One read of every signup row: the status counts, how many people signed up in the last
// 24 hours, and the newest signups for the site's "seat claimed" notices (no names or emails).
// Rows marked "removed" are ignored. Rows flagged "fast-submit" (possible bots) or "test" are
// left out of the 24-hour count and the notices; "no-notice" keeps a row out of the notices only.
function readActivity_(sheet) {
  const out = { founding: 0, waitlist: 0, today: 0, recent: [] };
  const last = sheet.getLastRow();
  if (last < 2) return out;
  const rows = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const now = Date.now();
  const dayAgo = now - 24 * 3600 * 1000;
  const feedSince = now - FEED_MAX_AGE_HOURS * 3600 * 1000;
  const candidates = [];
  rows.forEach(function (row) {
    const status = statusOf_(row[COL['Status'] - 1]);
    if (status !== 'founding' && status !== 'waitlist') return;
    out[status]++;
    const stamp = row[COL['Timestamp'] - 1];
    const t = stamp instanceof Date ? stamp.getTime() : Date.parse(String(stamp));
    if (!Number.isFinite(t) || t > now + 60000) return;
    const flags = String(row[COL['Flags'] - 1] || '');
    const doubtful = /fast-submit|\btest\b/i.test(flags);
    if (t >= dayAgo && !doubtful) out.today++;
    if (t < feedSince || doubtful || /no-notice/i.test(flags)) return;
    candidates.push({
      t: t,
      seat: Number(row[COL['Seat'] - 1]) || 0,
      status: status,
      track: TRACK_IDS[String(row[COL['Track'] - 1] || '').trim()] || 'undecided',
      exp: EXPERIENCE.indexOf(String(row[COL['Experience'] - 1] || '').trim())
    });
  });
  candidates.sort(function (a, b) { return b.t - a.t; });
  out.recent = candidates.slice(0, FEED_MAX_ITEMS);
  return out;
}

function getSettings_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('settings');
  if (hit) return JSON.parse(hit);

  const settings = Object.assign({}, DEFAULT_SETTINGS);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET);
  if (sheet && sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().forEach(function (row) {
      const key = String(row[0] || '').trim();
      const value = row[1];
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) return;
      const fallback = DEFAULT_SETTINGS[key];
      if (typeof fallback === 'number') {
        const n = Number(value);
        if (Number.isFinite(n) && n >= 0) settings[key] = Math.floor(n);
      } else if (typeof fallback === 'boolean') {
        settings[key] = value === true || String(value).trim().toUpperCase() === 'TRUE';
      } else if (String(value).trim()) {
        settings[key] = String(value).trim();
      }
    });
  }
  cache.put('settings', JSON.stringify(settings), SETTINGS_CACHE_SECONDS);
  return settings;
}

function isFlooded_() {
  const cache = CacheService.getScriptCache();
  const key = 'flood:' + Math.floor(Date.now() / 60000);
  const count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), 120);
  return count > FLOOD_LIMIT_PER_MINUTE;
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function escapeHtml_(text) {
  return String(text).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

/* ------------------------------------------------------------------ */
/* Confirmation email                                                  */
/* ------------------------------------------------------------------ */

function sendConfirmation_(entry, result, settings) {
  const firstName = entry.name.split(' ')[0];
  const trackName = TRACKS[entry.track];
  const site = settings.site_url.replace(/\/+$/, '');
  const playground = site + '/playground/?utm_source=email&utm_medium=confirmation&utm_campaign=' + (result.status === 'founding' ? 'founding100' : 'waitlist');
  const youtube = settings.youtube_url;
  const founding = result.status === 'founding';

  const subject = founding
    ? 'Your free founding seat is confirmed (#' + result.seat + ')'
    : 'You are on the Optimizer Step waitlist (#' + result.seat + ')';

  const intro = founding
    ? 'Your Optimizer Step founding seat is confirmed. You are founding student #' + result.seat + ' of ' + settings.capacity + ', and your seat is free. No payment is needed.'
    : 'You are on the Optimizer Step course waitlist (#' + result.seat + '). We will email you the start date and the price before your course opens, and you decide then. There is nothing to pay now.';
  const cohort = site + '/cohort/?utm_source=email&utm_medium=confirmation&utm_campaign=waitlist';
  const cohortLine = 'Do not want to wait? Our live cohort is the course you can join first. Dates, price and seats: ';

  const trackLine = entry.track === 'undecided'
    ? 'You have not picked a track yet. Reply to this email with what you want to build and we will help you choose.'
    : 'Your track: ' + trackName + '.';

  const steps = [
    'The tracks open in stages. We will email you the start date for your track before it opens.',
    'While you wait, try the free ML Playground: ' + playground,
    'Free lessons on YouTube: ' + youtube
  ];
  if (!founding) steps.push(cohortLine + cohort);

  const text = [
    'Hi ' + firstName + ',',
    '',
    intro,
    '',
    trackLine,
    '',
    'What happens next:',
    steps.map(function (s) { return '- ' + s; }).join('\n'),
    '',
    'Questions? Just reply to this email.',
    '',
    'Venkatesh',
    'Optimizer Step',
    '',
    'You are getting this email because you signed up at optimizerstep.com. If that was not you, reply and we will delete your details.'
  ].join('\n');

  const p = 'margin:0 0 16px;font-size:16px;line-height:1.6;color:#1d2433;';
  const html = [
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:8px 4px;">',
    '<p style="' + p + '">Hi ' + escapeHtml_(firstName) + ',</p>',
    '<p style="' + p + '">' + escapeHtml_(intro) + '</p>',
    '<p style="' + p + '"><strong>' + escapeHtml_(trackLine) + '</strong></p>',
    '<p style="' + p + 'margin-bottom:8px;"><strong>What happens next</strong></p>',
    '<ul style="margin:0 0 20px;padding-left:20px;font-size:16px;line-height:1.6;color:#1d2433;">',
    '<li style="margin-bottom:6px;">The tracks open in stages. We will email you the start date for your track before it opens.</li>',
    '<li style="margin-bottom:6px;">While you wait, try the free <a href="' + playground + '" style="color:#5b3fd6;">ML Playground</a>: move a point and watch a model learn.</li>',
    '<li style="margin-bottom:6px;">Watch free lessons on the <a href="' + youtube + '" style="color:#5b3fd6;">Optimizer Step YouTube channel</a>.</li>',
    founding ? '' : '<li style="margin-bottom:6px;">' + cohortLine + '<a href="' + cohort + '" style="color:#5b3fd6;">optimizerstep.com/cohort</a>.</li>',
    '</ul>',
    '<p style="margin:0 0 24px;"><a href="' + playground + '" style="display:inline-block;background:#6b4fe3;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:15px;">Open the ML Playground</a></p>',
    '<p style="' + p + '">Questions? Just reply to this email.</p>',
    '<p style="' + p + '">Venkatesh<br>Optimizer Step</p>',
    '<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">You are getting this email because you signed up at optimizerstep.com. If that was not you, reply and we will delete your details.</p>',
    '</div>'
  ].join('');

  MailApp.sendEmail({
    to: entry.email,
    subject: subject,
    body: text,
    htmlBody: html,
    name: settings.from_name,
    replyTo: settings.reply_to
  });
}

/* ------------------------------------------------------------------ */
/* Free webinars                                                       */
/* ------------------------------------------------------------------ */

const WEBINARS_SHEET = 'Webinars';
const WEBINAR_SIGNUPS_SHEET = 'Webinar signups';
const WEBINAR_HEADERS = [
  'ID', 'Title', 'Start (IST)', 'Minutes', 'Status', 'Live URL', 'Replay URL', 'Notebook URL', 'Prize', 'Notes', 'Quiz'
];
const WCOL = WEBINAR_HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});
const WS_HEADERS = [
  'Timestamp', 'Status', 'Webinar', 'Name', 'Email', 'Experience', 'WhatsApp', 'WhatsApp opt-in', 'Question',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'Click ID',
  'Referrer', 'Landing page', 'First touch', 'Signup page', 'Device',
  'Confirmation', '24h reminder', '1h reminder', 'Replay email', 'Flags'
];
const WSCOL = WS_HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});
const FIRST_WEBINAR = {
  id: 'first-ml-model-2026-12-19',
  title: 'Build your first machine learning model, live',
  start: '2026-12-19T11:00:00+05:30',
  minutes: 75,
  prize: 'The top 3 quiz scores win Optimizer Step Pro free.'
};
// setupWebinars() adds a row for each of these that the Webinars sheet doesn't have yet. IDs match site/content.py.
const SEED_WEBINARS = [FIRST_WEBINAR, {
  id: 'talk-to-your-pdf-2027-01-09',
  title: 'Talk to your own PDF: RAG with page citations, live',
  start: '2027-01-09T11:00:00+05:30',
  minutes: 75
}];
const TZ = 'Asia/Kolkata';
const MAIL_RESERVE = 10; // reminders stop here so new registrations still get their confirmation today
const WHATSAPP_KEEP_DAYS = 30;

// Run from the editor: adds the Webinars and Webinar signups sheets and any SEED_WEBINARS row that is missing.
// Safe to run again: it never changes a webinar row that is already there.
function setupWebinars() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let list = ss.getSheetByName(WEBINARS_SHEET);
  if (!list) list = ss.insertSheet(WEBINARS_SHEET);
  list.getRange(1, 1, 1, WEBINAR_HEADERS.length).setValues([WEBINAR_HEADERS]).setFontWeight('bold')
    .setBackground('#101522').setFontColor('#ffffff');
  list.setFrozenRows(1);
  list.getRange('C:C').setNumberFormat('ddd dd mmm yyyy, hh:mm');
  SEED_WEBINARS.forEach(function (w) {
    if (webinarRow_(list, w.id)) return;
    const values = {};
    values['ID'] = w.id;
    values['Title'] = w.title;
    values['Start (IST)'] = new Date(w.start);
    values['Minutes'] = w.minutes;
    values['Status'] = 'scheduled';
    values['Prize'] = w.prize || '';
    values['Notes'] = 'Status: scheduled, closed (no new registrations) or cancelled. Paste the YouTube live link in Live URL once it is scheduled; Replay URL sends the replay email. Quiz: leave empty and it opens 50 minutes after the start and closes 20 minutes later; type open or closed to override.';
    list.appendRow(WEBINAR_HEADERS.map(function (h) { return values[h] === undefined ? '' : values[h]; }));
  });
  const listWidths = { ID: 220, Title: 320, 'Start (IST)': 170, 'Live URL': 260, 'Replay URL': 260, 'Notebook URL': 260, Prize: 300, Notes: 420, Quiz: 110 };
  Object.keys(listWidths).forEach(function (h) { list.setColumnWidth(WCOL[h], listWidths[h]); });

  let sheet = ss.getSheetByName(WEBINAR_SIGNUPS_SHEET);
  if (!sheet) sheet = ss.insertSheet(WEBINAR_SIGNUPS_SHEET);
  sheet.getRange(1, 1, 1, WS_HEADERS.length).setValues([WS_HEADERS]).setFontWeight('bold')
    .setBackground('#101522').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.getRange('A:A').setNumberFormat('dd mmm yyyy, hh:mm');
  sheet.getRange('G:G').setNumberFormat('@');
  const widths = { Timestamp: 150, Status: 100, Webinar: 210, Name: 170, Email: 230, Experience: 150, WhatsApp: 140, Question: 260, 'Landing page': 220, 'First touch': 220 };
  Object.keys(widths).forEach(function (h) { sheet.setColumnWidth(WSCOL[h], widths[h]); });

  CacheService.getScriptCache().remove('webinars');
  Logger.log('Webinar sheets ready. Emails left today: ' + MailApp.getRemainingDailyQuota());
  return 'Webinar sheets ready';
}

function webinarPost_(data) {
  const entry = validateWebinar_(data);
  if (entry.error) return json_({ ok: false, error: entry.error, field: entry.field });
  const webinar = webinarById_(entry.webinar);
  if (!webinar) return json_({ ok: false, error: 'This webinar is not open for registration. Please reload the page.' });
  if (webinar.status === 'cancelled' || webinar.status === 'closed') {
    return json_({ ok: false, error: 'Registration for this webinar has closed. Watch our YouTube channel for the next one.' });
  }
  if (isFlooded_()) return json_({ ok: false, error: 'Lots of people are registering right now. Please try again in a minute.' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ ok: false, error: 'The server is busy. Please try again.' });
  let result;
  try {
    const sheet = webinarSignupsSheet_();
    const existing = findWebinarSignup_(sheet, entry.webinar, entry.email);
    if (existing) {
      // Someone who registers again and now asks for WhatsApp gets their number added, nothing else changes.
      if (entry.whatsapp && !existing.whatsapp) {
        sheet.getRange(existing.row, WSCOL['WhatsApp']).setValue(safeCell_(entry.whatsapp));
        sheet.getRange(existing.row, WSCOL['WhatsApp opt-in']).setValue('yes');
      }
      result = { duplicate: true, row: existing.row };
    } else {
      sheet.appendRow(webinarRowFor_(entry));
      SpreadsheetApp.flush();
      result = { duplicate: false, row: sheet.getLastRow() };
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'We could not save your registration. Please try again.' });
  } finally {
    lock.releaseLock();
  }

  if (!result.duplicate) {
    const settings = getSettings_();
    let note = 'off';
    if (Date.now() > webinar.start + webinar.minutes * 60e3) {
      note = 'not needed: registered after the webinar (gets the replay email)';
    } else if (settings.send_emails) {
      note = 'queued';
      if (MailApp.getRemainingDailyQuota() > 0) {
        try {
          sendWebinarEmail_('confirmation', webinar, entry, settings);
          note = 'sent ' + stamp_();
        } catch (err) {
          note = 'queued (' + String((err && err.message) || err).slice(0, 100) + ')';
          console.error(err);
        }
      }
    }
    try { webinarSignupsSheet_().getRange(result.row, WSCOL['Confirmation']).setValue(note); } catch (err) { console.error(err); }
    sendMetaLead_(webinar, entry);
    notifyNewWebinarSignup_(webinar, entry, settings);
  }
  return json_({ ok: true, accepted: true, duplicate: result.duplicate });
}

// Meta Conversions API: tells Meta about each new registration from the server, so ads get credit for
// sign-ups the browser pixel misses (Instagram's in-app browser often drops it). The event id matches the
// browser's Lead event, so Meta counts each registration once. Needs the Script property META_CAPI_TOKEN
// (Events Manager > dataset > Settings > Conversions API > Generate access token); without it this does nothing.
// META_TEST_EVENT_CODE (optional) sends events to Events Manager's Test events tab instead.
const META_PIXEL_ID = '1131433136148670';

// One short email to the team for every new webinar registration. Goes to the Script property NOTIFY_EMAIL
// (default admin@optimizerstep.com; set it to "off" to stop). Skipped when fewer than 20 emails are left today,
// so student confirmations always come first.
function notifyNewWebinarSignup_(webinar, entry, settings) {
  try {
    const to = (PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL') || 'admin@optimizerstep.com').trim();
    if (!to || to.toLowerCase() === 'off') return;
    if (MailApp.getRemainingDailyQuota() < 20) return;
    const total = countWebinarSignups_(webinar.id);
    const source = entry.utm_source
      ? [entry.utm_source, entry.utm_medium, entry.utm_content].filter(Boolean).join(' / ')
      : (entry.firstTouch || entry.referrer || 'direct');
    const lines = [
      'New registration for ' + webinar.title + '.',
      '',
      'Name: ' + entry.name,
      'Email: ' + entry.email,
      'Experience: ' + entry.experience,
      'WhatsApp reminders: ' + (entry.whatsapp ? 'yes, ' + entry.whatsapp : 'no'),
      'Came from: ' + source,
      'Device: ' + (entry.device || 'unknown'),
      entry.idea ? 'Wants to learn: ' + entry.idea : null,
      '',
      'Registered so far: ' + total,
      'Time: ' + stamp_()
    ].filter(function (line) { return line !== null; });
    MailApp.sendEmail({
      to: to,
      subject: 'New registration #' + total + ': ' + entry.name + ' (' + webinar.title + ')',
      body: lines.join('\n'),
      name: (settings && settings.from_name) || 'Optimizer Step'
    });
  } catch (err) {
    console.error(err);
  }
}

function sha256Hex_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function metaClickCookie_(entry) {
  if (entry.meta && entry.meta.fbc) return entry.meta.fbc;
  const id = String(entry.clickId || '');
  return id.indexOf('fbclid:') === 0 ? 'fb.1.' + Date.now() + '.' + id.slice(7) : '';
}

function sendMetaLead_(webinar, entry) {
  try {
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('META_CAPI_TOKEN');
    if (!token) return 'off';
    const meta = entry.meta || {};
    const userData = {
      em: [sha256Hex_(entry.email)],
      external_id: [sha256Hex_(entry.email)]
    };
    if (entry.whatsapp) userData.ph = [sha256Hex_(String(entry.whatsapp).replace(/\D/g, ''))];
    const fbc = metaClickCookie_(entry);
    if (fbc) userData.fbc = fbc;
    if (meta.fbp) userData.fbp = meta.fbp;
    if (meta.ua) userData.client_user_agent = meta.ua;
    const event = {
      event_name: 'Lead',
      event_time: Math.floor(Date.now() / 1000),
      action_source: 'website',
      event_source_url: meta.url || (getSettings_().site_url || 'https://www.optimizerstep.com') + '/webinar/',
      user_data: userData,
      custom_data: { content_name: 'Webinar: ' + webinar.title, content_category: 'Webinar', value: 0, currency: 'INR' }
    };
    if (meta.eventId) event.event_id = meta.eventId;
    const body = { data: [event] };
    const testCode = props.getProperty('META_TEST_EVENT_CODE');
    if (testCode) body.test_event_code = testCode;
    const res = UrlFetchApp.fetch('https://graph.facebook.com/' + META_PIXEL_ID + '/events?access_token=' + encodeURIComponent(token), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code !== 200) console.error('Meta Lead failed: ' + code + ' ' + res.getContentText().slice(0, 300));
    return code === 200 ? 'sent' : 'failed ' + code;
  } catch (err) {
    console.error(err);
    return 'error';
  }
}

// Run from the editor after adding META_CAPI_TOKEN and META_TEST_EVENT_CODE (from Events Manager's Test events
// tab): sends one Lead to that tab only, never to the ad results, and logs Meta's answer.
function testMetaLead() {
  if (!PropertiesService.getScriptProperties().getProperty('META_TEST_EVENT_CODE')) {
    Logger.log('Add META_TEST_EVENT_CODE first, so the check does not count as a real lead.');
    return 'no test code';
  }
  const out = sendMetaLead_({ title: 'Setup check' }, { email: 'setup-check@optimizerstep.com', meta: { eventId: 'setup-check-' + Date.now() } });
  Logger.log('Meta Lead: ' + out);
  return out;
}

function validateWebinar_(d) {
  const name = clean_(d.name, 80);
  const email = clean_(d.email, 254).toLowerCase().replace(/\s+/g, '');
  const experience = EXPERIENCE.indexOf(d.experience) >= 0 ? d.experience : '';
  const optin = String(d.wa_optin || '').toLowerCase() === 'yes' || d.wa_optin === true;
  const whatsapp = optin ? normalisePhone_(d.whatsapp) : '';
  if (name.length < 2) return { error: 'Please enter your name.', field: 'name' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: 'Please enter a valid email address.', field: 'email' };
  if (optin && !whatsapp) return { error: 'Please check your WhatsApp number: 10 digits for India, or + and the country code.', field: 'whatsapp' };
  if (!experience) return { error: 'Please choose your experience level.', field: 'experience' };
  const base = validate_({ name: name, email: email, experience: experience, track: 'undecided', attribution: d.attribution, page: d.page, device: d.device, elapsedMs: d.elapsedMs });
  base.webinar = clean_(d.webinar, 80);
  base.whatsapp = whatsapp;
  base.idea = clean_(d.idea, 200);
  const m = (d.meta && typeof d.meta === 'object') ? d.meta : {};
  base.meta = {
    eventId: clean_(m.event_id, 80),
    fbp: clean_(m.fbp, 300),
    fbc: clean_(m.fbc, 300),
    url: clean_(m.url, 500),
    ua: clean_(m.ua, 400)
  };
  return base;
}

// 98765 43210 -> +919876543210; +44 7700 900123 -> +447700900123; '' when it cannot be a phone number.
function normalisePhone_(raw) {
  const text = String(raw == null ? '' : raw).trim();
  const plus = text.charAt(0) === '+' || text.indexOf('00') === 0;
  let digits = text.replace(/\D/g, '');
  if (text.indexOf('00') === 0) digits = digits.slice(2);
  if (!plus) {
    if (digits.length === 11 && digits.charAt(0) === '0') digits = digits.slice(1);
    if (digits.length === 12 && digits.indexOf('91') === 0) digits = digits.slice(2);
    return /^[6-9]\d{9}$/.test(digits) ? '+91' + digits : '';
  }
  if (digits.indexOf('91') === 0) return /^91[6-9]\d{9}$/.test(digits) ? '+' + digits : '';
  return /^[1-9]\d{7,14}$/.test(digits) ? '+' + digits : '';
}

function webinarRowFor_(entry) {
  const values = {
    'Timestamp': new Date(),
    'Status': 'registered',
    'Webinar': entry.webinar,
    'Name': entry.name,
    'Email': entry.email,
    'Experience': entry.experience,
    'WhatsApp': entry.whatsapp,
    'WhatsApp opt-in': entry.whatsapp ? 'yes' : 'no',
    'Question': entry.idea,
    'utm_source': entry.utm_source,
    'utm_medium': entry.utm_medium,
    'utm_campaign': entry.utm_campaign,
    'utm_content': entry.utm_content,
    'utm_term': entry.utm_term,
    'Click ID': entry.clickId,
    'Referrer': entry.referrer,
    'Landing page': entry.landing,
    'First touch': entry.firstTouch,
    'Signup page': entry.page,
    'Device': entry.device,
    'Confirmation': 'sending',
    'Flags': entry.flags
  };
  return WS_HEADERS.map(function (h) {
    const value = values[h] === undefined ? '' : values[h];
    return typeof value === 'string' ? safeCell_(value) : value;
  });
}

function webinarSignupsSheet_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WEBINAR_SIGNUPS_SHEET);
  if (!sheet) throw new Error('Run setupWebinars() first: the Webinar signups sheet is missing.');
  return sheet;
}

// The active registration (any status but "removed") for this email and webinar, if there is one.
function findWebinarSignup_(sheet, webinarId, email) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const hits = sheet.getRange(2, WSCOL['Email'], last - 1, 1).createTextFinder(email).matchEntireCell(true).matchCase(false).findAll();
  for (let i = 0; i < hits.length; i++) {
    const row = hits[i].getRow();
    const values = sheet.getRange(row, 1, 1, WS_HEADERS.length).getValues()[0];
    if (String(values[WSCOL['Webinar'] - 1]).trim() !== webinarId) continue;
    if (statusOf_(values[WSCOL['Status'] - 1]) === 'removed') continue;
    return { row: row, whatsapp: String(values[WSCOL['WhatsApp'] - 1] || '').trim(), name: String(values[WSCOL['Name'] - 1] || '').replace(/^'/, '').trim() };
  }
  return null;
}

function countWebinarSignups_(webinarId) {
  const sheet = webinarSignupsSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  let n = 0;
  sheet.getRange(2, 1, last - 1, WS_HEADERS.length).getValues().forEach(function (row) {
    if (String(row[WSCOL['Webinar'] - 1]).trim() !== webinarId) return;
    if (statusOf_(row[WSCOL['Status'] - 1]) !== 'registered') return;
    if (/\btest\b/i.test(String(row[WSCOL['Flags'] - 1] || ''))) return;
    n++;
  });
  return n;
}

function webinarRow_(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const ids = sheet.getRange(2, WCOL['ID'], last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) return i + 2;
  return 0;
}

function readWebinars_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('webinars');
  if (hit) return JSON.parse(hit);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WEBINARS_SHEET);
  const out = [];
  if (sheet && sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, WEBINAR_HEADERS.length).getValues().forEach(function (row) {
      const id = String(row[WCOL['ID'] - 1] || '').trim();
      const start = row[WCOL['Start (IST)'] - 1];
      const t = start instanceof Date ? start.getTime() : Date.parse(String(start));
      if (!id || !Number.isFinite(t)) return;
      out.push({
        id: id,
        title: String(row[WCOL['Title'] - 1] || '').trim(),
        start: t,
        minutes: Number(row[WCOL['Minutes'] - 1]) || 60,
        status: statusOf_(row[WCOL['Status'] - 1]) || 'scheduled',
        live: String(row[WCOL['Live URL'] - 1] || '').trim(),
        replay: String(row[WCOL['Replay URL'] - 1] || '').trim(),
        notebook: String(row[WCOL['Notebook URL'] - 1] || '').trim(),
        prize: String(row[WCOL['Prize'] - 1] || '').trim(),
        quiz: statusOf_(row[WCOL['Quiz'] - 1])
      });
    });
  }
  cache.put('webinars', JSON.stringify(out), SETTINGS_CACHE_SECONDS);
  return out;
}

function webinarById_(id) {
  if (!id) return null;
  return readWebinars_().filter(function (w) { return w.id === id; })[0] || null;
}

function stamp_() {
  return Utilities.formatDate(new Date(), TZ, 'dd MMM HH:mm');
}

/* ---------- Reminders (time-driven trigger, every 15 minutes) ---------- */

// Sends, in this order and within the daily email quota: queued confirmations, the reminder a day
// before (2 to 26 hours ahead), the reminder an hour before (5 to 70 minutes ahead) and, once a
// Replay URL is filled in, the replay email. Each row records when each email went, so nothing is sent twice.
// WhatsApp numbers are cleared WHATSAPP_KEEP_DAYS after the webinar, as the privacy policy says.
function webinarReminderTick() {
  const settings = getSettings_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    CacheService.getScriptCache().remove('webinars');
    const webinars = readWebinars_();
    const byId = {};
    webinars.forEach(function (w) { byId[w.id] = w; });
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WEBINAR_SIGNUPS_SHEET);
    if (!sheet || sheet.getLastRow() < 2) return;
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, WS_HEADERS.length).getValues();
    const now = Date.now();
    const certificates = certificatesByEmail_();
    let quota = MailApp.getRemainingDailyQuota();
    const end = function (w) { return w.start + w.minutes * 60e3; };
    // due(): the email should go now. skip(): it never needs to go (the note says why).
    const jobs = [
      { kind: 'confirmation', col: 'Confirmation', reserve: 0,
        due: function (w, cell, registered) {
          return now < end(w) && (cell === '' || /^queued/.test(cell) || (cell === 'sending' && now - registered > 10 * 60e3));
        },
        skip: function (w) { return w.start - now < 26 * 3600e3 && w.start - now >= 2 * 3600e3 ? 'skipped: the reminder goes instead' : ''; } },
      { kind: 'day', col: '24h reminder', reserve: MAIL_RESERVE,
        due: function (w, cell) { return cell === '' && w.start - now <= 26 * 3600e3 && w.start - now >= 2 * 3600e3; },
        skip: function (w, registered, row) {
          return registered > w.start - 26 * 3600e3 && /^sent/.test(String(row[WSCOL['Confirmation'] - 1])) ? 'not needed: registered in the last day' : '';
        } },
      { kind: 'hour', col: '1h reminder', reserve: MAIL_RESERVE,
        due: function (w, cell) { return cell === '' && w.start - now <= 70 * 60e3 && w.start - now >= 5 * 60e3; },
        skip: function (w, registered) { return registered > w.start - 70 * 60e3 ? 'not needed: registered in the last hour' : ''; } },
      { kind: 'replay', col: 'Replay email', reserve: MAIL_RESERVE,
        due: function (w, cell) { return cell === '' && Boolean(w.replay) && now > end(w); },
        skip: function () { return ''; } }
    ];
    jobs.forEach(function (job) {
      rows.forEach(function (row, i) {
        const w = byId[String(row[WSCOL['Webinar'] - 1]).trim()];
        if (!w || w.status === 'cancelled') return;
        if (statusOf_(row[WSCOL['Status'] - 1]) !== 'registered') return;
        const cell = String(row[WSCOL[job.col] - 1] || '').trim();
        const stampCell = row[WSCOL['Timestamp'] - 1];
        const registered = stampCell instanceof Date ? stampCell.getTime() : Date.parse(String(stampCell)) || 0;
        if (!job.due(w, cell, registered)) return;
        const reason = job.skip(w, registered, row);
        if (reason) {
          row[WSCOL[job.col] - 1] = reason;
          sheet.getRange(i + 2, WSCOL[job.col]).setValue(reason);
          return;
        }
        if (!settings.send_emails || quota <= job.reserve) return;
        const entry = { name: String(row[WSCOL['Name'] - 1]), email: String(row[WSCOL['Email'] - 1]), whatsapp: String(row[WSCOL['WhatsApp'] - 1] || '') };
        entry.certificate = certificates[w.id + '|' + entry.email.trim().toLowerCase()] || '';
        let note;
        try {
          sendWebinarEmail_(job.kind, w, entry, settings);
          note = 'sent ' + stamp_();
          quota--;
        } catch (err) {
          note = (job.kind === 'confirmation' ? 'queued (' : 'failed (') + String((err && err.message) || err).slice(0, 100) + ')';
          console.error(err);
        }
        row[WSCOL[job.col] - 1] = note;
        sheet.getRange(i + 2, WSCOL[job.col]).setValue(note);
      });
    });
    // Clear WhatsApp numbers once a webinar is WHATSAPP_KEEP_DAYS old.
    rows.forEach(function (row, i) {
      const w = byId[String(row[WSCOL['Webinar'] - 1]).trim()];
      const number = String(row[WSCOL['WhatsApp'] - 1] || '').trim();
      if (!w || !number || number === 'deleted') return;
      if (now > w.start + WHATSAPP_KEEP_DAYS * 864e5) sheet.getRange(i + 2, WSCOL['WhatsApp']).setValue('deleted');
    });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Webinar emails ---------- */

function webinarTimes_(w) {
  const start = new Date(w.start);
  const end = new Date(w.start + w.minutes * 60e3);
  return {
    day: Utilities.formatDate(start, TZ, 'EEEE d MMMM yyyy'),
    short: Utilities.formatDate(start, TZ, 'EEE d MMM'),
    time: Utilities.formatDate(start, TZ, 'h:mm a'),
    range: Utilities.formatDate(start, TZ, 'h:mm a') + '–' + Utilities.formatDate(end, TZ, 'h:mm a') + ' IST',
    utcStart: Utilities.formatDate(start, 'UTC', "yyyyMMdd'T'HHmmss'Z'"),
    utcEnd: Utilities.formatDate(end, 'UTC', "yyyyMMdd'T'HHmmss'Z'")
  };
}

function webinarIcs_(w, site) {
  const t = webinarTimes_(w);
  const esc = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); };
  const fold = function (line) {
    const parts = [line.slice(0, 73)];
    for (let i = 73; i < line.length; i += 72) parts.push(line.slice(i, i + 72));
    return parts.join('\r\n ');
  };
  const page = site + '/webinar/';
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Optimizer Step//Webinars//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', 'UID:' + w.id + '@optimizerstep.com', 'DTSTAMP:' + Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'"),
    'DTSTART:' + t.utcStart, 'DTEND:' + t.utcEnd,
    'SUMMARY:' + esc(w.title + ' (Optimizer Step, free webinar)'),
    'DESCRIPTION:' + esc('Free live webinar on YouTube Live. The live link comes by email before we start. Details: ' + page),
    'LOCATION:' + esc('YouTube Live (link by email)'), 'URL:' + page,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(w.title), 'TRIGGER:-PT30M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'
  ].map(fold).join('\r\n') + '\r\n';
}

function gcalLink_(w, site) {
  const t = webinarTimes_(w);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    '&text=' + encodeURIComponent(w.title + ' (Optimizer Step, free webinar)') +
    '&dates=' + t.utcStart + '/' + t.utcEnd +
    '&details=' + encodeURIComponent('Free live webinar on YouTube Live. The live link comes by email before we start. Details: ' + site + '/webinar/') +
    '&location=' + encodeURIComponent('YouTube Live (link by email)');
}

// kind: confirmation | day | hour | replay
function sendWebinarEmail_(kind, w, entry, settings) {
  const first = String(entry.name || '').trim().split(/\s+/)[0] || 'there';
  const site = settings.site_url.replace(/\/+$/, '');
  const t = webinarTimes_(w);
  const live = w.live || settings.youtube_url.replace(/\/+$/, '') + '/live';
  const utm = function (medium) { return 'utm_source=email&utm_medium=' + medium + '&utm_campaign=' + encodeURIComponent(w.id); };
  const share = site + '/webinar/?utm_source=referral&utm_medium=email-share&utm_campaign=' + encodeURIComponent(w.id);
  const cohortLink = site + '/cohort/?' + utm('webinar-' + kind);
  const calendar = gcalLink_(w, site);

  let subject, intro, button, paragraphs, list = [], closing = [];
  if (kind === 'confirmation' && Date.now() >= w.start) {
    subject = "We're live now: " + w.title;
    intro = 'You\'re registered for "' + w.title + '", and we are live right now. Open Google Colab in another tab and code along.';
    paragraphs = ['Join here: ' + live];
    button = { label: 'Join the live session', url: live };
  } else if (kind === 'confirmation') {
    subject = "You're registered: " + w.title + ' (' + t.short + ', ' + t.time + ' IST)';
    intro = 'You\'re registered for the free live webinar "' + w.title + '".';
    paragraphs = [
      'When: ' + t.day + ', ' + t.range + '.',
      'Where: live on YouTube, at ' + live + '. We will send the link again a day before and an hour before we start.'
    ];
    list = [
      'Use a laptop or computer if you can, with a free Google account for Google Colab. Nothing to install.',
      'Bring a question: you can ask it live in the chat.',
      'After the session you get the notebook we build by email. Take the live quiz for a certificate of participation.' + (w.prize ? ' ' + w.prize : '')
    ];
    if (entry.whatsapp) list.push('We will also send a reminder on WhatsApp to ' + entry.whatsapp + '.');
    button = { label: 'Add to Google Calendar', url: calendar };
    closing = ['Add it to your calendar: ' + calendar, 'Learning with a friend helps. Invite one with this link: ' + share];
  } else if (kind === 'day') {
    const today = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd') === Utilities.formatDate(new Date(w.start), TZ, 'yyyyMMdd');
    subject = (today ? 'Today, ' : 'Tomorrow, ') + t.time + ' IST: ' + w.title;
    intro = 'A quick reminder: "' + w.title + '" is live ' + (today ? 'today' : 'tomorrow') + ', ' + t.day + ', ' + t.range + '.';
    paragraphs = ['Join here: ' + live];
    list = [
      'Open colab.research.google.com before we start and sign in with your Google account, so you are ready to code along.',
      'Join 5 minutes early: we start on time.',
      'Bring a question for the live chat.'
    ];
    button = { label: 'Open the live link', url: live };
  } else if (kind === 'hour') {
    subject = 'Starting in 1 hour: ' + w.title;
    intro = 'We go live in about an hour, at ' + t.time + ' IST. Keep Google Colab open in another tab and code along.';
    paragraphs = ['Join here: ' + live];
    button = { label: 'Join the live session', url: live };
  } else if (kind === 'replay') {
    subject = (entry.certificate ? 'Your certificate, the replay and the notebook: ' : 'Replay and notebook: ') + w.title;
    intro = entry.certificate
      ? 'Thank you for joining us live for "' + w.title + '" and taking the quiz. Here is your certificate of participation, the replay' + (w.notebook ? ' and the notebook we built' : '') + '.'
      : 'Thank you for registering for "' + w.title + '". Here is the replay' + (w.notebook ? ' and the notebook we built' : '') + '.';
    paragraphs = [];
    if (entry.certificate) paragraphs.push('Your certificate of participation: ' + certificateUrl_(site, entry.certificate) + ' (you can save it as a PDF or add it to your LinkedIn profile from that page).');
    paragraphs.push('Replay: ' + w.replay);
    if (w.notebook) paragraphs.push('Notebook: ' + w.notebook);
    paragraphs.push('Want to keep going? In our paid live cohort you ship an LLM app on your own documents. Dates, price and seats: ' + cohortLink);
    button = { label: 'Watch the replay', url: w.replay };
  } else {
    throw new Error('Unknown webinar email: ' + kind);
  }

  const footer = 'You are getting this email because you registered for a free webinar at optimizerstep.com. Reply "stop" and we will stop emailing you.';
  const text = ['Hi ' + first + ',', '', intro, '']
    .concat(paragraphs.map(function (p) { return p + '\n'; }))
    .concat(list.length ? [list.map(function (s) { return '- ' + s; }).join('\n'), ''] : [])
    .concat(closing.map(function (p) { return p + '\n'; }))
    .concat(['Questions? Just reply to this email.', '', 'Venkatesh', 'Optimizer Step', '', footer])
    .join('\n');

  const p = 'margin:0 0 16px;font-size:16px;line-height:1.6;color:#1d2433;';
  const linkify = function (s) {
    return escapeHtml_(s).replace(/https?:\/\/[^\s<]+[^\s<.,)]/g, function (url) { return '<a href="' + url + '" style="color:#5b3fd6;">' + url + '</a>'; });
  };
  const html = [
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:8px 4px;">',
    '<p style="' + p + '">Hi ' + escapeHtml_(first) + ',</p>',
    '<p style="' + p + '">' + escapeHtml_(intro) + '</p>',
    paragraphs.map(function (s) { return '<p style="' + p + '">' + linkify(s) + '</p>'; }).join(''),
    list.length ? '<ul style="margin:0 0 20px;padding-left:20px;font-size:16px;line-height:1.6;color:#1d2433;">' +
      list.map(function (s) { return '<li style="margin-bottom:6px;">' + linkify(s) + '</li>'; }).join('') + '</ul>' : '',
    '<p style="margin:0 0 24px;"><a href="' + escapeHtml_(button.url) + '" style="display:inline-block;background:#6b4fe3;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;font-size:15px;">' + escapeHtml_(button.label) + '</a></p>',
    closing.slice(1).map(function (s) { return '<p style="' + p + '">' + linkify(s) + '</p>'; }).join(''),
    '<p style="' + p + '">Questions? Just reply to this email.</p>',
    '<p style="' + p + '">Venkatesh<br>Optimizer Step</p>',
    '<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">' + escapeHtml_(footer) + '</p>',
    '</div>'
  ].join('');

  const message = { to: entry.email, subject: subject, body: text, htmlBody: html, name: settings.from_name, replyTo: settings.reply_to };
  if (kind === 'confirmation' || kind === 'day') {
    message.attachments = [Utilities.newBlob(webinarIcs_(w, site), 'text/calendar', 'optimizer-step-webinar.ics')];
  }
  MailApp.sendEmail(message);
}

/* ------------------------------------------------------------------ */
/* Live quiz and certificates of participation                         */
/* ------------------------------------------------------------------ */

const QUIZ_QUESTIONS_SHEET = 'Quiz questions';
const QUIZ_ANSWERS_SHEET = 'Quiz answers';
const QUIZ_BOARD_SHEET = 'Quiz leaderboard';
const QQ_HEADERS = ['Webinar', '#', 'Question', 'A', 'B', 'C', 'D', 'Answer'];
const QQCOL = QQ_HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});
const QA_HEADERS = ['Timestamp', 'Status', 'Webinar', 'Email', 'Name', 'Answers', 'Score', 'Seconds', 'Certificate', 'Flags'];
const QACOL = QA_HEADERS.reduce(function (map, header, index) { map[header] = index + 1; return map; }, {});
const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const QUIZ_OPENS_AFTER_MINUTES = 60;   // 12:00 for an 11:00 webinar
const QUIZ_CLOSES_AFTER_MINUTES = 72;  // 12:12
const QUIZ_FORCED_OPEN_HOURS = 2;      // a quiz typed "open" still closes this long after the webinar ends
const QUIZ_FAST_SECONDS = 20;          // flagged, never refused: nobody reads five questions this fast
const CERT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1
const CERT_PATTERN = /^OS[A-HJ-NP-Z2-9]{8}$/;
// The first quiz (its questions and answer letters) is FIRST_QUIZ in QuizSeed.gs: a second file in the Apps Script
// project, kept out of the public repository so the answers stay private.

// Run once from the editor: the Quiz column on the Webinars sheet, the three quiz sheets and the first quiz.
function setupQuiz() {
  setupWebinars();
  const sheets = ensureQuizSheets_();
  const q = sheets.questions;
  const hasFirst = q.getLastRow() >= 2 && q.getRange(2, QQCOL['Webinar'], q.getLastRow() - 1, 1).getValues()
    .some(function (row) { return String(row[0]).trim() === FIRST_WEBINAR.id; });
  if (!hasFirst && typeof FIRST_QUIZ === 'undefined') {
    Logger.log('QuizSeed.gs is missing: add the questions to the Quiz questions sheet by hand.');
  } else if (!hasFirst) {
    FIRST_QUIZ.forEach(function (item, i) {
      q.appendRow([FIRST_WEBINAR.id, i + 1, item[0]].concat(item[1]).concat([item[2]]));
    });
  }
  const list = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WEBINARS_SHEET);
  list.getRange(1, WCOL['Quiz']).setNote('Leave empty: the quiz opens ' + QUIZ_OPENS_AFTER_MINUTES + ' minutes after the start and closes ' +
    QUIZ_CLOSES_AFTER_MINUTES + ' minutes after it. Type open to open it now (it stays open until you type closed, or ' +
    QUIZ_FORCED_OPEN_HOURS + ' hours after the webinar ends). Type closed to close it. Changes show within a minute.');
  CacheService.getScriptCache().removeAll(['webinars', 'quiz:' + FIRST_WEBINAR.id]);
  Logger.log('Quiz sheets ready.');
  return 'Quiz sheets ready';
}

function ensureQuizSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const style = function (sheet, headers) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#101522').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  };
  let questions = ss.getSheetByName(QUIZ_QUESTIONS_SHEET);
  if (!questions) {
    questions = ss.insertSheet(QUIZ_QUESTIONS_SHEET);
    style(questions, QQ_HEADERS);
    const widths = { Webinar: 210, '#': 40, Question: 420, A: 220, B: 220, C: 220, D: 220, Answer: 70 };
    Object.keys(widths).forEach(function (h) { questions.setColumnWidth(QQCOL[h], widths[h]); });
  }
  let answers = ss.getSheetByName(QUIZ_ANSWERS_SHEET);
  if (!answers) {
    answers = ss.insertSheet(QUIZ_ANSWERS_SHEET);
    style(answers, QA_HEADERS);
    answers.getRange('A:A').setNumberFormat('dd mmm yyyy, hh:mm:ss');
    const widths = { Timestamp: 170, Status: 90, Webinar: 210, Email: 230, Name: 180, Answers: 110, Certificate: 120 };
    Object.keys(widths).forEach(function (h) { answers.setColumnWidth(QACOL[h], widths[h]); });
  }
  let board = ss.getSheetByName(QUIZ_BOARD_SHEET);
  if (!board) {
    board = ss.insertSheet(QUIZ_BOARD_SHEET);
    board.getRange(1, 1, 1, 2).setValues([['Webinar ID', FIRST_WEBINAR.id]]).setFontWeight('bold');
    board.getRange(2, 1).setValue('Highest score first; on a tie, the earlier submission. No emails here, so it is safe to glance at, but keep it off the stream anyway.');
    board.getRange(3, 1, 1, 5).setValues([['Name', 'Score', 'Submitted (IST)', 'Seconds on the quiz', 'Flags']])
      .setFontWeight('bold').setBackground('#101522').setFontColor('#ffffff');
    board.getRange(4, 1).setFormula('=IFERROR(QUERY(\'' + QUIZ_ANSWERS_SHEET + '\'!A2:J, "select E, G, A, H, J where C = \'"&B1&"\' and lower(B) <> \'removed\' order by G desc, A asc", 0), "No answers yet")');
    board.getRange('C:C').setNumberFormat('hh:mm:ss');
    board.setFrozenRows(3);
    [200, 70, 140, 140, 120].forEach(function (width, i) { board.setColumnWidth(i + 1, width); });
  }
  return { questions: questions, answers: answers, board: board };
}

// before | open | closed, and when it opens and closes (closes is 0 while the host holds it open).
function quizWindow_(w, now) {
  const opens = w.start + QUIZ_OPENS_AFTER_MINUTES * 60e3;
  const closes = w.start + QUIZ_CLOSES_AFTER_MINUTES * 60e3;
  const hardStop = w.start + w.minutes * 60e3 + QUIZ_FORCED_OPEN_HOURS * 3600e3;
  if (w.status === 'cancelled' || w.quiz === 'closed') return { state: 'closed', opens: opens, closes: closes };
  if (w.quiz === 'open') return { state: now < hardStop ? 'open' : 'closed', opens: opens, closes: 0 };
  return { state: now < opens ? 'before' : now < closes ? 'open' : 'closed', opens: opens, closes: closes };
}

// The questions of one webinar, in order: { q, options, answer } with answer as an option index.
function readQuiz_(webinarId) {
  const cache = CacheService.getScriptCache();
  const key = 'quiz:' + webinarId;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(QUIZ_QUESTIONS_SHEET);
  let questions = [];
  if (sheet) {
    if (sheet.getLastRow() >= 2) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, QQ_HEADERS.length).getValues().forEach(function (row) {
        if (String(row[QQCOL['Webinar'] - 1]).trim() !== webinarId) return;
        const options = [];
        for (let i = 0; i < OPTION_LETTERS.length; i++) {
          const text = String(row[QQCOL[OPTION_LETTERS[i]] - 1] || '').trim();
          if (!text) break;
          options.push(text);
        }
        const answer = OPTION_LETTERS.indexOf(String(row[QQCOL['Answer'] - 1] || '').trim().toUpperCase().charAt(0));
        const text = String(row[QQCOL['Question'] - 1] || '').trim();
        if (!text || options.length < 2 || answer < 0 || answer >= options.length) {
          console.error('Quiz question skipped (needs a question, 2 to 4 options and an answer letter): ' + JSON.stringify(row));
          return;
        }
        questions.push({ n: Number(row[QQCOL['#'] - 1]) || questions.length + 1, q: text, options: options, answer: answer });
      });
      questions.sort(function (a, b) { return a.n - b.n; });
    }
  } else if (webinarId === FIRST_WEBINAR.id && typeof FIRST_QUIZ !== 'undefined') {
    questions = FIRST_QUIZ.map(function (item, i) { return { n: i + 1, q: item[0], options: item[1], answer: OPTION_LETTERS.indexOf(item[2]) }; });
  }
  cache.put(key, JSON.stringify(questions), SETTINGS_CACHE_SECONDS);
  return questions;
}

function quizInfo_(id) {
  const w = webinarById_(id);
  if (!w) return { ok: false, error: 'We could not find this quiz. Please check the link.' };
  const questions = readQuiz_(id);
  if (!questions.length) return { ok: false, error: 'This webinar has no quiz.' };
  const win = quizWindow_(w, Date.now());
  const out = {
    ok: true, id: id, title: w.title, state: win.state, total: questions.length, now: new Date().toISOString(),
    opens: new Date(win.opens).toISOString(), closes: win.closes ? new Date(win.closes).toISOString() : ''
  };
  if (win.state === 'open') out.questions = questions.map(function (q) { return { q: q.q, options: q.options }; });
  return out;
}

function quizPost_(data) {
  const webinarId = clean_(data.webinar, 80);
  const email = clean_(data.email, 254).toLowerCase().replace(/\s+/g, '');
  const w = webinarById_(webinarId);
  if (!w) return json_({ ok: false, error: 'We could not find this quiz. Please reload the page.' });
  const questions = readQuiz_(webinarId);
  if (!questions.length) return json_({ ok: false, error: 'This webinar has no quiz.' });
  const win = quizWindow_(w, Date.now());
  if (win.state === 'before') {
    return json_({ ok: false, state: 'before', error: 'The quiz opens at ' + Utilities.formatDate(new Date(win.opens), TZ, 'h:mm a') + ' IST, during the live session.' });
  }
  if (win.state === 'closed') return json_({ ok: false, state: 'closed', error: 'The quiz has closed. The answers are in the replay.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json_({ ok: false, field: 'email', error: 'Please enter a valid email address.' });
  const answers = Array.isArray(data.answers) ? data.answers : [];
  const complete = answers.length === questions.length && answers.every(function (a, i) {
    return typeof a === 'number' && a % 1 === 0 && a >= 0 && a < questions[i].options.length;
  });
  if (!complete) return json_({ ok: false, field: 'answers', error: 'Please answer all ' + questions.length + ' questions.' });
  if (isFlooded_()) return json_({ ok: false, busy: true, error: 'Lots of answers are coming in right now. Please press submit again in a few seconds.' });

  // Reads that need no lock come first, so the lock is held only for the duplicate check and the write.
  const registration = findWebinarSignup_(webinarSignupsSheet_(), webinarId, email);
  if (!registration) {
    return json_({ ok: false, field: 'email', unregistered: true,
      error: 'This email is not registered for this webinar. Use the email you registered with, or register first at optimizerstep.com/webinar (it takes 30 seconds), then come back.' });
  }
  const score = answers.reduce(function (sum, a, i) { return sum + (a === questions[i].answer ? 1 : 0); }, 0);
  const seconds = Math.max(0, Math.min(86400, Math.round((Number(data.elapsedMs) || 0) / 1000)));
  const code = newCertificateCode_();

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ ok: false, busy: true, error: 'The server is busy. Please press submit again in a few seconds.' });
  let duplicate = false;
  try {
    const sheet = ensureQuizSheets_().answers;
    if (findQuizAnswer_(sheet, webinarId, email)) {
      duplicate = true;
    } else {
      const values = {
        'Timestamp': new Date(),
        'Status': 'scored',
        'Webinar': webinarId,
        'Email': email,
        'Name': tidyName_(registration.name),
        'Answers': answers.map(function (a) { return OPTION_LETTERS[a]; }).join(' '),
        'Score': score,
        'Seconds': seconds,
        'Certificate': code,
        'Flags': seconds < QUIZ_FAST_SECONDS ? 'fast-submit' : ''
      };
      sheet.appendRow(QA_HEADERS.map(function (h) { return typeof values[h] === 'string' ? safeCell_(values[h]) : values[h]; }));
      SpreadsheetApp.flush();
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, busy: true, error: 'We could not save your answers. Please press submit again.' });
  } finally {
    lock.releaseLock();
  }
  // A repeat never shows the first score or certificate: the replay email carries the certificate link.
  if (duplicate) return json_({ ok: true, accepted: true, duplicate: true });
  const site = getSettings_().site_url.replace(/\/+$/, '');
  return json_({ ok: true, accepted: true, duplicate: false, score: score, total: questions.length, certificate: code, url: certificateUrl_(site, code) });
}

// The active answer (any status but "removed") for this email and webinar, if there is one.
function findQuizAnswer_(sheet, webinarId, email) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const hits = sheet.getRange(2, QACOL['Email'], last - 1, 1).createTextFinder(email).matchEntireCell(true).matchCase(false).findAll();
  for (let i = 0; i < hits.length; i++) {
    const values = sheet.getRange(hits[i].getRow(), 1, 1, QA_HEADERS.length).getValues()[0];
    if (String(values[QACOL['Webinar'] - 1]).trim() !== webinarId) continue;
    if (statusOf_(values[QACOL['Status'] - 1]) === 'removed') continue;
    return { row: hits[i].getRow(), values: values };
  }
  return null;
}

// "OS" and 8 characters (32 ^ 8 codes), from a random UUID; the fixed version digits of the UUID are skipped.
function newCertificateCode_() {
  const hex = Utilities.getUuid().replace(/-/g, '');
  const bits = hex.slice(0, 12) + hex.slice(13, 16) + hex.slice(17);
  let code = 'OS';
  for (let i = 0; i < 8; i++) code += CERT_ALPHABET.charAt(parseInt(bits.substr(i * 2, 2), 16) % CERT_ALPHABET.length);
  return code;
}

function certificateUrl_(site, code) {
  return site + '/webinar/certificate/?c=' + code;
}

// "asha rao" and "ASHA RAO" become "Asha Rao"; names typed with mixed case are left as they are.
function tidyName_(name) {
  const text = String(name || '').trim().replace(/\s+/g, ' ');
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, function (m, sep, ch) { return sep + ch.toUpperCase(); });
}

function certificateInfo_(raw) {
  const code = String(raw || '').trim().toUpperCase();
  if (!CERT_PATTERN.test(code)) return { ok: false, error: 'We could not find this certificate. Please check the link.' };
  const cache = CacheService.getScriptCache();
  const hit = cache.get('cert:' + code);
  if (hit) return JSON.parse(hit);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(QUIZ_ANSWERS_SHEET);
  let out = { ok: false, error: 'We could not find this certificate. Please check the link.' };
  if (sheet && sheet.getLastRow() >= 2) {
    const hits = sheet.getRange(2, QACOL['Certificate'], sheet.getLastRow() - 1, 1).createTextFinder(code).matchEntireCell(true).findAll();
    for (let i = 0; i < hits.length; i++) {
      const values = sheet.getRange(hits[i].getRow(), 1, 1, QA_HEADERS.length).getValues()[0];
      if (statusOf_(values[QACOL['Status'] - 1]) === 'removed') continue;
      const w = webinarById_(String(values[QACOL['Webinar'] - 1]).trim());
      if (!w) continue;
      out = {
        ok: true,
        code: code,
        name: String(values[QACOL['Name'] - 1] || '').replace(/^'/, ''),
        title: w.title,
        date: Utilities.formatDate(new Date(w.start), TZ, 'd MMMM yyyy'),
        start: new Date(w.start).toISOString(),
        minutes: w.minutes
      };
      break;
    }
  }
  cache.put('cert:' + code, JSON.stringify(out), 300);
  return out;
}

// webinar id + "|" + email -> certificate code, for the replay email.
function certificatesByEmail_() {
  const map = {};
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(QUIZ_ANSWERS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return map;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, QA_HEADERS.length).getValues().forEach(function (row) {
    if (statusOf_(row[QACOL['Status'] - 1]) === 'removed') return;
    const code = String(row[QACOL['Certificate'] - 1] || '').trim();
    if (!code) return;
    const key = String(row[QACOL['Webinar'] - 1]).trim() + '|' + String(row[QACOL['Email'] - 1]).trim().toLowerCase();
    if (!map[key]) map[key] = code;
  });
  return map;
}
