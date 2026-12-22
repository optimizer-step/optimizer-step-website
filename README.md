# Optimizer Step website

The public website at https://www.optimizerstep.com/: a landing page that sells the **live cohort**, free live
webinars that lead to it, waitlist pages for the self-paced courses, a free browser-only ML Playground (four labs,
each on its own page), policy pages, and a thank-you page for ad conversion tracking.
Signups and payments go to a Google Sheet through a small Google Apps Script backend.

## How it fits together

| Part | Where | Notes |
| --- | --- | --- |
| Website source | [`site/`](site) | Edit here, never in `docs/`. |
| Words, tracks, labs, videos, FAQ | [`site/content.py`](site/content.py) | Keep every claim true. |
| "What AI teams hire for" section | `SKILL_*` in [`site/content.py`](site/content.py) | Company names (never logos) from real job posts; evidence in [`notes/skills-evidence-2026-11-20.json`](notes/skills-evidence-2026-11-20.json). |
| Price ladder and `/pricing/` | `PRICE_TIERS`, `FOUNDING_DISCOUNT`, `PRO_LIVE_MONTHS` in [`site/content.py`](site/content.py) | Every price on the site for the self-paced plans (cards, FAQ, terms, track pages) is computed from these. Research: [`notes/pricing-research-2026-11-20.md`](notes/pricing-research-2026-11-20.md). |
| Minifier | [`package.json`](package.json), [`scripts/minify.mjs`](scripts/minify.mjs) | esbuild shrinks the published CSS/JS. Run `npm ci` once. |
| Page templates and build | [`scripts/build_pages.py`](scripts/build_pages.py) | Writes `docs/`, sitemap, robots.txt, manifest; checks every internal link. |
| Styles | [`site/assets/css/site.css`](site/assets/css/site.css) | Dark theme by default, light theme via the toggle. |
| Behaviour | [`site/assets/js/`](site/assets/js) | `site.js` (forms, cohort enrolment state, tracking), `cohort.js` (checkout), `webinar.js`, `hero.js`, `playground.js`, `welcome.js`. |
| Settings and ad tracking IDs | [`site/assets/js/config.js`](site/assets/js/config.js) | Backend URL, Meta Pixel, GA4, Google Ads, Clarity. |
| Images | [`site/assets/img/`](site/assets/img) | Made from [`site/source-images/`](site/source-images) by `python scripts/make_images.py`. |
| Published site | [`docs/`](docs) | GitHub Pages serves `/docs` from the `codex/ai-course-platform` branch. Keep `docs/CNAME`. |
| Signup backend | [`backend/apps-script/`](backend/apps-script) | Google Apps Script web app + Google Sheet. See its README. |

## Publish a change

```powershell
npm ci
```

(first time only: installs the minifier, esbuild). Then, for every change:

```powershell
python scripts/build_pages.py; if ($LASTEXITCODE -eq 0) { git add -A; git commit -m "Describe the change"; git push }
```

About a minute after the push, tell Bing and the other IndexNow search engines that the pages changed:

```powershell
python scripts/indexnow.py
```

GitHub Pages updates the live site about a minute after the push. The build prints `Internal links and anchors: all OK`;
if it lists link problems, fix them before pushing. CSS and JS URLs carry a content hash (`?v=…`), so visitors never get
a stale file after a deploy.

The published CSS and JS in `docs/` are minified (comments removed, local names shortened) and the HTML is compacted,
so the files are smaller and hard to read. Browsers must download a site's code to run it, so no website can hide its
front-end code completely; the readable source lives in `site/` and the signup data stays private in the Google Sheet.
This GitHub repository is public, so the source is also readable here unless the repository is made private
(GitHub Pages from a private repository needs a paid GitHub plan).

## Local preview

```powershell
python -m http.server 8765 --directory docs
```

Then open http://127.0.0.1:8765/. Signups from the local preview go to the real backend, so use a test address
and delete the test row from the sheet afterwards (or set its Status to `removed`).

## Waitlist signups

- Free founding seats closed in December 2026. Every course page now offers a waitlist: the start date and the price by
  email before the course opens. The people who claimed a founding seat keep it (`/terms/#founding`).
- The form posts to the Apps Script web app in `config.js` → `enrollmentEndpoint`. The **backend** decides whether a
  signup is a waitlist place or a free seat, so closing the seats needs the backend change too: see `founding_open` and
  `capacity` in its README.
- Every signup is a row in **Optimizer Step - Founding 100 signups** (Google Drive of `admin@optimizerstep.com`),
  with the ad campaign that brought the person (UTM tags and click IDs).
