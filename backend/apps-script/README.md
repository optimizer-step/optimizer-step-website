# Signup, webinar and payment backend (Google Apps Script)

The website's forms and the live cohort checkout talk to a Google Apps Script web app that
stores everything in a Google Sheet and emails each student a confirmation.

| What | Where |
| --- | --- |
| Spreadsheet | **Optimizer Step - Founding 100 signups** in the `admin@optimizerstep.com` Google Drive |
| Script | **Optimizer Step enrollment backend** (Sheet → Extensions → Apps Script) |
| Code | [`Code.gs`](Code.gs) in this folder (keep the two in sync) |
| Web app URL | `https://script.google.com/macros/s/AKfycbwIJKFScnpdf3f6hOsWhtm7kzTjuc5_8yj7oHDtSJPnXf7vkKjtG61HE3I_s4SQFKFX/exec` |
| Runs as | `admin@optimizerstep.com`, access: Anyone |
| Website setting | `enrollmentEndpoint` in [`site/assets/js/config.js`](../../site/assets/js/config.js) |

## What it does

- `GET ?action=stats` returns `{ ok, claimed, capacity, remaining, open, today, recent }`. The website stopped using it when
  free founding seats closed (cached for 30 seconds). `today` counts signups in the last 24 hours. `recent` lists up to 6 signups from the last
  72 hours without personal details: seat number, status, track, experience level (as an index)
  and how long ago (rounded down to whole minutes). It never includes names, emails or campaign data, and skips rows
  flagged `fast-submit`, `test` or `no-notice` (see Flags below).
- `POST` (JSON sent as `text/plain`, so browsers skip the CORS preflight) validates the signup, refuses duplicates
  by email (case-insensitive), hands out seat numbers inside a script lock, appends a row and sends the confirmation email.
  Every new signup is `waitlist`. Only while `founding_open` is `TRUE` do the first `capacity` signups become `founding`.
- Bots that fill the hidden `company` field get a fake success and nothing is stored.
- Text that starts with `= + - @` is stored with a leading apostrophe, so nobody can inject a formula into the sheet.

## The spreadsheet

**Signups** has one row per person: timestamp (IST), status, seat, name, email, track, experience,
`utm_source` / `utm_medium` / `utm_campaign` / `utm_content` / `utm_term`, ad click ID (`gclid` / `fbclid` / …),
referrer, landing page, first touch, signup page, device, whether the email was sent, and flags
(`fast-submit` = the form was submitted within 2.5 seconds, which is often a bot).

To remove a test or spam entry from the counts, change its **Status** to `removed` (or delete the row).
Each new founding signup gets the lowest free seat number from 1 to `capacity`, so a removed row's number is
reused and no two active students ever share a seat number.

The **Flags** column also controls `recent` and `today` in `?action=stats`:

| Flag | Effect |
| --- | --- |
| `fast-submit` | Set automatically when the form was sent within 2.5 seconds (often a bot). Left out of the notices and the 24-hour count. |
| `no-notice` | Type it in when a student asks to be left out of the notices. |
| `test` | For your own test signups: left out of the notices and the 24-hour count (set Status to `removed` too). |

When someone signs up again with an email that already has a seat, the reply says so without the seat number or
status, so nobody can look up another person's signup by typing their email. Their original confirmation email has it.

**Settings** controls the live campaign without touching code (changes apply within about a minute):

| Setting | Meaning |
| --- | --- |
| `founding_open` | Free founding seats. `FALSE`, or no such row, sends every new signup to the waitlist. |
| `capacity` | Number of free founding seats while `founding_open` is `TRUE`. The code deployed before December 2026 doesn't know `founding_open`: there, set `capacity` to the number already claimed to close the free seats. |
| `campaign_open` | `FALSE` pauses new signups. |
| `send_emails` | `FALSE` stops confirmation emails. |
| `from_name`, `reply_to` | Sender name and reply address of the confirmation email. |
| `site_url`, `youtube_url` | Links used inside the email. |

## Free webinars

The site's `/webinar/` page posts to the same web app with `kind: "webinar"`.

- **Webinars** sheet: one row per webinar. `ID` must match the `id` in `site/content.py` → `WEBINARS`.
  `Status`: `scheduled` (default), `closed` (no new registrations) or `cancelled` (no emails).
  `Live URL`: paste the YouTube live link once the stream is scheduled; until then the emails use the
  channel's `/live` address, which opens the upcoming or running stream. `Replay URL` (and `Notebook URL`)
  send the replay email to everyone registered, after the session. `Prize`: one line used in the confirmation.
- **Webinar signups** sheet: one row per person per webinar (a second registration with the same email
  is not added; one that adds a WhatsApp number fills it in). Status `registered`; set `removed` for test
  or spam rows and `unsubscribed` when someone replies "stop": both get no further emails. Add `test` in
  Flags to leave a row out of the count.
- Emails, each logged in its own column with the time it went:
  - **Confirmation** on registering, with a calendar file and a Google Calendar link. Someone who
    registers while the session is live gets the live link instead; after the end, nothing until the replay.
  - **24h reminder**: 2 to 26 hours before ("Tomorrow" or "Today"), not for people who registered in the last day.
  - **1h reminder**: 5 to 70 minutes before, with the live link.
  - **Replay email**: once `Replay URL` is filled in.
- `webinarReminderTick` sends them. It needs a **time-driven trigger every 15 minutes**: editor →
  Triggers (clock icon) → Add trigger → `webinarReminderTick`, Time-driven, Minutes timer, Every 15 minutes.
  If the daily email quota runs out, confirmations wait in the sheet as `queued` and go on the next run;
  reminders stop at 10 emails left, so new registrations still get confirmed.