- After signing up, people land on `/welcome/` (confirmation, a first lesson picked for their track, the live cohort,
  YouTube, Playground, share buttons).
- Never show invented signups, seat counts or scarcity: it is illegal in India (CCPA dark-pattern guidelines, 2023) and
  breaks Meta's and Google's ad policies.

Details, limits (100 confirmation emails per day on this account) and how to redeploy are in
[`backend/apps-script/README.md`](backend/apps-script/README.md).

## Free webinars

- `/webinar/` always shows the next webinar in `site/content.py` → `WEBINARS` that has not ended when the site is
  built (the last one once all have ended). Each entry: `id`, `title`, `start` (IST, ISO format), `minutes`, the
  lead, agenda, audience, needs, what people get and, optionally, the quiz prize and a starter notebook. The build also writes
  `/webinar/<id>.ics` for Apple and Outlook calendars.
- Registrations go to the **Webinar signups** sheet with UTM tags and click IDs; the WhatsApp number only with the
  opt-in tick. The **Webinars** sheet row with the same `id` controls the live link, the replay and the emails.
  Details in [`backend/apps-script/README.md`](backend/apps-script/README.md#free-webinars).
- Tracking: a registration fires Meta `Lead` (content category `Webinar`) and a custom `WebinarRegistration`
  event, plus GA4 `sign_up` / `generate_lead` with `method: webinar_form` when GA4 is on. Waitlist signups never fire `Lead`.
- Share links add `utm_source=referral&utm_medium=share&utm_campaign=<webinar id>`.
- Adding the next webinar: add its row in the Webinars sheet first (registrations fail without it), add an entry to
  `WEBINARS`, rebuild and push.
- `/webinar/notebook/` opens the next webinar's notebook once it has one, and the latest earlier notebook until then.

## Paid live cohort (Razorpay)

- `/cohort/` sells Cohort 1 from `site/content.py` → `COHORT`: dates, sessions, the two seats (`cohort1`,
  `cohort1-review`), prices and founding prices. `/delivery/`, `/refund/`, `/terms/#cohorts` and `/privacy/`
  carry the policies Razorpay's website review asks for.
- `site/assets/js/cohort.js` reads live prices, seats and the open/closed state from the backend
  (`?action=products`), so the page never needs a rebuild to show seats left. Pay asks the backend for a Razorpay
  order, opens Razorpay's payment window on the page and sends the result back to be verified.
- The backend (`backend/apps-script/Payments.gs`) is the source of truth: the **Products** sheet sets prices,
  seats and dates; the **Payments** sheet lists every order. Founding students get the founding price
  automatically when they pay with their signup email.
- `enrol_opens` and `enrol_closes` in `COHORT` switch the wording on the whole site (announcement bar, buttons, status
  lines) at that moment, without a rebuild: the build writes the text for before, open and closed into each page and
  `<html data-enrolment>` picks one. Keep them equal to the Products sheet, which decides when people can really pay.
  A `/cohort/` page that is already open shows the payment form by itself when enrolment opens.
- Test before enrolment opens: with a Razorpay **test** key in Script properties, open `/cohort/?checkout=test`.
  The form shows with a test-mode banner, and test payments use no seats and send no Meta or GA events.
- Tracking: GA4 `begin_checkout` and `purchase`, Meta `InitiateCheckout` and `Purchase` (the server sends the
  same Purchase with the same event ID, so Meta counts it once).

## Pricing

- **On sale:** the live cohort, ₹3,999 or ₹6,999 with code review (`COHORT` and the Products sheet).
- **Planned, waitlist only:** Single Track ₹999, All Tracks ₹1,999 ("Best value"), Pro ₹4,999: one-time prices
  including all taxes. Upgrades cost only the difference.
- **ML Foundations** has no price of its own yet. The pages say it is included in All Tracks and that its own price goes
  to the waitlist first. To set one, add it to `PRICE_TIERS` and update `track_price_text` and `track_faqs`.
- **Founding seats (closed):** the students who have one keep All Tracks free, the Pro upgrade for ₹1,799 (40% off the
  ₹3,000 step) and 40% off the cohort and future paid tracks.
- Keep every promise in `PRICE_TIERS` deliverable. To change a planned price, edit `PRICE_TIERS` and rebuild.

## Ads and tracking

Meta: the pixel `1131433136148670` (dataset "Optimizer Step website") belongs to the **Optimizer Step** business
portfolio in Meta Business settings, together with the ad account. `optimizerstep.com` is verified there through the
`facebook-domain-verification` meta tag in every page's head (`SITE["facebook_domain_verification"]`); keep the tag.
Automatic advanced matching is on for email and name only (Events Manager → dataset → Settings).

Google Analytics 4 (on since 18 December 2026): property "optimizerstep.com" (570886158, measurement ID
`G-S37Q4VM880`) in the account "Optimizer Step" (421503334) of `admin@optimizerstep.com`. Data sharing is off except
technical support, Google signals is off, retention is 2 months for events and 14 months for user data; the privacy
page states all of this, so change it there too if a setting changes. Visitor counts: Reports → Realtime, or
Reports → Engagement → Pages and screens.

1. Paste your IDs into `site/assets/js/config.js` → `tracking` (Meta Pixel ID, GA4 measurement ID, Google Ads ID
   and sign-up conversion label, Microsoft Clarity project ID), rebuild and push. Empty IDs load nothing.
2. Events sent automatically:
   - Meta: `PageView`, `WaitlistSignup` (custom) and `CompleteRegistration` on `/welcome/` (once per signup),
     `Lead` on a webinar registration, plus custom `SignupFormOpen`, `CTAClick`, `PlaygroundInteraction`, `VideoPlay`, and `ViewContent` on track pages.
   - Google (GA4 / Ads): `page_view`, `sign_up`, `generate_lead`, `conversion` (when the Ads label is set),
     `form_open`, `form_start`, `form_error`, `cta_click`, `share`, `outbound_click`.
   - URL-based conversions also work: count visits to `/welcome/`.
3. Tag every ad link so each signup row shows where it came from, for example
   `https://www.optimizerstep.com/?utm_source=instagram&utm_medium=paid_social&utm_campaign=cohort1&utm_content=reel_1`.
   Click IDs (`fbclid`, `gclid`) are captured automatically.
4. Add `&join=1` to open the waitlist form straight away, and `&track=rag` (or `foundations`, `deep-learning`, `nlp`)
   to preselect a track. Track pages such as `/courses/rag/` are good landing pages for track-specific ads.

## Search engines

- **Google:** the site is verified in Google Search Console (admin@optimizerstep.com) and `sitemap.xml` is submitted
  there. Use Search Console → URL inspection → "Request indexing" after big changes.
- **Bing, DuckDuckGo, Yahoo, Yandex:** run `python scripts/indexnow.py` after each deploy (IndexNow; the key file is
  `site/static/<key>.txt`, published at the site root).
- Each page has a title, description, canonical URL, Open Graph tags and structured data (organisation, website with the
  "OptimizerStep" alternate name, instructor, FAQ, courses, breadcrumbs).
- Keep titles near 60 characters and descriptions near 155, with the searched words first: Google cuts longer ones.
  Course pages take `seo_title` and `seo_description` from `site/content.py`.
- `sitemap.xml` gives each page the date its words last changed, not the build date. `site/lastmod.json` holds a
  fingerprint and date per page; the build updates it, so commit it with the change.
- Search Console (Dec 2026) shows people searching "optimizer.step" and "optimizer step" find the site in the top 10.
  `/pytorch-optimizer-step/` answers that search; its code outputs come from a real run (`STEP_GUIDE["runs"]`), so
  rerun the snippets before changing a number. The lab pages answer common questions (`LAB_FAQS`). Keep the YouTube channel, Instagram and X
  profiles linking to https://www.optimizerstep.com/: those links help Google connect the brand to the site.

## Domain

- `www.optimizerstep.com` → CNAME `optimizer-step.github.io` (GitHub Pages custom domain, HTTPS enforced).
- `optimizerstep.com` → A `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` and
  AAAA `2606:50c0:8000::153` … `2606:50c0:8003::153` (GitHub Pages), so every path on the bare domain redirects to
  the same path on www. The old GoDaddy forwarding was removed on 20 November 2026.
- Email (Google Workspace MX, SPF, DKIM, DMARC) is unchanged. Older DNS notes: [notes/domain-diagnosis.md](notes/domain-diagnosis.md).

## Legacy files

The root `index.html`, `app.js`, `playground.js`, `launchCampaign.js` and `styles.css` are the previous single-page
version, kept only for the legacy FastAPI server (`server.py`, tests in `tests/`). They are not published.
The legacy chat, voice and enquiry API routes are documented in [notes/previous-website-readme.md](notes/previous-website-readme.md);
the Railway service that hosted them has an expired trial.

```powershell
.\.venv\Scripts\python -m unittest discover -s tests
```