- WhatsApp numbers are only stored with the opt-in tick, and the tick replaces them with `deleted`
  30 days after the webinar (the privacy policy promises this). Sending WhatsApp reminders is manual for now,
  from the WhatsApp Business app.
- Registered count, no names: `?action=webinar&id=<webinar id>`.

First time: paste the code, run `setupWebinars()` once from the editor (it adds both sheets and the webinars in
`SEED_WEBINARS`), redeploy as a new version, then add the trigger. Running it again only adds webinars that are
missing. A new webinar can also be typed into the sheet by hand: `ID`, `Title`, `Start (IST)`, `Minutes`, `Status`.
Registrations fail with "This webinar is not open for registration" until its row exists.

**Email limit:** confirmations and reminders share the 100 emails a day. Around 80 registrations, the
24-hour and 1-hour reminders alone use most of the day's quota, so move webinar emails to an email service
(Brevo, MailerLite) before the ads scale up.

## Email limit

Google currently allows this account **100 Apps Script emails per day** (the setup log reported 100).
If more than 100 people sign up in one day, their signups are still saved, but the extra confirmation
emails fail and the **Email sent** column says `failed: …`. If the ads bring more than that, either
email those students manually from the sheet, or move confirmations to an email service (Brevo, MailerLite, etc.).

## Paid enrolment (Razorpay)

`Payments.gs` sells the live cohort. The website never sees the secret key; it asks this script for a Razorpay
order, opens Razorpay's payment window, and sends the payment back here to be checked.

**One-time setup**

1. In the Razorpay dashboard: **Account & Settings → API keys → Generate key** (test mode first).
2. In the Apps Script editor: **Project Settings → Script properties → Add**: `RAZORPAY_KEY_ID` and
   `RAZORPAY_KEY_SECRET`. Keys starting `rzp_test_` run in test mode; `rzp_live_` takes real money.
3. Run `setupPayments` once (creates the **Products** and **Payments** sheets), then `testRazorpayKeys`.
4. **Triggers → Add trigger:** `paymentsTick`, time-driven, every 10 minutes. It records payments whose
   browser closed before confirming, captures authorized payments, and marks orders unpaid after 24 hours as
   `abandoned`. (Apps Script can't read webhook headers, so this check replaces a Razorpay webhook.)
5. In Razorpay, add `optimizerstep.com` and `www.optimizerstep.com` as the website; live payments only work from
   registered domains.

**Products sheet:** one row per seat type: ID, name, price and founding price (INR, taxes included), seats for
that row, a seat group and the group's seats (both cohort seats share 25), opening and closing time (IST), status
(`open` sells; anything else, such as `closed`, stops sales) and the extra lines for the confirmation email. Changes show on the site within
30 seconds.

**Payments sheet:** one row per order. Status goes `created` → `paid` (or `abandoned`). Change a row to
`refunded` after refunding it in Razorpay: that frees the seat. A pending order holds a seat for 20 minutes.
The **Flags** column notes anything to check by hand, such as an amount that doesn't match or a sale past the
seat cap (you also get an "OVER CAP" email). Test-mode rows say so and never use seats.

**Each paid order:** a confirmation email to the student (`[TEST]` in test mode), a Meta `Purchase` through the
Conversions API with the same event ID as the browser's, and a sale email to `NOTIFY_EMAIL` (or the owner).

## Second gateway (Cashfree)

The page offers Cashfree next to Razorpay. With keys for both, buyers see a "Pay with" choice; with one, they
just get that one. A gateway with test keys only takes orders from `/cohort/?checkout=test`, so nobody pays in
test mode by accident.

1. In the Cashfree dashboard, switch to the test environment and open **Developers → API Keys**.
2. **Script properties:** `CASHFREE_APP_ID`, `CASHFREE_SECRET`, and `CASHFREE_ENV` = `sandbox` (later `production`).
3. Run `testCashfreeKeys`, then pay once on `/cohort/?checkout=test` with Cashfree's test card.
4. Before live payments: production keys, `CASHFREE_ENV` = `production`, and `https://www.optimizerstep.com`
   added under **Developers → Whitelisting** (Cashfree checks the contact, terms and refund pages).

Cashfree order IDs start `cf-`. The page asks this script to check the order with Cashfree after the payment
window closes (`kind: cfpayment`), and `paymentsTick` checks any it missed. Refunds are made in the Cashfree
dashboard; then mark the row `refunded`.

## Before enrolment opens: checklist

1. `?action=products&ids=cohort1,cohort1-review` says `mode: live`, lists the gateways you expect as `live`, and
   shows both products with `state: before` and the right `opens` time.
2. Each live gateway has taken one small real payment end to end: paid row in **Payments**, confirmation email, refund.
3. `paymentsTick` and `webinarReminderTick` have their time-driven triggers.
4. At opening time the page switches by itself, including pages that were already open.

## Updating the code

1. Edit `Code.gs` (and `Payments.gs`) here, then paste each into the file of the same name in the Apps Script
   editor (replace everything) and save.
2. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.**
   Editing the existing deployment keeps the same URL, so the website needs no change.
   (Creating a *new* deployment gives a new URL, which would then have to go into `config.js`.)

## Quick checks

```powershell
curl.exe -sL "https://script.google.com/macros/s/AKfycbwIJKFScnpdf3f6hOsWhtm7kzTjuc5_8yj7oHDtSJPnXf7vkKjtG61HE3I_s4SQFKFX/exec?action=stats"
```

Executions and errors are listed in the Apps Script editor under **Executions**.
