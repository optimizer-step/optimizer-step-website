"""Build the static Optimizer Step website into /docs (published by GitHub Pages).

    python scripts/build_pages.py

Source files live in /site:
  site/content.py        words, tracks, labs, videos, FAQs
  site/assets/           CSS, JavaScript and images (copied with cache-busting ?v= hashes)
  site/static/           files served from the site root (favicon.ico, apple-touch-icon.png)

The build wipes /docs (except CNAME and .nojekyll), writes every page, the sitemap,
robots.txt and the web manifest, and then checks every internal link and #anchor.
"""
from __future__ import annotations

import hashlib
import html
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "site"
OUT = ROOT / "docs"
LASTMOD_FILE = SRC / "lastmod.json"
KEEP = {"CNAME", ".nojekyll"}

spec = importlib.util.spec_from_file_location("site_content", SRC / "content.py")
content = importlib.util.module_from_spec(spec)
spec.loader.exec_module(content)

SITE = content.SITE
TRACKS = content.TRACKS
NEW_COURSES = content.NEW_COURSES
LABS = content.LABS
VIDEOS = content.VIDEOS
FAQS = content.FAQS
LAB_PANELS = content.LAB_PANELS
LAB_EXPLAINERS = content.LAB_EXPLAINERS
LAB_FAQS = getattr(content, "LAB_FAQS", {})
STEP_GUIDE = content.STEP_GUIDE
PRICE_TIERS = content.PRICE_TIERS
TIER_BY_ID = {t["id"]: t for t in PRICE_TIERS}
FOUNDING_DISCOUNT = content.FOUNDING_DISCOUNT
PRO_LIVE_MONTHS = content.PRO_LIVE_MONTHS
SKILL_DEMAND = content.SKILL_DEMAND
SKILL_COMPANIES = content.SKILL_COMPANIES
SKILLS_CHECKED = content.SKILLS_CHECKED
SKILLS_POSTS_READ = content.SKILLS_POSTS_READ
GUIDE = content.GUIDE
WEBINARS = getattr(content, "WEBINARS", [])
COHORT = content.COHORT
TRACK_BY_ID = {t["id"]: t for t in TRACKS}
LAB_BY_SLUG = {lab["slug"]: lab for lab in LABS}
URL = SITE["url"]
TODAY = date.today().isoformat()

ASSET_HASHES: dict[str, str] = {}


def e(text: str) -> str:
    return html.escape(str(text), quote=True)


def strip_tags(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text)


def asset(rel: str) -> str:
    if rel not in ASSET_HASHES:
        raise KeyError(f"Unknown asset: {rel}")
    return f"/assets/{rel}?v={ASSET_HASHES[rel]}"


def config_endpoint() -> str:
    text = (SRC / "assets" / "js" / "config.js").read_text(encoding="utf-8")
    match = re.search(r'enrollmentEndpoint:\s*"([^"]*)"', text)
    return match.group(1) if match else ""


# --------------------------------------------------------------------------- components

def cta(label: str, where: str, track: str | None = None, cls: str = "button button-primary", arrow: bool = True) -> str:
    """A button that opens the course waitlist form."""
    track_attr = f' data-track="{e(track)}"' if track else ""
    arrow_html = ' <span class="arrow" aria-hidden="true">→</span>' if arrow else ""
    return f'<button class="{cls}" type="button" data-enroll data-cta="{e(where)}"{track_attr}><span>{e(label)}</span>{arrow_html}</button>'


# Cohort enrolment has three states: before it opens, open, and closed. The page carries the words for all three and
# <html data-enrolment="..."> picks one (ENROLMENT_BOOT before the first paint, then site.js as time passes), so the
# whole site switches at the opening time without a rebuild. The Products sheet still decides what can be bought.

def enrolment_state() -> str:
    now = datetime.now(timezone.utc)
    if now < datetime.fromisoformat(COHORT["enrol_opens"]):
        return "before"
    return "open" if now <= datetime.fromisoformat(COHORT["enrol_closes"]) else "closed"


def by_state(before: str, open_: str, closed: str) -> str:
    return "".join(f'<span data-when="{key}">{text}</span>' for key, text in (("before", before), ("open", open_), ("closed", closed)))


def short_moment(iso: str) -> str:
    """'Sat 9 Jan, 11:00 AM IST'"""
    d = datetime.fromisoformat(iso)
    return f"{d:%a} {d.day} {d:%b}, {clock(d)} IST"


def enrolment_line() -> str:
    label = e(COHORT["label"])
    return by_state(f'Enrolment opens {short_moment(COHORT["enrol_opens"])}',
                    f'Enrolment is open until {short_moment(COHORT["enrol_closes"])}',
                    f"{label} enrolment has closed")


def cohort_cta(where: str, cls: str = "button button-primary", arrow: bool = True, attrs: str = "") -> str:
    label = e(COHORT["label"])
    arrow_html = ' <span class="arrow" aria-hidden="true">→</span>' if arrow else ""
    return (f'<a class="{cls}" href="/{COHORT["slug"]}/" data-cta="{e(where)}"{attrs}>'
            f'<span>{by_state("See " + label, "Join " + label, "See " + label)}</span>{arrow_html}</a>')


def launch_webinar() -> dict | None:
    """The free webinar during which cohort enrolment opens."""
    day = COHORT["enrol_opens"][:10]
    return next((w for w in WEBINARS if w["start"][:10] == day), None)


def signup_form(prefix: str, track: str = "undecided", context: str = "modal") -> str:
    options = [("undecided", "Not sure yet: help me choose")] + [(t["id"], f'{t["title"]} ({t["level"].lower()})') for t in TRACKS]
    option_html = "".join(
        f'<option value="{e(value)}"{" selected" if value == track else ""}>{e(label)}</option>' for value, label in options
    )
    experiences = ["Just starting", "Know some Python", "Building ML projects"]
    chips = "".join(
        f'<label class="chip"><input type="radio" name="experience" value="{e(x)}"{" required" if i == 0 else ""} '
        f'aria-describedby="{prefix}-experience-error"><span>{e(x)}</span></label>'
        for i, x in enumerate(experiences)
    )
    return f"""<form class="signup-form" data-signup-form="{e(context)}" novalidate>
  <p class="form-note" data-member-note hidden></p>
  <div class="field">
    <label for="{prefix}-name">Your name</label>
    <input id="{prefix}-name" name="name" type="text" autocomplete="name" required minlength="2" maxlength="80" placeholder="Your full name" aria-describedby="{prefix}-name-error">
    <p class="field-error" id="{prefix}-name-error" data-error-for="name" hidden></p>
  </div>
  <div class="field">
    <label for="{prefix}-email">Email address</label>
    <input id="{prefix}-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254" placeholder="you@example.com" aria-describedby="{prefix}-email-hint {prefix}-email-error">
    <p class="field-hint" id="{prefix}-email-hint">We'll send your confirmation here.</p>
    <p class="field-suggest" data-email-suggest hidden>Did you mean <button type="button"></button>?</p>
    <p class="field-error" id="{prefix}-email-error" data-error-for="email" hidden></p>
  </div>
  <div class="field">
    <label for="{prefix}-track">Which track interests you most?</label>
    <select id="{prefix}-track" name="track">{option_html}</select>
  </div>
  <fieldset class="field">
    <legend>Your experience</legend>
    <div class="chip-row">{chips}</div>
    <p class="field-error" id="{prefix}-experience-error" data-error-for="experience" hidden></p>
  </fieldset>
  <div class="hp" aria-hidden="true"><label for="{prefix}-company">Company</label><input id="{prefix}-company" type="text" name="company" tabindex="-1" autocomplete="off"></div>
  <p class="form-error" data-form-error role="alert" hidden></p>
  <button class="button button-primary button-block" type="submit" data-submit><span>Join the waitlist</span> <span class="arrow" aria-hidden="true">→</span></button>
  <ul class="trust-row"><li>No payment now</li><li>Takes 30 seconds</li></ul>
  <p class="form-fineprint">By joining the waitlist you agree to the <a href="/terms/">terms</a> and <a href="/privacy/">privacy policy</a>. We only email you about the courses.</p>
</form>"""


def waitlist_card(prefix: str, track: str = "undecided") -> str:
    return f"""<div class="offer-card" data-signup-inline>
  <div class="offer-top"><span class="offer-icon" aria-hidden="true">✦</span><span>Course waitlist</span></div>
  <p class="offer-sub">Be the first to know when it opens. We email you the start date and the price, and you decide then.</p>
  {signup_form(prefix, track, "inline")}
</div>"""


def cohort_promo(anchor: str = "join") -> str:
    """The live cohort, the course on sale now: used on the home, courses and pricing pages."""
    c = COHORT
    t0, t1 = c["tiers"]
    start, end = c["sessions"][0][0], c["sessions"][-1][0]
    return f"""<section class="section offer-section" id="{anchor}" aria-labelledby="{anchor}-title">
  <div class="container offer-grid">
    <div class="offer-copy">
      <span class="eyebrow">{e(c["label"])} · live · {c["seats"]} seats</span>
      <h2 id="{anchor}-title">Ship an LLM app on your own documents. <em>In 4 Saturdays.</em></h2>
      <p>{e(c["name"])}. {e(c["promise"])}</p>
      <ul class="check-list">
        <li>Four live Saturday sessions in Hinglish, {e(cohort_date(start)[4:])} to {e(cohort_date(end)[4:])} {end[:4]}</li>
        <li>Live help after every session, and every recording</li>
        <li>A GitHub repo for each session</li>
        <li>A full refund until Session 2 starts</li>
      </ul>
    </div>
    <div class="offer-card" data-cohort-promo>
      <div class="offer-top"><span class="offer-icon" aria-hidden="true">●</span><span>{e(c["label"])} · Saturdays from {e(cohort_date(start)[4:])}</span></div>
      <div class="price"><strong>{inr(t0["price"])}</strong><span>one payment, all taxes included</span></div>
      <p class="offer-sub">Or {inr(t1["price"])} with two written code reviews and a call about your project ({t1["seats"]} seats).</p>
      <p class="enrol-status">{enrolment_line()}</p>
      <div class="enrol-actions">{cohort_cta("cohort-promo", "button button-primary button-block")}<a class="button button-outline button-block" href="/webinar/">Join the free webinar first</a></div>
    </div>
  </div>
</section>"""


# --------------------------------------------------------------------------- price ladder

def inr(amount: int) -> str:
    return f"₹{amount:,}"


def founding_pro_upgrade() -> int:
    """Students who claimed a founding seat before it closed have All Tracks free. Their Pro upgrade is the regular step from
    All Tracks to Pro minus the founding discount, rounded down to a price ending in 99."""
    step = TIER_BY_ID["pro"]["price"] - TIER_BY_ID["all"]["price"]
    price = step * (100 - FOUNDING_DISCOUNT) // 100
    return price // 100 * 100 - 1 if price >= 100 else price


def tier_nudge(t: dict) -> str:
    p = {key: tier["price"] for key, tier in TIER_BY_ID.items()}
    if t["id"] == "track":
        return "Pick the one skill your goal needs."
    if t["id"] == "all":
        return f"Only {inr(p['all'] - p['track'])} more than Single Track, for three more tracks."
    return f"{inr(p['pro'] - p['all'])} more than All Tracks, for a year of live help."


def tier_card(t: dict) -> str:
    featured = bool(t.get("badge"))
    badge = f'<span class="tier-badge">{e(t["badge"])}</span>' if featured else ""
    items = "".join(f"<li>{e(item)}</li>" for item in t["includes"])
    button = "button button-primary button-block" if featured else "button button-outline button-block"
    action = cta("Join the waitlist", f"pricing-{t['id']}", None, button, arrow=False)
    return f"""<article class="tier-card{' is-featured' if featured else ''}" aria-labelledby="tier-{t['id']}">
  {badge}<h3 id="tier-{t['id']}">{e(t['name'])}</h3>
  <p class="tier-tagline">{e(t['tagline'])}</p>
  <p class="tier-price"><strong>{inr(t['price'])}</strong><span>planned · one-time · taxes included</span></p>
  <p class="tier-nudge">{e(tier_nudge(t))}</p>
  <ul class="tier-list">{items}</ul>
  {action}
</article>"""


def ladder_steps() -> str:
    """The upgrade path as Apple-style step-ups: each step shows only what it adds."""
    steps, previous = [], 0
    for t in PRICE_TIERS:
        cost = ("+" if previous else "") + inr(t["price"] - previous)
        steps.append(f'<li><span class="step-name">{e(t["name"])}</span><span class="step-cost">{cost}</span></li>')
        previous = t["price"]
    return f'<ol class="ladder-steps" aria-label="Upgrade path and the extra cost of each step">{"".join(steps)}</ol>'


def tier_table() -> str:
    yes = '<span aria-hidden="true">✓</span><span class="visually-hidden">Included</span>'
    no = '<span aria-hidden="true">–</span><span class="visually-hidden">Not included</span>'
    rows = [
        ("ML Foundations track and its project", [no, yes, yes]),
        ("Advanced tracks", ["1 of your choice", "All 3", "All 3"]),
        ("Projects for your portfolio", ["1", "4", "4"]),
        ("Certificate for each completed track", [yes, yes, yes]),
        ("Live Q&amp;A sessions", [no, no, f"Monthly, {PRO_LIVE_MONTHS} months"]),
        ("Written feedback on your projects", [no, no, yes]),
        ("Planned price", [inr(t["price"]) for t in PRICE_TIERS]),
    ]
    head = "".join(f'<th scope="col">{e(t["name"])}</th>' for t in PRICE_TIERS)
    body = "".join(f'<tr><th scope="row">{label}</th>' + "".join(f"<td>{cell}</td>" for cell in cells) + "</tr>" for label, cells in rows)
    return f'<div class="table-scroll"><table class="tier-table"><caption class="visually-hidden">What each tier includes</caption><thead><tr><td></td>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def pricing_teaser() -> str:
    chips = "".join(f'<li><strong>{e(t["name"])}</strong><span>{inr(t["price"])}</span></li>' for t in PRICE_TIERS)
    return f"""<section class="section-tight container" aria-labelledby="ladder-title">
  <div class="pricing-teaser">
    <div><span class="eyebrow">Self-paced tracks · coming next</span><h2 id="ladder-title">Learn at your own pace. <em>One payment.</em></h2>
    <p>The self-paced tracks open in stages. Advanced tracks are planned from {inr(TIER_BY_ID['track']['price'])}, and when you upgrade you only ever pay the difference.</p>
    <a class="text-link" href="/pricing/">See plans and pricing&nbsp;<span aria-hidden="true">→</span></a></div>
    <ol class="teaser-ladder" aria-label="Plans and planned prices">{chips}</ol>
  </div>
</section>"""


def course_card(t: dict, heading: str = "h3") -> str:
    tags = "".join(f"<li>{e(tag)}</li>" for tag in t["tags"])
    return f"""<article class="course-card">
  <div class="course-top"><span class="course-icon" aria-hidden="true">{t["icon"]}</span><span class="course-level">{e(t["level"])}</span></div>
  <{heading}><a href="/courses/{t["slug"]}/">{e(t["title"])}</a></{heading}>
  <p>{e(t["tagline"])}</p>
  <ul class="tag-row" aria-label="Tools and topics">{tags}</ul>
  <p class="course-project"><strong>You'll build:</strong> {e(t["project"])}</p>
  <div class="course-actions">{cta("Join the waitlist", "course-card", t["id"], "button button-outline", arrow=False)}<a class="text-link" href="/courses/{t["slug"]}/">Syllabus<span class="visually-hidden"> for {e(t["title"])}</span> <span aria-hidden="true">→</span></a></div>
</article>"""


def video_card(video_id: str) -> str:
    v = VIDEOS[video_id]
    label = "Hindi · YouTube" if v.get("hindi") else "YouTube"
    return (f'<a class="video-card" href="https://www.youtube.com/watch?v={e(video_id)}" target="_blank" rel="noopener" data-outbound="video-card">'
            f'<img src="https://i.ytimg.com/vi/{e(video_id)}/mqdefault.jpg" alt="" width="320" height="180" loading="lazy" decoding="async">'
            f'<div><strong>{e(v["title"])}</strong><span>{label} <span aria-hidden="true">↗</span><span class="visually-hidden"> (opens YouTube)</span></span></div></a>')


def video_facade(video_id: str, label: str) -> str:
    return (f'<a class="video-facade" href="https://www.youtube.com/watch?v={e(video_id)}" data-youtube="{e(video_id)}" data-title="{e(label)}">'
            f'<img src="https://i.ytimg.com/vi/{e(video_id)}/hqdefault.jpg" alt="" width="480" height="360" loading="lazy" decoding="async">'
            f'<span class="play" aria-hidden="true">▶</span><span class="video-label">{e(label)}</span></a>')


def social_links(where: str) -> str:
    links = [("YouTube", SITE["youtube"]), ("Instagram", SITE["instagram"]), ("LinkedIn", SITE["linkedin"]), ("X", SITE["x"])]
    return "".join(
        f'<li><a href="{e(href)}" target="_blank" rel="noopener" data-outbound="{e(where)}">{name} <span aria-hidden="true">↗</span></a></li>'
        for name, href in links
    )


def skills_section() -> str:
    """Skills named in current AI job posts. Company names only, never logos: they describe public
    job posts, and the section says plainly that Optimizer Step is not affiliated with these companies."""
    names = "".join(f"<li>{e(name)}</li>" for name in SKILL_COMPANIES)
    cards = []
    for skill in SKILL_DEMAND:
        t = TRACK_BY_ID[skill["track"]]
        companies = " · ".join(f"<strong>{e(c)}</strong>" for c in skill["companies"])
        cards.append(f"""<article class="skill-card">
  <span class="skill-icon" aria-hidden="true">{t["icon"]}</span>
  <h3>{e(skill["title"])}</h3>
  <p>{e(skill["text"])}</p>
  <p class="skill-seen"><span>Named in current job posts at</span>{companies}</p>
  <a class="text-link" href="/courses/{t["slug"]}/">Learn it in {e(t["title"])}&nbsp;<span aria-hidden="true">→</span></a>
</article>""")
    sources = "".join(
        f'<li><strong>{e(skill["title"])}:</strong> '
        + "; ".join(f'<a href="{e(url)}" target="_blank" rel="noopener nofollow" data-outbound="skills-source">{e(company)}, {e(title)}</a>'
                    for company, title, url in skill["sources"])
        + "</li>"
        for skill in SKILL_DEMAND
    )
    return f"""<section class="section container skills-section" id="skills" aria-labelledby="skills-title">
  <div class="section-heading"><div><span class="eyebrow">What AI teams hire for</span><h2 id="skills-title">Skills from today's AI job posts, <em>taught track by track.</em></h2></div><p>We read current AI and machine-learning job posts from the companies below. These four skill sets come up across their posts, and each one has its own track.</p></div>
  <div class="company-strip">
    <div class="company-marquee" role="region" aria-label="Companies whose job posts we checked"><ul class="company-track">{names}</ul><ul class="company-track" aria-hidden="true">{names}</ul></div>
    <button class="marquee-toggle" type="button" data-marquee-toggle aria-pressed="false" aria-label="Pause the scrolling company names">❚❚</button>
  </div>
  <div class="skill-grid">{"".join(cards)}</div>
  <p class="skills-note">Company names describe their public job posts only. Optimizer Step is independent and is not affiliated with, sponsored by or endorsed by any company named here.</p>
  <details class="skills-sources"><summary>Where this comes from</summary>
    <p>On {e(SKILLS_CHECKED)} we scanned {e(SKILLS_POSTS_READ)} engineering, research and data-science job posts from the companies above, on their official job boards, and noted which skills each post names. One example post for each company listed:</p>
    <ul>{sources}</ul>
    <p>Job posts change often, so some of these links will close over time. Company names only describe their public job posts. Optimizer Step is independent and is not affiliated with, sponsored by or endorsed by any company named here. All trademarks belong to their owners.</p>
  </details>
</section>"""


def faq_html() -> str:
    items = "".join(
        f"<details><summary>{e(q)}</summary><div><p>{a.format(**SITE)}</p></div></details>" for q, a in FAQS
    )
    return f'<div class="faq-list">{items}</div>'


def cta_band(eyebrow: str, title: str, text: str, where: str, extra: str = "") -> str:
    """The closing band: it always leads to the live cohort."""
    return f"""<section class="section-tight"><div class="container"><div class="cta-band">
  <div><span class="eyebrow">{e(eyebrow)}</span><h2>{title}</h2><p>{text}</p></div>
  <div class="cta-actions">{cohort_cta(where)}{extra}<small>{enrolment_line()}</small></div>
</div></div></section>"""


def breadcrumbs(items: list[tuple[str, str | None]]) -> str:
    parts = []
    for name, href in items:
        parts.append(f'<li><a href="{href}">{e(name)}</a></li>' if href else f'<li aria-current="page">{e(name)}</li>')
    return f'<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>{"".join(parts)}</ol></nav>'


# --------------------------------------------------------------------------- structured data

ORG_ID = URL + "/#organization"
PERSON_ID = URL + "/#instructor"
KNOWS_ABOUT = ["Machine learning", "Artificial intelligence", "Deep learning", "PyTorch", "Computer vision",
               "Natural language processing", "Transformers", "Retrieval-augmented generation", "Python"]


def org_schema() -> dict:
    return {
        "@type": "EducationalOrganization",
        "@id": ORG_ID,
        "name": SITE["name"],
        "alternateName": "OptimizerStep",
        "description": "Hands-on AI and machine learning courses and free YouTube lessons, from Python and ML foundations to deep learning, NLP and RAG.",
        "url": URL + "/",
        "logo": URL + "/assets/img/icon-512.png",
        "email": SITE["email"],
        "sameAs": [SITE["youtube"], SITE["instagram"], SITE["x"]],
        "founder": {"@id": PERSON_ID},
        "areaServed": "IN",
        "knowsAbout": KNOWS_ABOUT,
    }


def person_schema() -> dict:
    return {
        "@type": "Person",
        "@id": PERSON_ID,
        "name": SITE["instructor"],
        "jobTitle": "Founder and instructor",
        "image": URL + "/assets/img/venkatesh-480.webp",
        "worksFor": {"@id": ORG_ID},
        "knowsAbout": KNOWS_ABOUT,
        "sameAs": [SITE["youtube"], SITE["linkedin"], SITE["x"], SITE["instagram"]],
    }


def breadcrumb_schema(items: list[tuple[str, str]]) -> dict:
    return {
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "name": name, "item": URL + path} for i, (name, path) in enumerate(items)
        ],
    }


def jsonld(nodes: list[dict]) -> str:
    if not nodes:
        return ""
    data = {"@context": "https://schema.org", "@graph": nodes}
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return f'<script type="application/ld+json">{text}</script>'


# --------------------------------------------------------------------------- layout

THEME_BOOT = ('<script>document.documentElement.classList.add("js");try{if(localStorage.getItem("optimizerstep-theme-v1")==="light")'
              'document.documentElement.setAttribute("data-theme","light")}catch(e){}</script>')

# Sets the cohort state before the first paint; site.js keeps it current while the page is open.
ENROLMENT_BOOT = ('<script>(function(){var r=document.documentElement,n=Date.now();r.setAttribute("data-enrolment",'
                  'n<+r.getAttribute("data-enrol-opens")?"before":n<=+r.getAttribute("data-enrol-closes")?"open":"closed")})()</script>')

NAV = [("/webinar/", "Free webinar", "webinar"), ("/cohort/", "Live cohort", "cohort"), ("/courses/", "Courses", "courses"), ("/playground/", "Playground", "playground"), ("/pricing/", "Pricing", "pricing"), ("/#faq", "FAQ", None)]


def enrolment_attrs() -> str:
    opens, closes = (int(datetime.fromisoformat(COHORT[key]).timestamp() * 1000) for key in ("enrol_opens", "enrol_closes"))
    return f'data-enrolment="{enrolment_state()}" data-enrol-opens="{opens}" data-enrol-closes="{closes}"'


def pixel_boot() -> str:
    # Meta's pixel starts in the head, before the deferred scripts, so a visitor who leaves within a
    # second or two still counts as a landing page view. site.js sees window.OS_PIXEL_BOOT and skips its own init.
    m = re.search(r'metaPixelId:\s*"(\d{6,20})"', (ROOT / "site" / "assets" / "js" / "config.js").read_text(encoding="utf-8"))
    if not m:
        return ""
    return ('<script>window.OS_PIXEL_BOOT=1;!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?'
            'n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";'
            'n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}'
            '(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");'
            f'fbq.disablePushState=!0;fbq("init","{m.group(1)}");fbq("track","PageView");</script>')


def header(section: str | None, header_cta: str | None = None) -> str:
    links = "".join(
        f'<a href="{href}"{" aria-current=\"page\"" if key and key == section else ""}>{label}</a>' for href, label, key in NAV
    )
    return f"""<header class="site-header">
  <div class="container nav-inner">
    <a class="brand" href="/" aria-label="Optimizer Step home"><img src="{asset("img/emblem-72.webp")}" srcset="{asset("img/emblem-72.webp")} 1x, {asset("img/emblem-144.webp")} 2x" width="36" height="36" alt=""><span>optimizer<span class="brand-muted">step</span><span class="brand-period">.</span></span></a>
    <nav class="site-nav" aria-label="Main">{links}</nav>
    <div class="nav-actions"><button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to light mode" aria-pressed="false">◐</button>{header_cta or cohort_cta("header", "button button-primary button-small", arrow=False)}</div>
  </div>
</header>"""


def announcement() -> str:
    c = COHORT
    w = launch_webinar()
    if w:
        before = f'Enrolment opens live at the free webinar, {short_moment(c["enrol_opens"])}'
        before_link = '<a class="announcement-cta" data-when="before" href="/webinar/" data-cta="announcement-webinar">Register free <span aria-hidden="true">→</span></a>'
    else:
        before = f'Enrolment opens {short_moment(c["enrol_opens"])}'
        before_link = f'<a class="announcement-cta" data-when="before" href="/{c["slug"]}/" data-cta="announcement">See it <span aria-hidden="true">→</span></a>'
    text = by_state(before, f'{c["seats"]} seats. Enrolment closes {short_moment(c["enrol_closes"])}', "Enrolment has closed")
    return (f'<div class="announcement"><span class="spark" aria-hidden="true">✦</span><strong>{e(c["label"])}</strong>'
            f'<span class="announcement-text">{text}</span>{before_link}'
            f'<a class="announcement-cta" data-when="open" href="/{c["slug"]}/" data-cta="announcement">Join now <span aria-hidden="true">→</span></a>'
            f'<a class="announcement-cta" data-when="closed" href="/{c["slug"]}/" data-cta="announcement">See it <span aria-hidden="true">→</span></a></div>')


def footer() -> str:
    track_links = "".join(f'<li><a href="/courses/{t["slug"]}/">{e(t["title"])}</a></li>' for t in [*TRACKS, *NEW_COURSES])
    return f"""<footer class="site-footer">
  <div class="container footer-inner">
    <div class="footer-brand">
      <a class="brand" href="/" aria-label="Optimizer Step home"><img src="{asset("img/emblem-72.webp")}" width="36" height="36" alt="" loading="lazy"><span>optimizer<span class="brand-muted">step</span><span class="brand-period">.</span></span></a>
      <p>{e(SITE["tagline"])} Hands-on AI and machine learning courses from the Optimizer Step YouTube channel.</p>
      <ul class="social-row" aria-label="Optimizer Step on social media">{social_links("footer")}</ul>
    </div>
    <div class="footer-col"><h2>Learn</h2><ul><li><a href="/webinar/">Free live webinar</a></li><li><a href="/{COHORT["slug"]}/">Live cohort</a></li><li><a href="/courses/">All courses</a></li><li><a href="/{GUIDE["slug"]}/">AI &amp; ML roadmap</a></li><li><a href="/{STEP_GUIDE["slug"]}/">What optimizer.step() does</a></li><li><a href="/playground/">ML Playground</a></li><li><a href="{e(SITE["youtube"])}" target="_blank" rel="noopener" data-outbound="footer">Free YouTube lessons</a></li></ul></div>
    <div class="footer-col"><h2>Courses</h2><ul>{track_links}</ul></div>
    <div class="footer-col"><h2>Optimizer Step</h2><ul><li><a href="/#instructor">Meet the instructor</a></li><li><a href="/#faq">FAQ</a></li><li><a href="/contact/">Contact</a></li><li><a href="/privacy/">Privacy policy</a></li><li><a href="/terms/">Terms</a></li><li><a href="/refund/">Refund policy</a></li><li><a href="/delivery/">Shipping and delivery</a></li></ul></div>
  </div>
  <div class="container footer-bottom"><span>© <span data-year>{date.today().year}</span> Optimizer Step. All rights reserved.</span><span>Live cohorts and project-first courses in AI and machine learning.</span></div>
</footer>"""


def signup_dialog() -> str:
    return f"""<dialog id="signupDialog" class="signup-dialog" aria-labelledby="signupDialogTitle">
  <div class="dialog-inner">
    <button class="dialog-close" type="button" data-dialog-close aria-label="Close">×</button>
    <span class="eyebrow">Course waitlist</span>
    <h2 id="signupDialogTitle">Join the waitlist.</h2>
    <p>We email you the start date and the price before your course opens. No payment now, and no obligation.</p>
    {signup_form("m")}
  </div>
</dialog>"""


def sticky_cta() -> str:
    c = COHORT
    # Short words: the bar has about 24 characters of room on a phone.
    opens, closes = (cohort_date(c[key][:10])[4:] for key in ("enrol_opens", "enrol_closes"))
    return (f'<div class="sticky-cta" data-sticky-cta hidden aria-hidden="true"><div><strong>{e(c["label"])}: from {e(cohort_date(c["sessions"][0][0])[4:])}</strong>'
            f'<span>{by_state("Opens " + opens, "Open until " + closes, "Enrolment closed")}</span></div>{cohort_cta("sticky", arrow=False, attrs=' tabindex="-1"')}</div>')


def layout(page: dict) -> str:
    path = page["path"]
    canonical = URL + path
    title = page["title"]
    description = page["description"]
    og_title = page.get("og_title", title)
    robots = '<meta name="robots" content="noindex, follow">' if page.get("noindex") else '<meta name="robots" content="index, follow, max-image-preview:large">'
    preconnect = ""
    if config_endpoint():
        preconnect = ('<link rel="preconnect" href="https://script.google.com" crossorigin>'
                      '<link rel="preconnect" href="https://script.googleusercontent.com" crossorigin>')
    scripts = [asset("js/config.js"), asset("js/site.js")] + [asset(f"js/{name}.js") for name in page.get("scripts", [])]
    script_tags = "".join(f'<script defer src="{src}"></script>' for src in scripts)
    body_attrs = page.get("body_attrs", "")
    show_marketing = page.get("marketing", True)
    return f"""<!doctype html>
<html lang="en" {enrolment_attrs()}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
{robots}
<meta name="facebook-domain-verification" content="{e(SITE["facebook_domain_verification"])}">
<link rel="canonical" href="{e(canonical)}">
<meta name="theme-color" content="#080b13">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Optimizer Step">
<meta property="og:locale" content="en_IN">
<meta property="og:title" content="{e(og_title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:url" content="{e(canonical)}">
<meta property="og:image" content="{URL}/assets/img/og-image.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Optimizer Step: learn AI and machine learning by building it">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="{e(SITE["x_handle"])}">
<meta name="twitter:title" content="{e(og_title)}">
<meta name="twitter:description" content="{e(description)}">
<meta name="twitter:image" content="{URL}/assets/img/og-image.jpg">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="192x192" href="{asset("img/icon-192.png")}">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
{page.get("head_extra", "")}
{pixel_boot()}
{preconnect}
<link rel="stylesheet" href="{asset("css/site.css")}">
{THEME_BOOT}
{ENROLMENT_BOOT}
{jsonld(page.get("schema", []))}
{script_tags}
</head>
<body{(" " + body_attrs) if body_attrs else ""}>
<a class="skip-link" href="#main">Skip to content</a>
{announcement() if show_marketing else ""}
{header(page.get("section"), page.get("header_cta"))}
<main id="main" tabindex="-1">
{page["body"]}
</main>
{footer()}
{signup_dialog()}
{sticky_cta() if show_marketing else ""}
</body>
</html>
"""


# --------------------------------------------------------------------------- pages

HERO_VISUAL = """<div class="hero-visual" data-hero-visual role="img" aria-label="A model training run: the loss falls from 0.31 to 0.0248 and accuracy reaches 97.6 percent">
  <div class="visual-top"><span class="window-dots"><i></i><i></i><i></i></span><span>model_training.py</span><span class="visual-status" data-badge>✓ CONVERGED</span></div>
  <div class="visual-code"><span class="code-line"><b>01</b> <span class="code-purple">model</span> = PolynomialRegressor(degree=<span class="code-orange">2</span>)</span><span class="code-line"><b>02</b> <span class="code-purple">model</span>.fit(X_train, y_train)</span><span class="code-line"><b>03</b> <span class="code-muted"># watch every optimizer step</span></span></div>
  <div class="chart-wrap"><div class="chart-title"><span>Training loss</span><span>epoch <span data-epoch>100</span> / 100</span></div>
    <svg viewBox="0 0 500 210" aria-hidden="true" focusable="false"><defs><linearGradient id="lossFill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#875dff" stop-opacity=".3"/><stop offset="1" stop-color="#875dff" stop-opacity="0"/></linearGradient></defs><path d="M0 35 H500 M0 85 H500 M0 135 H500 M0 185 H500" stroke="#2b3146" stroke-width="1"/><path class="loss-area" d="M12 28 C45 45 66 69 94 88 S145 132 174 145 S240 164 275 174 S355 181 390 184 S457 186 488 186 L488 205 L12 205Z" fill="url(#lossFill)"/><path class="loss-line" pathLength="1" d="M12 28 C45 45 66 69 94 88 S145 132 174 145 S240 164 275 174 S355 181 390 184 S457 186 488 186" fill="none" stroke="#a78bfa" stroke-width="3" stroke-linecap="round"/><circle class="loss-dot" cx="488" cy="186" r="5" fill="#c4b5fd"/></svg>
  </div>
  <div class="visual-bottom"><span><small>Loss</small><strong><span data-loss>0.0248</span> <span class="delta" data-delta>↓ 92%</span></strong></span><span><small>Accuracy</small><strong data-acc>97.6%</strong></span><span><small>Status</small><strong class="mint" data-status>Converged</strong></span></div>
  <div class="float-card"><span>✦</span><div><strong>Aha! moment</strong><small>Now you know why it works.</small></div></div>
</div>"""


def page_home() -> dict:
    cards = "".join(course_card(t) for t in TRACKS)
    faq_schema = {
        "@type": "FAQPage",
        "@id": URL + "/#faq",
        "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(a.format(**SITE))}} for q, a in FAQS
        ],
    }
    website = {"@type": "WebSite", "@id": URL + "/#website", "url": URL + "/", "name": SITE["name"],
               "alternateName": ["OptimizerStep", "optimizerstep.com"], "inLanguage": "en-IN", "publisher": {"@id": ORG_ID}}
    body = f"""
<section class="container hero">
  <div class="hero-copy">
    <span class="eyebrow">Live cohort · AI &amp; ML courses</span>
    <h1>Learn AI by <em>building it.</em></h1>
    <p class="hero-lead">From your first regression model to production-minded RAG: learn machine learning through code, visual experiments and projects you can explain. Start with {e(COHORT["label"])}: four live Saturdays, one deployed RAG + agent app.</p>
    <div class="hero-actions" data-hero-cta>{cohort_cta("hero")}<a class="button button-outline" href="/webinar/">Join the free webinar</a></div>
    <div class="hero-trust"><img src="{asset("img/venkatesh-96.webp")}" width="48" height="48" alt=""><p>Taught by <strong>{e(SITE["instructor"])}</strong>, creator of the <a class="text-link" href="{e(SITE["youtube"])}" target="_blank" rel="noopener" data-outbound="hero-trust">Optimizer Step YouTube channel</a>: {SITE["subscribers"]} subscribers, {SITE["videos"]} videos.</p></div>
    <ul class="hero-points"><li>Live, in Hinglish</li><li>Real projects</li><li>Refund until Session 2</li></ul>
  </div>
  {HERO_VISUAL}
</section>
<section class="proof-strip" aria-label="Optimizer Step in numbers"><div class="container proof-inner">
  <div class="proof-item"><strong>{SITE["subscribers"]}</strong><span>YouTube subscribers</span></div>
  <div class="proof-item"><strong>{SITE["videos"]}</strong><span>free videos on the channel</span></div>
  <div class="proof-item"><strong>4 tracks</strong><span>from regression to RAG</span></div>
  <div class="proof-item"><strong>{COHORT["seats"]} seats</strong><span>in {e(COHORT["label"])}, from {e(cohort_date(COHORT["sessions"][0][0])[4:])}</span></div>
</div></section>
{cohort_promo()}
{skills_section()}
<section class="section container" id="courses" aria-labelledby="courses-title">
  <div class="section-heading"><div><span class="eyebrow">The learning path</span><h2 id="courses-title">Go from “what is ML?” <em>to “I built that.”</em></h2></div><p>Four focused self-paced tracks, each ending in a project you can show and explain. They open in stages: join the waitlist to hear first.</p></div>
  <div class="course-grid">{cards}</div>
</section>
<section class="section container" id="approach" aria-labelledby="approach-title">
  <div class="section-heading"><div><span class="eyebrow">Why this works</span><h2 id="approach-title">Less passive watching. <em>More doing.</em></h2></div><p>Every concept becomes something you can run, tune, break and rebuild.</p></div>
  <ol class="method-grid">
    <li><span class="method-number">01</span><h3>See the mechanism</h3><p>Every idea starts with a visual, hands-on experiment, from loss curves to decision boundaries, so the maths makes sense.</p></li>
    <li><span class="method-number">02</span><h3>Write the code</h3><p>Build each algorithm in Python yourself, then move to the tools developers use: Scikit-learn, PyTorch and vector search.</p></li>
    <li><span class="method-number">03</span><h3>Ship a project</h3><p>Finish every track with a concrete project you can show and explain.</p></li>
  </ol>
  <div class="playground-promo">
    <div><span class="eyebrow">Try before you enrol</span><h3>Open the lab. Move the model.</h3><p>Four free experiments that run in your browser: gradient descent, decision boundaries, k-means and attention. No sign-up needed.</p><a class="button button-outline" href="/playground/">Open the ML Playground <span class="arrow" aria-hidden="true">→</span></a></div>
    <div class="promo-graphic" aria-hidden="true"><span class="orb orb-one"></span><span class="orb orb-two"></span><span class="orb orb-three"></span><span class="promo-line"></span></div>
  </div>
</section>
{pricing_teaser()}
<section class="section container" id="instructor" aria-labelledby="instructor-title">
  <div class="instructor-card">
    <figure class="instructor-photo">
      <img src="{asset("img/venkatesh-480.webp")}" width="480" height="600" alt="{e(SITE["instructor"])}, founder and instructor at Optimizer Step" loading="lazy" decoding="async">
      <figcaption><strong>{e(SITE["instructor"])}</strong>Founder and instructor, Optimizer Step</figcaption>
    </figure>
    <div class="instructor-body">
      <span class="eyebrow">Meet your instructor</span>
      <h2 id="instructor-title">Learn from the creator of the Optimizer Step channel.</h2>
      <p>{e(SITE["instructor_first"])} runs the Optimizer Step YouTube channel: {SITE["videos"]} videos that take AI and machine learning apart, from Python and the maths behind ML to backpropagation, optimizers and RAG pipelines built from scratch.</p>
      <p>Every lesson follows the same idea: understand the concept, see it visually, then build it in code. The courses take the same approach, with more depth, structure and projects.</p>
      <ul class="stat-row"><li><strong>{SITE["subscribers"]}</strong> YouTube subscribers</li><li><strong>{SITE["videos"]}</strong> videos</li><li><strong>Python · PyTorch · RAG</strong></li></ul>
      <ul class="social-row" aria-label="Follow Optimizer Step">{social_links("instructor")}</ul>
      <div class="instructor-video">{video_facade("D37cTKjtXvU", "Watch: Welcome to Optimizer Step")}</div>
    </div>
  </div>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="faq-title">
  <div class="faq-aside"><span class="eyebrow">Good to know</span><h2 id="faq-title">Questions, answered.</h2><p>Something else? Email <a class="text-link" href="mailto:{e(SITE["email"])}">{e(SITE["email"])}</a>.</p></div>
  {faq_html()}
</section>
{cta_band(COHORT["label"], "Ready to take your next <em>optimizer step?</em>", f"Four live Saturdays, one deployed app on your own documents. From {inr(COHORT['tiers'][0]['price'])}, with a full refund until Session 2 starts.", "final-band")}
"""
    return {
        "path": "/",
        "out": "index.html",
        "title": "Learn AI & Machine Learning by Building It | Optimizer Step",
        "og_title": "Learn AI by building it | Optimizer Step",
        "description": f"Hands-on AI and machine learning courses, regression to RAG. {COHORT['label']} is live from {cohort_date(COHORT['sessions'][0][0])[4:]}: ship a RAG + agent app in 4 Saturdays.",
        "body": body,
        "scripts": ["hero"],
        "schema": [org_schema(), website, person_schema(), faq_schema],
        "body_attrs": 'class="page-home"',
    }


def page_courses() -> dict:
    cards = "".join(course_card(t, "h2") for t in TRACKS)
    path = """<ol class="path-list">
  <li><small>Start here</small><strong>ML Foundations</strong><span>The core ideas, gradient descent and honest evaluation.</span></li>
  <li><small>Then</small><strong>Deep Learning &amp; Vision</strong><span>Neural networks, PyTorch and convolutional models.</span></li>
  <li><small>Or</small><strong>NLP &amp; Transformers</strong><span>Tokens, embeddings, attention and text classifiers.</span></li>
  <li><small>Finally</small><strong>Build with RAG</strong><span>Grounded LLM applications on your own documents.</span></li>
</ol>"""
    item_list = {
        "@type": "ItemList",
        "name": "Optimizer Step courses",
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "url": f'{URL}/courses/{t["slug"]}/', "name": t["title"]} for i, t in enumerate([*TRACKS, *NEW_COURSES])
        ],
    }
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("Courses", None)])}
  <p class="eyebrow" style="margin-top:28px">Live cohort and self-paced tracks</p>
  <h1>AI and machine learning courses, <em>built around projects.</em></h1>
  <p class="lead">Four tracks take you from your first regression model to retrieval-augmented generation. Each one ends in a project you can show. Want to build with a teacher right now? Join the live cohort.</p>
  <div class="hero-actions" data-hero-cta>{cohort_cta("courses-hero")}{cta("Join the waitlist", "courses-hero", cls="button button-outline", arrow=False)}</div>
</section>
{cohort_promo("cohort")}
<section class="section container" aria-labelledby="tracks-title">
  <div class="section-intro"><span class="eyebrow">Self-paced · waitlist open</span><h2 id="tracks-title">Four tracks, <em>one project each.</em></h2><p>The tracks open in stages. Join the waitlist and we email you the start date and the price before yours opens.</p></div>
  <div class="course-grid">{cards}</div>
</section>
<section class="section container" aria-labelledby="new-courses-title">
  <div class="section-intro"><span class="eyebrow">New · waitlist open</span><h2 id="new-courses-title">AI agents, Claude <em>and Antigravity.</em></h2><p>Four new courses: the AI Full Course from zero to agents, Agentic AI, and hands-on tutorials for Claude Code and Google Antigravity.</p></div>
  <div class="course-grid">{"".join(new_course_card(c) for c in NEW_COURSES)}</div>
</section>
<section class="section container" aria-labelledby="path-title">
  <div class="section-intro"><span class="eyebrow">Suggested path</span><h2 id="path-title">Not sure where to start?</h2><p>Start with ML Foundations unless you already train models. Pick Deep Learning or NLP next, then finish with RAG. Choose "Not sure yet" when you sign up and we'll help you pick, or read the <a class="text-link" href="/{GUIDE["slug"]}/">step-by-step AI and ML roadmap</a>.</p></div>
  {path}
</section>
{cta_band(COHORT["label"], "Learn it live. <em>Ship it in 4 Saturdays.</em>", "A small group, a real project on your own documents, and help right after every session.", "courses-band")}
"""
    return {
        "path": "/courses/",
        "out": "courses/index.html",
        "title": "AI & Machine Learning Courses: ML to RAG and AI Agents | Optimizer Step",
        "description": f"{len(TRACKS) + len(NEW_COURSES)} project-first AI and machine learning courses: ML Foundations, deep learning, NLP, RAG, AI agents, Claude Code and Google Antigravity.",
        "body": body,
        "section": "courses",
        "schema": [org_schema(), item_list, breadcrumb_schema([("Home", "/"), ("Courses", "/courses/")])],
    }


def track_price_text(t: dict) -> str:
    """What this track will cost. ML Foundations has no price of its own yet, so the page says who hears it first."""
    all_tracks = f'{inr(TIER_BY_ID["all"]["price"])} for <a class="text-link" href="/pricing/">All Tracks</a>'
    if t["id"] == "foundations":
        return f"Planned: included in {all_tracks}. The price on its own goes to the waitlist first"
    return f'Planned: {inr(TIER_BY_ID["track"]["price"])} for this track, or {all_tracks}'


def track_faqs(t: dict) -> list[tuple[str, str]]:
    """Questions people (and AI assistants) ask about a course, answered only from facts in content.py."""
    title = t["title"]
    if t["id"] == "foundations":
        price = (f"{title} is not on sale yet. It is included in All Tracks, planned at {inr(TIER_BY_ID['all']['price'])}. We email its price "
                 "on its own to the waitlist before it opens. See <a href=\"/pricing/\">pricing</a>.")
    else:
        price = (f"{title} is not on sale yet. The planned price is {inr(TIER_BY_ID['track']['price'])} on its own, or {inr(TIER_BY_ID['all']['price'])} "
                 "for All Tracks. These are one-time prices including all taxes. See <a href=\"/pricing/\">pricing</a>.")
    topics = "; ".join(m[0].lower() for m in t["modules"])
    return [
        (f"Who is the {title} course for?", e(t["audience"])),
        (f"What do I need to know before starting {title}?", e(t["background"])),
        (f"What will I learn in {title}?", f"Four modules: {e(topics)}."),
        (f"What will I build in {title}?", e(t["project_detail"])),
        (f"How much does {title} cost?", price),
        (f"Is {title} online?", "Yes. It is an online, project-first course from Optimizer Step, taught by "
                                f"{e(SITE['instructor'])}, creator of the Optimizer Step YouTube channel."),
        (f"Can I try {title} before it starts?", "Yes. The free lessons on this page come from the Optimizer Step YouTube channel, "
                                                  f"and the free <a href=\"/playground/{t['lab']}/\">ML Playground lab</a> runs in your browser with no sign-up."),
    ]


def page_track(t: dict) -> dict:
    lab = LAB_BY_SLUG[t["lab"]]
    faqs = track_faqs(t)
    modules = "".join(f"<li><h3>{e(title)}</h3><p>{e(text)}</p></li>" for title, text in t["modules"])
    badges = "".join(f'<li class="badge">{e(tag)}</li>' for tag in t["tags"])
    videos = "".join(video_card(v) for v in t["videos"])
    others = "".join(
        f'<a href="/courses/{o["slug"]}/"><small>{e(o["level"])}</small><strong>{e(o["title"])}</strong></a>' for o in TRACKS if o["id"] != t["id"]
    )
    course_schema = {
        "@type": "Course",
        "@id": f'{URL}/courses/{t["slug"]}/#course',
        "name": t["title"],
        "description": t["intro"],
        "url": f'{URL}/courses/{t["slug"]}/',
        "provider": {"@id": ORG_ID},
        "instructor": {"@id": PERSON_ID},
        "educationalLevel": t["level"],
        "teaches": [title for title, _ in t["modules"]],
        "about": t["tags"],
        "coursePrerequisites": t["background"],
        "audience": {"@type": "EducationalAudience", "audienceType": t["audience"]},
        "isAccessibleForFree": False,
        "hasCourseInstance": {"@type": "CourseInstance", "courseMode": "Online", "instructor": {"@id": PERSON_ID}},
        "offers": {"@type": "Offer", "category": "Paid", "url": f'{URL}/courses/{t["slug"]}/'},
    }
    faq_schema = {
        "@type": "FAQPage",
        "@id": f'{URL}/courses/{t["slug"]}/#faq',
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(html.unescape(a))}} for q, a in faqs],
    }
    crumbs = [("Home", "/"), ("Courses", "/courses/"), (t["title"], f'/courses/{t["slug"]}/')]
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("Courses", "/courses/"), (t["title"], None)])}
  <p class="eyebrow" style="margin-top:28px">{e(t["level"])} track · Waitlist open</p>
  <h1>{e(t["title"])}</h1>
  <p class="lead">{e(t["intro"])}</p>
  <ul class="badge-row" aria-label="Tools and topics">{badges}</ul>
  <div class="hero-actions" data-hero-cta>{cta("Join the waitlist", "track-hero", t["id"])}<a class="button button-outline" href="#syllabus">See the syllabus</a></div>
</section>
<section class="container" id="syllabus" aria-labelledby="syllabus-title">
  <div class="track-layout">
    <div>
      <div class="content-block">
        <h2 class="subhead" id="syllabus-title">What you'll learn</h2>
        <ol class="module-list">{modules}</ol>
        <div class="project-card"><span class="eyebrow">Your project</span><h3>{e(t["project"])}</h3><p>{e(t["project_detail"])}</p></div>
      </div>
      <div class="content-block">
        <h2 class="subhead">Start learning today on YouTube</h2>
        <p class="muted">These free lessons from the Optimizer Step YouTube channel cover ideas from this track. Watch them while your track gets ready.</p>
        <div class="video-grid">{videos}</div>
        <a class="lab-link-card" href="/playground/{lab["slug"]}/"><span class="icon" aria-hidden="true">◎</span><span><strong>Try it in the ML Playground: {e(lab["name"])}</strong><span>{e(lab["card"])}</span></span></a>
      </div>
    </div>
    <aside class="side-card" aria-label="Track details">
      <h2>Track details</h2>
      <dl>
        <div><dt>Level</dt><dd>{e(t["level"])}</dd></div>
        <div><dt>Who it's for</dt><dd>{e(t["audience"])}</dd></div>
        <div><dt>Recommended background</dt><dd>{e(t["background"])}</dd></div>
        <div><dt>Format</dt><dd>Online, project-first lessons</dd></div>
        <div><dt>Price</dt><dd>{track_price_text(t)}</dd></div>
      </dl>
      {cta("Join the waitlist", "track-sidebar", t["id"], "button button-primary button-block")}
      <p class="form-fineprint" style="margin-top:12px">Want to start now? <a href="/{COHORT["slug"]}/">{e(COHORT["label"])}</a> is live from {e(cohort_date(COHORT["sessions"][0][0])[4:])}.</p>
    </aside>
  </div>
</section>
<section class="section offer-section" id="join" aria-labelledby="join-title" style="margin-top:96px">
  <div class="container offer-grid">
    <div class="offer-copy">
      <span class="eyebrow">Waitlist</span>
      <h2 id="join-title">Hear first about <em>{e(t["title"])}.</em></h2>
      <p>It takes 30 seconds, and there is nothing to pay now.</p>
      <ul class="check-list">
        <li>The start date and the price by email, before the track opens</li>
        <li>A project you can show: {e(t["project"][0].lower() + t["project"][1:])}</li>
        <li>Free YouTube lessons and the ML Playground while you wait</li>
      </ul>
    </div>
    {waitlist_card("t", t["id"])}
  </div>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="track-faq-title">
  <div class="faq-aside"><span class="eyebrow">{e(t["title"])}</span><h2 id="track-faq-title">Questions about this track.</h2><p>New to AI? Read the <a class="text-link" href="/{GUIDE["slug"]}/">step-by-step AI and ML roadmap</a>.</p></div>
  {faq_list(faqs)}
</section>
<section class="section-tight container" aria-labelledby="other-title"><h2 class="subhead" id="other-title">Explore the other tracks</h2><div class="other-tracks">{others}</div></section>
"""
    return {
        "path": f'/courses/{t["slug"]}/',
        "out": f'courses/{t["slug"]}/index.html',
        "title": f'{t["seo_title"]} | Optimizer Step',
        "og_title": f'{t["title"]} | Optimizer Step',
        "description": t.get("seo_description") or t["intro"][:300],
        "body": body,
        "section": "courses",
        "schema": [org_schema(), person_schema(), course_schema, faq_schema, breadcrumb_schema(crumbs)],
        "body_attrs": f'data-track-page="{e(t["id"])}"',
    }


def new_course_faqs(c: dict) -> list[tuple[str, str]]:
    title = c["title"]
    topics = "; ".join(m[0].lower() for m in c["modules"])
    faqs = [
        (f"Who is {title} for?", e(c["audience"])),
        (f"What do I need before starting {title}?", e(c["background"])),
        (f"What will I learn in {title}?", f"Four modules: {e(topics)}."),
        (f"What will I build in {title}?", e(c["project_detail"])),
        (f"How much does {title} cost?", "It is not on sale yet. Join the waitlist and we email you the price and the start date before it opens."),
        (f"Is {title} online?", "Yes. It is an online, project-first course from Optimizer Step, taught by "
                                f"{e(SITE['instructor'])}, creator of the Optimizer Step YouTube channel."),
    ]
    if c.get("note"):
        faqs.append((f"Is {title} official?", e(c["note"])))
    return faqs


def page_new_course(c: dict) -> dict:
    faqs = new_course_faqs(c)
    modules = "".join(f"<li><h3>{e(title)}</h3><p>{e(text)}</p></li>" for title, text in c["modules"])
    badges = "".join(f'<li class="badge">{e(tag)}</li>' for tag in c["tags"])
    videos = "".join(video_card(v) for v in c["videos"])
    others = "".join(
        f'<a href="/courses/{o["slug"]}/"><small>{e(o["kind"])}</small><strong>{e(o["title"])}</strong></a>' for o in NEW_COURSES if o["id"] != c["id"]
    ) + "".join(f'<a href="/courses/{o["slug"]}/"><small>{e(o["level"])} track</small><strong>{e(o["title"])}</strong></a>' for o in TRACKS)
    url = f'{URL}/courses/{c["slug"]}/'
    course_schema = {
        "@type": "Course",
        "@id": f"{url}#course",
        "name": c["title"],
        "description": c["intro"],
        "url": url,
        "provider": {"@id": ORG_ID},
        "instructor": {"@id": PERSON_ID},
        "educationalLevel": c["level"],
        "teaches": [title for title, _ in c["modules"]],
        "about": c["tags"],
        "coursePrerequisites": c["background"],
        "audience": {"@type": "EducationalAudience", "audienceType": c["audience"]},
        "isAccessibleForFree": False,
        "hasCourseInstance": {"@type": "CourseInstance", "courseMode": "Online", "instructor": {"@id": PERSON_ID}},
        "offers": {"@type": "Offer", "category": "Paid", "url": url},
    }
    faq_schema = {
        "@type": "FAQPage",
        "@id": f"{url}#faq",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(html.unescape(a))}} for q, a in faqs],
    }
    crumbs = [("Home", "/"), ("Courses", "/courses/"), (c["title"], f'/courses/{c["slug"]}/')]
    note = f'<p class="form-fineprint" style="margin-top:12px">{e(c["note"])}</p>' if c.get("note") else ""
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("Courses", "/courses/"), (c["title"], None)])}
  <p class="eyebrow" style="margin-top:28px">{e(c["level"])} {e(c["kind"].lower())} · Waitlist open</p>
  <h1>{e(c["title"])}</h1>
  <p class="lead">{e(c["intro"])}</p>
  <ul class="badge-row" aria-label="Tools and topics">{badges}</ul>
  <div class="hero-actions" data-hero-cta>{cta("Join the waitlist", "new-course-hero")}<a class="button button-outline" href="#syllabus">See the syllabus</a></div>
</section>
<section class="container" id="syllabus" aria-labelledby="syllabus-title">
  <div class="track-layout">
    <div>
      <div class="content-block">
        <h2 class="subhead" id="syllabus-title">What you'll learn</h2>
        <ol class="module-list">{modules}</ol>
        <div class="project-card"><span class="eyebrow">Your project</span><h3>{e(c["project"])}</h3><p>{e(c["project_detail"])}</p></div>
      </div>
      <div class="content-block">
        <h2 class="subhead">Start learning today on YouTube</h2>
        <p class="muted">Free lessons from the Optimizer Step YouTube channel to start with while the course gets ready.</p>
        <div class="video-grid">{videos}</div>
      </div>
    </div>
    <aside class="side-card" aria-label="Course details">
      <h2>Course details</h2>
      <dl>
        <div><dt>Level</dt><dd>{e(c["level"])}</dd></div>
        <div><dt>Who it's for</dt><dd>{e(c["audience"])}</dd></div>
        <div><dt>Before you start</dt><dd>{e(c["background"])}</dd></div>
        <div><dt>Format</dt><dd>Online, project-first lessons</dd></div>
        <div><dt>Price</dt><dd>Not on sale yet. The waitlist gets the price before it opens</dd></div>
      </dl>
      {cta("Join the waitlist", "new-course-sidebar", None, "button button-primary button-block")}
      {note}
    </aside>
  </div>
</section>
<section class="section offer-section" id="join" aria-labelledby="join-title" style="margin-top:96px">
  <div class="container offer-grid">
    <div class="offer-copy">
      <span class="eyebrow">Waitlist</span>
      <h2 id="join-title">Hear first about <em>{e(c["title"])}.</em></h2>
      <p>It takes 30 seconds, and there is nothing to pay now.</p>
      <ul class="check-list">
        <li>The start date and the price by email, before the course opens</li>
        <li>A project you can show: {e(c["project"][0].lower() + c["project"][1:])}</li>
        <li>Free YouTube lessons while you wait</li>
      </ul>
    </div>
    {waitlist_card("n")}
  </div>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="course-faq-title">
  <div class="faq-aside"><span class="eyebrow">{e(c["title"])}</span><h2 id="course-faq-title">Questions about this course.</h2><p>New to AI? Read the <a class="text-link" href="/{GUIDE["slug"]}/">step-by-step AI and ML roadmap</a>.</p></div>
  {faq_list(faqs)}
</section>
<section class="section-tight container" aria-labelledby="other-title"><h2 class="subhead" id="other-title">Explore more courses</h2><div class="other-tracks">{others}</div></section>
"""
    return {
        "path": f'/courses/{c["slug"]}/',
        "out": f'courses/{c["slug"]}/index.html',
        "title": f'{c["seo_title"]} | Optimizer Step',
        "og_title": f'{c["title"]} | Optimizer Step',
        "description": c.get("seo_description") or c["intro"][:300],
        "body": body,
        "section": "courses",
        "schema": [org_schema(), person_schema(), course_schema, faq_schema, breadcrumb_schema(crumbs)],
    }


def new_course_card(c: dict) -> str:
    tags = "".join(f"<li>{e(tag)}</li>" for tag in c["tags"][:4])
    return f"""<article class="course-card">
  <div class="course-top"><span class="course-icon" aria-hidden="true">{c["icon"]}</span><span class="course-level">{e(c["kind"])}</span></div>
  <h2><a href="/courses/{c["slug"]}/">{e(c["title"])}</a></h2>
  <p>{e(c["tagline"])}</p>
  <ul class="tag-row" aria-label="Tools and topics">{tags}</ul>
  <p class="course-project"><strong>You'll build:</strong> {e(c["project"])}</p>
  <div class="course-actions">{cta("Join the waitlist", "new-course-card", None, "button button-outline", arrow=False)}<a class="text-link" href="/courses/{c["slug"]}/">Syllabus<span class="visually-hidden"> for {e(c["title"])}</span> <span aria-hidden="true">→</span></a></div>
</article>"""


def page_playground() -> dict:
    cards = "".join(
        f'<a class="lab-card" href="/playground/{lab["slug"]}/"><span class="eyebrow no-line">Lab {lab["number"]} · {e(lab["chip"].title())}</span>'
        f'<h2>{e(lab["name"][0].upper() + lab["name"][1:])}</h2><p>{e(lab["card"])}</p><span class="text-link">Open the lab <span aria-hidden="true">→</span></span></a>'
        for lab in LABS
    )
    item_list = {
        "@type": "ItemList",
        "name": "ML Playground labs",
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "url": f'{URL}/playground/{lab["slug"]}/', "name": lab["name"]} for i, lab in enumerate(LABS)
        ],
    }
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("ML Playground", None)])}
  <p class="eyebrow" style="margin-top:28px">The ML Playground · Free</p>
  <h1>Machine learning, <em>in your hands.</em></h1>
  <p class="lead">Change a parameter. Move a point. Watch the model respond. Four free labs that run entirely in your browser: no sign-up, no setup, no API keys.</p>
  <p class="playground-badge">100% in your browser<span>Works on your phone too.</span></p>
</section>
<section class="container" aria-label="Labs"><div class="lab-cards">{cards}</div></section>
{cta_band("Go deeper", "Understand the maths <em>behind every lab.</em>", "The courses turn these experiments into real code. In the live cohort you ship an LLM app on your own documents in 4 Saturdays.", "playground-band")}
"""
    return {
        "path": "/playground/",
        "out": "playground/index.html",
        "title": "ML Playground: Free Machine Learning Visualizers | Optimizer Step",
        "description": "Free, interactive machine learning labs in your browser: gradient descent, decision boundaries, k-means clustering and transformer attention. No sign-up needed.",
        "body": body,
        "section": "playground",
        "schema": [org_schema(), item_list, breadcrumb_schema([("Home", "/"), ("ML Playground", "/playground/")])],
    }


def page_lab(lab: dict) -> dict:
    track = TRACK_BY_ID[lab["track"]]
    nav = "".join(
        f'<a href="/playground/{other["slug"]}/"{" aria-current=\"page\"" if other is lab else ""}>{e(other["nav"])}</a>' for other in LABS
    )
    videos = "".join(video_card(v) for v in lab["videos"])
    schema = {
        "@type": "LearningResource",
        "name": lab["name"][0].upper() + lab["name"][1:],
        "description": lab["description"],
        "url": f'{URL}/playground/{lab["slug"]}/',
        "learningResourceType": "Interactive simulation",
        "isAccessibleForFree": True,
        "provider": {"@id": ORG_ID},
    }
    crumbs = [("Home", "/"), ("ML Playground", "/playground/"), (lab["nav"], f'/playground/{lab["slug"]}/')]
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("ML Playground", "/playground/"), (lab["nav"], None)])}
  <p class="eyebrow" style="margin-top:28px">ML Playground · Lab {lab["number"]}</p>
  <h1>{lab["h1"]}</h1>
  <p class="lead">{e(lab["lead"])}</p>
</section>
<section class="container" aria-label="Interactive lab" data-hero-cta>
  <nav class="lab-nav" aria-label="Playground labs">{nav}</nav>
  {LAB_PANELS[lab["id"]]}
</section>
<section class="section container explainer" aria-label="How it works">
  <div class="prose">{LAB_EXPLAINERS[lab["id"]]}</div>
  <aside class="side-card" aria-label="Related lessons">
    <h2>Watch the lesson</h2>
    <div class="video-grid">{videos}</div>
  </aside>
</section>
{lab_faq_section(lab)}
{cta_band("Go deeper", "From a lab in your browser <em>to an app you ship.</em>", f"In the live cohort you build a RAG + agent app on your own documents in 4 Saturdays. New to the ideas in this lab? They are part of the {e(track['title'])} track.", "lab-band", f'<a class="text-link" href="/courses/{track["slug"]}/">See the {e(track["title"])} syllabus</a>')}
"""
    return {
        "path": f'/playground/{lab["slug"]}/',
        "out": f'playground/{lab["slug"]}/index.html',
        "title": f'{lab["title"]} | Optimizer Step',
        "description": lab["description"],
        "body": body,
        "section": "playground",
        "scripts": ["playground"],
        "schema": [org_schema(), schema, *faq_schema(LAB_FAQS.get(lab["id"], []), f'{URL}/playground/{lab["slug"]}/'), breadcrumb_schema(crumbs)],
        "body_attrs": f'data-lab="{e(lab["id"])}"',
    }


def faq_schema(items: list[tuple[str, str]], url: str) -> list[dict]:
    if not items:
        return []
    return [{
        "@type": "FAQPage",
        "@id": url + "#faq",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": html.unescape(strip_tags(a))}} for q, a in items],
    }]


def lab_faq_section(lab: dict) -> str:
    items = LAB_FAQS.get(lab["id"], [])
    if not items:
        return ""
    return f"""<section class="section container faq-section" id="faq" aria-labelledby="lab-faq-title">
  <div class="faq-aside"><span class="eyebrow">{e(lab["nav"])}</span><h2 id="lab-faq-title">Common questions.</h2><p>Try each answer in the lab above.</p></div>
  {faq_list(items)}
</section>"""


def faq_list(items: list[tuple[str, str]]) -> str:
    rows = "".join(f"<details><summary>{e(q)}</summary><div><p>{a}</p></div></details>" for q, a in items)
    return f'<div class="faq-list">{rows}</div>'


def page_pricing() -> dict:
    t0, t1 = COHORT["tiers"]
    upgrade = inr(founding_pro_upgrade())
    pro_step = inr(TIER_BY_ID["pro"]["price"] - TIER_BY_ID["all"]["price"])
    cards = "".join(tier_card(t) for t in PRICE_TIERS)
    cohort_cards = "".join(cohort_tier_card(t, f'/{COHORT["slug"]}/') for t in COHORT["tiers"])
    faqs = [
        ("What can I buy today?", f"{e(COHORT['label'])}, the live cohort: {inr(t0['price'])}, or {inr(t1['price'])} with code review. "
                                  f"Enrolment runs from {SITE['enrol_opens']} to {SITE['enrol_closes']}. The self-paced plans are not on sale yet."),
        ("When can I buy a self-paced plan?", "The plans open with the tracks, which open in stages. Join the waitlist and we email you the start date and the price first."),
        ("What will ML Foundations cost?", f"It is included in All Tracks and Pro. If you only want ML Foundations, join its waitlist: we email its price before it opens."),
        ("Do the prices include taxes?", "Yes. The price you see is the price you pay, including all taxes. Nothing is added at checkout."),
        ("Is it a subscription?", "No. Every tier is a one-time payment, and nothing renews automatically."),
        ("Can I upgrade later?", "Yes, between the self-paced plans, at any time. Everything you have already paid counts towards the higher tier, so you only pay the difference."),
        ("I have a free founding seat. What do I get?", f"You keep everything: All Tracks free, a Pro upgrade for {upgrade} instead of {pro_step}, and {FOUNDING_DISCOUNT}% off the live cohort and any future paid track. "
                                                       f"Free founding seats closed in {SITE['founding_closed']}, so new students can't claim one."),
        ("How do the Pro live sessions work?", f"Pro includes a live Q&amp;A session every month for {PRO_LIVE_MONTHS} months from the date you buy it, plus written feedback on each of your track projects."),
        ("What about refunds?", 'Self-paced plans: a full refund within 7 days of paying. Live cohorts: a full refund until Session 2 starts. Details in the <a href="/refund/">refund policy</a>.'),
    ]
    faq_schema = {
        "@type": "FAQPage",
        "@id": URL + "/pricing/#faq",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(html.unescape(a))}} for q, a in faqs],
    }
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("Pricing", None)])}
  <p class="eyebrow" style="margin-top:28px">Pricing</p>
  <h1>One payment. <em>All taxes included.</em></h1>
  <p class="lead">Learn live in {e(COHORT["label"])} from {inr(t0["price"])}, or join the waitlist for the self-paced tracks. No subscriptions, and nothing renews.</p>
</section>
<section class="container" id="cohort" aria-labelledby="cohort-title">
  <div class="section-intro"><span class="eyebrow">Live cohort · {COHORT["seats"]} seats</span><h2 id="cohort-title">{e(COHORT["name"])}</h2><p>{e(COHORT["promise"])} <strong>{enrolment_line()}.</strong></p></div>
  <div class="tier-grid cohort-tiers">{cohort_cards}</div>
</section>
<section class="section container" aria-labelledby="plans-title">
  <div class="section-intro"><span class="eyebrow">Self-paced · waitlist open</span><h2 id="plans-title">Plans for learning at your own pace</h2><p>These plans are not on sale yet. They open with the tracks, in stages.</p></div>
  <div class="tier-grid self-paced-tiers">{cards}</div>
  <p class="tier-footnote">Planned prices in Indian rupees, including all taxes. The waitlist hears first when a plan opens.</p>
</section>
<section class="section container" aria-labelledby="path-title">
  <div class="section-heading"><div><span class="eyebrow">How upgrading works</span><h2 id="path-title">Every step is small. <em>You only pay the difference.</em></h2></div><p>Start with one track. Whatever you have paid counts towards the next tier, so moving up costs only what the new tier adds.</p></div>
  {ladder_steps()}
</section>
<section class="section-tight container" aria-labelledby="compare-title">
  <h2 class="subhead" id="compare-title">Compare the plans</h2>
  {tier_table()}
</section>
<section class="section container faq-section" id="faq" aria-labelledby="pricing-faq-title">
  <div class="faq-aside"><span class="eyebrow">Pricing questions</span><h2 id="pricing-faq-title">Good to know.</h2><p>Anything else? Email <a class="text-link" href="mailto:{e(SITE["email"])}">{e(SITE["email"])}</a>.</p></div>
  {faq_list(faqs)}
</section>
{cta_band(COHORT["label"], "Four Saturdays. <em>One deployed app.</em>", "Come to Session 1 and then decide: you can get a full refund until Session 2 starts.", "pricing-band")}
"""
    p = {key: tier["price"] for key, tier in TIER_BY_ID.items()}
    return {
        "path": "/pricing/",
        "out": "pricing/index.html",
        "title": f"Pricing: Live AI Cohort from {inr(t0['price'])} | Optimizer Step",
        "og_title": "One payment, all taxes included | Optimizer Step pricing",
        "description": (f"Live cohort: {inr(t0['price'])}, or {inr(t1['price'])} with code review. Self-paced tracks planned from {inr(p['track'])}, "
                        f"All Tracks {inr(p['all'])}, Pro {inr(p['pro'])}. One payment, all taxes included."),
        "body": body,
        "section": "pricing",
        "schema": [org_schema(), faq_schema, breadcrumb_schema([("Home", "/"), ("Pricing", "/pricing/")])],
    }


def page_privacy() -> dict:
    email = e(SITE["email"])
    body = f"""
<article class="legal narrow">
  {breadcrumbs([("Home", "/"), ("Privacy policy", None)])}
  <h1>Privacy policy</h1>
  <p class="updated">Last updated: {e(SITE["policy_updated"])}</p>
  <p>This policy explains what personal data Optimizer Step ("we", "us") collects on www.optimizerstep.com, why we collect it and what you can do about it. We collect as little as we can and we never sell your data.</p>

  <h2>Who is responsible</h2>
  <p>Optimizer Step, run by {e(SITE["instructor"])}, is responsible for your data. For any privacy question or request, email <a href="mailto:{email}">{email}</a>.</p>

  <h2>What we collect</h2>
  <table>
    <thead><tr><th>When</th><th>What</th></tr></thead>
    <tbody>
      <tr><td>You join a course waitlist, or claimed a founding seat before they closed</td><td>Your name, email address, chosen track and experience level, the page you signed up on and whether you used a phone or a computer.</td></tr>
      <tr><td>You register for a free webinar</td><td>Your name, email address and experience level, the topic you'd like covered if you write one, your WhatsApp number if you tick "Also remind me on WhatsApp", which webinar you registered for, the page you registered on and whether you used a phone or a computer.</td></tr>
      <tr><td>You take a webinar's live quiz</td><td>The email you registered with, your answers, your score, when you submitted and how long the questions were open on your screen. When you submit, we make a certificate of participation with your registered name, the webinar's title and date, and a certificate ID.</td></tr>
      <tr><td>You pay for a course</td><td>Your name, email address and mobile number, the course and seat you chose, the price, the payment gateway's order and payment IDs, how you paid (such as UPI or card, never the card or account details), when you paid, the page you paid on and whether you used a phone or a computer. Razorpay or Cashfree, whichever you pick, handles the payment itself: your card number, UPI ID and bank details go to them, never to us.</td></tr>
      <tr><td>You arrive from an ad, email or another website</td><td>The campaign details in the link (such as utm_source, utm_campaign, or an ad click ID like gclid or fbclid), the website that sent you and the first page you saw. We attach these to your signup so we know which channels bring students.</td></tr>
      <tr><td>You use the site</td><td>The Meta Pixel and Google Analytics (see "Advertising and analytics tools" below) record the pages you view, actions such as opening the signup form or signing up, how you arrived (such as an ad, a search or a link), and device and browser details.</td></tr>
      <tr><td>You email us</td><td>Your email address and whatever you choose to write.</td></tr>
    </tbody>
  </table>
  <p>The ML Playground runs entirely in your browser. Nothing you type or draw in the labs is sent to us.</p>

  <h2>Why we use it</h2>
  <ul>
    <li>To keep your waitlist place or founding seat and send your confirmation.</li>
    <li>To run the free webinars you register for: the confirmation, the live link, reminders, the notebook afterwards, the quiz results, certificates and prizes.</li>
    <li>To send you webinar reminders on WhatsApp, only if you ticked that box. We use your number for nothing else.</li>
    <li>When you pay for a course: to take the payment, deliver the course (the joining links, the sessions and recordings), send your receipt, handle refunds and keep the accounts the law requires.</li>
    <li>To email you about the courses: start dates, access details and course updates.</li>
    <li>To understand which channels and ads bring students, and to improve the site.</li>
  </ul>
  <p>We process your signup and registration details because you ask us for a waitlist or webinar place and agree to these uses when you sign up. You can withdraw that consent at any time (see "Your rights"). We process payment details to complete the purchase you ask for, and we keep payment records because Indian tax and accounting law requires it.</p>

  <h2>Where it is stored and who can see it</h2>
  <p>Signups, webinar registrations and course payments are stored in Google Sheets in our Google Workspace account, and confirmation emails are sent through Google (Gmail). Payments go through Razorpay (Razorpay Software Private Limited) or Cashfree (Cashfree Payments India Private Limited), whichever you pick at checkout; each processes them under its own terms and privacy policy. If you ask for WhatsApp reminders, we send them from our WhatsApp Business account, run by Meta. The webinars are streamed on YouTube, so anything you write in the live chat follows YouTube's own terms and privacy policy. Only Optimizer Step can see your details. We share data only with the service providers that run these tools for us, or when the law requires it.</p>
  <p>Two exceptions come from the quiz. Your certificate page shows your name, the webinar and its date to anyone who has its link; the link carries a random certificate ID, so nobody can find it without you sharing it. If you are in the quiz's top 3, we say your first name on the live stream, never your email.</p>
  <h2>Advertising and analytics tools</h2>
  <p>We use the <strong>Meta Pixel</strong> (Meta Platforms, which runs Instagram and Facebook) to measure our Instagram and Facebook ads and show them to people likely to be interested. It receives the pages you view and actions such as signing up or registering for a webinar, together with your browser and device details. When you sign up or register, it also receives a scrambled (hashed) copy of your email address and name, so Meta can match the signup to its ads without us sending the plain details. When you pay for a course, it receives the course and the amount, with a scrambled (hashed) copy of your email address and phone number. Meta processes this data under its own privacy policy. You can limit ad tracking in your Meta ad preferences and in your browser's privacy settings.</p>
  <p>We use <strong>Google Analytics</strong> (Google) to count how many people visit the site and which pages they read, so we can improve it. It receives the pages you view, how you arrived (such as a search, an ad or a link), your approximate location (city or country), your device and browser, and actions such as opening the signup form, signing up, registering for a webinar or paying for a course (the course, the amount and a payment reference). We never send it your name, email address or phone number, and Google Analytics does not store your IP address. We have switched off Google's optional settings that would share this data for Google's own products, benchmarking or ad personalisation. Google keeps the details of each visit for 2 months and the data linked to your browser's Analytics cookie for up to 14 months; reports of overall totals are kept longer. Google processes this data under its own privacy policy, and you can opt out with Google's <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener">Analytics opt-out browser add-on</a>.</p>
  <p>Google Ads and Microsoft Clarity are not switched on. If we add them, we will list them here first.</p>

  <h2>Cookies and local storage</h2>
  <p>The site stores a few small items in your browser: your light/dark theme choice, the campaign that brought you (for up to 90 days) and, after you sign up, register or pay, your first name and your seat number, webinar or course so the site can recognise you. After you take a quiz, it keeps your score and certificate ID so the quiz page can show them again. The Meta Pixel sets its own cookie (_fbp) to recognise your browser between visits, and Google Analytics sets its cookies (_ga and _ga_S37Q4VM880) to tell new visitors from returning ones; they last up to 2 years. When you open the payment window, Razorpay or Cashfree sets its own cookies to run the payment and prevent fraud. You can clear or block all of this at any time in your browser settings.</p>

  <h2>How long we keep it</h2>
  <p>We keep your signup details while you are on a waitlist or have a seat, and while the courses you signed up for are running. We keep webinar registrations for up to 12 months after the webinar, so we can tell you about later webinars and courses. WhatsApp numbers are deleted within 30 days after the webinar. Quiz answers are kept for up to 12 months after the webinar too, while the details your certificate shows (your name, the webinar and the certificate ID) are kept so its link keeps working. We delete any of it sooner if you ask, and that switches the certificate link off. Payment records (who paid, for what, how much and when) are the exception: Indian tax and accounting law makes us keep them for up to 8 years, so we keep them that long and use them for nothing else.</p>

  <h2>Your rights</h2>
  <p>Under India's Digital Personal Data Protection Act, 2023, you can ask us to:</p>
  <ul>
    <li>tell you what personal data we hold about you and how we use it;</li>
    <li>correct or update it;</li>
    <li>delete it, or stop emailing you (withdraw consent);</li>
    <li>handle a complaint about how we use your data.</li>
  </ul>
  <p>Email <a href="mailto:{email}">{email}</a> from the address you signed up with. Every email we send also lets you reply to unsubscribe.</p>

  <h2>Children</h2>
  <p>If you are under 18, please ask a parent or guardian before you sign up. They can contact us at any time to review or delete your details.</p>

  <h2>Changes</h2>
  <p>If we change how we use your data, we will update this page and the date at the top. For important changes, we will also email the students affected.</p>
</article>
"""
    return {
        "path": "/privacy/",
        "out": "privacy/index.html",
        "title": "Privacy Policy | Optimizer Step",
        "description": "How Optimizer Step collects, uses and protects your personal data, and how to access, correct or delete it.",
        "body": body,
        "marketing": False,
        "schema": [breadcrumb_schema([("Home", "/"), ("Privacy policy", "/privacy/")])],
    }


def page_terms() -> dict:
    email = e(SITE["email"])
    closed = e(SITE["founding_closed"])
    body = f"""
<article class="legal narrow">
  {breadcrumbs([("Home", "/"), ("Terms", None)])}
  <h1>Terms of use</h1>
  <p class="updated">Last updated: {e(SITE["policy_updated"])}</p>
  <p>These terms cover your use of www.optimizerstep.com, our course waitlists, our free webinars, our paid courses and the free founding seats claimed before they closed. By using the site, joining a waitlist, registering for a webinar or paying for a course, you agree to them.</p>

  <h2>Course waitlists</h2>
  <ul>
    <li>Joining a waitlist costs nothing and commits you to nothing. We email you the start date and the price before the course opens, and you decide then.</li>
    <li>A waitlist place is not a seat and does not guarantee one.</li>
    <li>We may remove signups made with fake details, automated signups or multiple addresses for one person.</li>
  </ul>

  <h2 id="founding">Free founding seats (closed)</h2>
  <ul>
    <li>Free founding seats closed in {closed}. New signups join the waitlist.</li>
    <li>If we confirmed a founding seat for you by email, you keep it. It gives you free access to all of the launch tracks: ML Foundations, Deep Learning &amp; Vision, NLP &amp; Transformers and Build with RAG.</li>
    <li>If you claimed your free seat from the page of another course (AI Full Course, Agentic AI, Claude &amp; Claude Code or Google Antigravity), that course stays free for you too.</li>
    <li>You never pay for a founding seat. Seats are personal and cannot be sold or transferred.</li>
    <li>We may cancel seats claimed with fake details, automated signups or multiple addresses for one person.</li>
  </ul>

  <h2>Free webinars</h2>
  <ul>
    <li>Webinars are free and need no payment details. The live link is for registered students; please don't share it in bulk.</li>
    <li>Webinars stream publicly on the Optimizer Step YouTube channel and the replay stays there. Your name and messages in the YouTube live chat may appear in the stream and the replay.</li>
    <li>We may move or cancel a webinar. If we do, we will email everyone registered.</li>
    <li>A certificate of participation goes to people who submit the live quiz with the email they registered with.</li>
    <li>Quiz prizes: when a webinar page offers a prize, the top 3 quiz scores win it. Ties go to the earliest correct submission. One prize per person, and one entry per person and email address. Prizes are personal, can't be transferred or exchanged for cash, and Pro prizes start when the tracks open. We announce winners live and email them within 2 days. We may disqualify entries made with fake details, several addresses or outside help during the quiz.</li>
  </ul>

  <h2>Course availability</h2>
  <p>The tracks open in stages. We will email you the start date for your track before it opens. Course content, schedules and formats may change as the platform grows. If we ever cannot deliver a launch track, we will tell the students who have a seat in it by email.</p>

  <h2 id="cohorts">Live cohorts</h2>
  <ul>
    <li>A live cohort is a paid course taught live online to a small group. Its <a href="/{COHORT["slug"]}/">course page</a> shows the dates, times, price, number of seats and what each seat includes, and those make up your seat.</li>
    <li>Prices are in Indian rupees and include all taxes. You pay once, through Razorpay or Cashfree, and nothing renews.</li>
    <li>Students who have a <a href="#founding">founding seat</a> pay {FOUNDING_DISCOUNT}% less when they pay with the email address they signed up with.</li>
    <li>A cohort runs only if its minimum number of students enrol (shown on its page). If not, we move it to the next dates and you choose: the new dates or a full refund.</li>
    <li>If a session has to be missed, the cohort moves by a week and we email everyone enrolled.</li>
    <li>Sessions are recorded for the people enrolled in that cohort. Please don't share the recordings, the meeting links or the course material outside it.</li>
    <li>A seat is for one person. The code review seat includes the reviews and the call described on the course page, during the cohort.</li>
    <li>We don't promise jobs, placements or salaries.</li>
    <li>Optimizer Step is independent and not affiliated with OpenAI, Anthropic, Google or the makers of the other tools we teach.</li>
    <li>Refunds follow our <a href="/refund/">refund policy</a>: for a cohort, a full refund until Session 2 starts. How the course reaches you is in the <a href="/delivery/">shipping and delivery policy</a>.</li>
  </ul>

  <h2>Plans and payments</h2>
  <ul>
    <li>The self-paced plans are not on sale yet. Single Track ({e(SITE["price_track"])}), All Tracks ({e(SITE["price_all"])}) and Pro ({e(SITE["price_pro"])}) open with the tracks. These are planned prices in Indian rupees and include all taxes.</li>
    <li>Every plan and every cohort seat is a one-time payment. Nothing renews automatically.</li>
    <li>Payments are processed by Razorpay or Cashfree. We never see or store your card, UPI or bank details.</li>
    <li>You can upgrade at any time: what you have already paid counts towards the higher plan, so you pay only the difference.</li>
    <li>Students who have a founding seat get All Tracks free, can upgrade to Pro for {inr(founding_pro_upgrade())} and get {FOUNDING_DISCOUNT}% off any future paid track.</li>
    <li>Pro includes a live Q&amp;A session every month for {PRO_LIVE_MONTHS} months from the date of purchase, and written feedback on each of the student's track projects.</li>
    <li>Paid plans include a certificate for each track a student completes, including its project.</li>
    <li>Founding seats are free, so there is nothing to refund. Refunds for paid plans and live cohorts follow our <a href="/refund/">refund policy</a>.</li>
  </ul>

  <h2>Using the site and the ML Playground</h2>
  <p>The site and the ML Playground are provided for learning. The labs are simplified teaching models and are provided as they are, without any guarantee of accuracy. Please don't try to disrupt the site, scrape it in bulk or submit automated signups.</p>

  <h2>Content</h2>
  <p>The course material, videos, text and design on this site belong to Optimizer Step. You may share links to them, but please don't republish them without permission.</p>

  <h2>Liability</h2>
  <p>To the extent the law allows, Optimizer Step is not liable for indirect losses arising from your use of the site or its free lessons.</p>

  <h2>Governing law</h2>
  <p>These terms are governed by the laws of India.</p>

  <h2>Contact</h2>
  <p>Questions about these terms? Email <a href="mailto:{email}">{email}</a>. See also our <a href="/privacy/">privacy policy</a>.</p>
</article>
"""
    return {
        "path": "/terms/",
        "out": "terms/index.html",
        "title": "Terms of Use | Optimizer Step",
        "description": "The terms for using Optimizer Step: course waitlists, free webinars, paid live cohorts and payments.",
        "body": body,
        "marketing": False,
        "schema": [breadcrumb_schema([("Home", "/"), ("Terms", "/terms/")])],
    }


def page_refund() -> dict:
    email = e(SITE["email"])
    body = f"""
<article class="legal narrow">
  {breadcrumbs([("Home", "/"), ("Refund policy", None)])}
  <h1>Refund policy</h1>
  <p class="updated">Last updated: {e(SITE["policy_updated"])}</p>
  <p>This policy covers every payment made to Optimizer Step on www.optimizerstep.com. Prices are in Indian rupees and include all taxes.</p>

  <h2>Free webinars, waitlists and founding seats</h2>
  <p>Webinars, waitlists and the free founding seats claimed before they closed cost nothing, so there is nothing to refund.</p>

  <h2>Live cohorts</h2>
  <ul>
    <li>You get a full refund if you ask before Session 2 of your cohort starts. You can attend Session 1 first and then decide.</li>
    <li>After Session 2 starts, the cohort is not refundable.</li>
    <li>If we cancel a cohort or move it to new dates, you can choose a full refund or a seat in the new dates.</li>
    <li>If a session has to move, we tell everyone by email and the recording stays available to you.</li>
  </ul>

  <h2>Self-paced plans</h2>
  <p>You get a full refund if you ask within 7 days of paying. After 7 days, self-paced plans are not refundable. An upgrade counts as a new payment for this rule.</p>

  <h2>How to ask</h2>
  <p>Email <a href="mailto:{email}">{email}</a> from the address you paid with, with the payment ID from your receipt. We reply within 2 working days. Approved refunds go back to the original payment method within 5&ndash;7 working days; your bank or UPI app may take a few days more to show it.</p>

  <h2>Contact</h2>
  <p>See the <a href="/contact/">contact page</a>, our <a href="/terms/">terms</a> and the <a href="/privacy/">privacy policy</a>.</p>
</article>
"""
    return {
        "path": "/refund/",
        "out": "refund/index.html",
        "title": "Refund Policy | Optimizer Step",
        "description": "How refunds work for Optimizer Step live cohorts and self-paced plans.",
        "body": body,
        "marketing": False,
        "schema": [breadcrumb_schema([("Home", "/"), ("Refund policy", "/refund/")])],
    }


def page_contact() -> dict:
    email = e(SITE["email"])
    body = f"""
<article class="legal narrow">
  {breadcrumbs([("Home", "/"), ("Contact", None)])}
  <h1>Contact us</h1>
  <p>Optimizer Step is run by {e(SITE["instructor"])} in India. It teaches AI and machine learning in Hinglish through free YouTube lessons, free webinars, live cohorts and self-paced courses.</p>

  <h2>Email</h2>
  <p><a href="mailto:{email}">{email}</a>. We reply within 2 working days (Monday to Friday, 10:00&ndash;18:00 IST).</p>
{contact_phone_address()}

  <h2>What to include</h2>
  <ul>
    <li>Payments and refunds: the email you paid with and the payment ID from your receipt. The rules are in the <a href="/refund/">refund policy</a>.</li>
    <li>Course or webinar questions: the course or webinar name.</li>
    <li>Data requests: see the <a href="/privacy/">privacy policy</a>.</li>
  </ul>

  <h2>Elsewhere</h2>
  <p><a href="{e(SITE["youtube"])}" target="_blank" rel="noopener">YouTube: Optimizer Step</a>. See also our <a href="/terms/">terms</a>.</p>
</article>
"""
    return {
        "path": "/contact/",
        "out": "contact/index.html",
        "title": "Contact | Optimizer Step",
        "description": "How to reach Optimizer Step about courses, payments, refunds and data requests.",
        "body": body,
        "marketing": False,
        "schema": [breadcrumb_schema([("Home", "/"), ("Contact", "/contact/")])],
    }


def contact_phone_address() -> str:
    parts = []
    phone = SITE.get("phone", "").strip()
    if phone:
        digits = re.sub(r"\D", "", phone)
        parts.append(f'  <h2>Phone</h2>\n  <p><a href="tel:+{digits}">{e(phone)}</a> (Monday to Friday, 10:00&ndash;18:00 IST).</p>')
    address = SITE.get("address", "").strip()
    if address:
        parts.append(f'  <h2>Address</h2>\n  <p>{e(address)}</p>')
    return "\n".join(parts)


def page_delivery() -> dict:
    email = e(SITE["email"])
    c = COHORT
    body = f"""
<article class="legal narrow">
  {breadcrumbs([("Home", "/"), ("Shipping and delivery", None)])}
  <h1>Shipping and delivery policy</h1>
  <p class="updated">Last updated: {e(SITE["policy_updated"])}</p>
  <p>Optimizer Step sells online courses only. Nothing is shipped to you by post or courier, and there are no delivery charges.</p>

  <h2>Live cohorts</h2>
  <ul>
    <li>A live cohort is taught live on Google Meet on the dates shown on its <a href="/{c["slug"]}/">course page</a>. Every session is recorded and shared with the cohort, with a GitHub repo for each session.</li>
    <li>After you pay, your confirmation email arrives within 30 minutes, from {email}. The payment gateway may email its own receipt as well. Check your spam folder if you can't find them.</li>
    <li>The Meet link and the setup steps come by email before Session 1.</li>
    <li>If a cohort or a session moves, we email everyone enrolled. See the <a href="/refund/">refund policy</a> for your choices when that happens.</li>
  </ul>

  <h2>Self-paced plans</h2>
  <p>Self-paced plans are not on sale yet. When they are, access goes to the email you paid with as soon as the track opens.</p>

  <h2>If something hasn't arrived</h2>
  <p>Email <a href="mailto:{email}">{email}</a> from the address you paid with, with the payment ID from your receipt. We reply within 2 working days. See also the <a href="/contact/">contact page</a> and our <a href="/terms/">terms</a>.</p>
</article>
"""
    return {
        "path": "/delivery/",
        "out": "delivery/index.html",
        "title": "Shipping and Delivery Policy | Optimizer Step",
        "description": "How Optimizer Step delivers its online courses and live cohorts after you pay. Nothing is shipped.",
        "body": body,
        "marketing": False,
        "schema": [breadcrumb_schema([("Home", "/"), ("Shipping and delivery", "/delivery/")])],
    }


# --------------------------------------------------------------------------- paid live cohort

def cohort_date(iso: str, fmt: str = "short") -> str:
    d = date.fromisoformat(iso)
    return f"{d:%a} {d.day} {d:%b}" if fmt == "short" else f"{d:%A} {d.day} {d:%B %Y}"


def cohort_tier_card(t: dict, page: str = "") -> str:
    """One of the two cohort seats. `page` is the cohort page's path when the card sits on another page."""
    featured = " is-featured" if t.get("seats") else ""
    badge = f'<span class="tier-badge">Only {t["seats"]} seats</span>' if t.get("seats") else ""
    features = "".join(f"<li>{e(f)}</li>" for f in t["features"])
    seats = (f'<p class="tier-seats" data-seats-for="{e(t["id"])}">{t["seats"]} seats</p>' if t.get("seats")
             else f'<p class="tier-seats" data-seats-for="{e(t["id"])}">{COHORT["seats"]} seats in the cohort</p>')
    return f"""<article class="tier-card{featured}">
  {badge}
  <h3>{e(t["name"])}</h3>
  <p class="tier-price"><strong data-price-for="{e(t["id"])}">{inr(t["price"])}</strong><span>one payment, all taxes included</span></p>
  <ul class="check-list">{features}</ul>
  {seats}
  <a class="button button-primary" href="{page}#enrol" data-pick="{e(t["id"])}">Choose this seat</a>
</article>"""


def cohort_form() -> str:
    c = COHORT
    options = "".join(
        f'<label class="tier-option"><input type="radio" name="product" value="{e(t["id"])}"{" checked" if i == 0 else ""} '
        f'data-price="{t["price"]}" data-name="{e(t["name"])}"><span><strong>{e(t["name"])}</strong>'
        f'<em data-price-for="{e(t["id"])}">{inr(t["price"])}</em><small data-seats-for="{e(t["id"])}">'
        f'{(str(t["seats"]) + " seats") if t.get("seats") else str(c["seats"]) + " seats in the cohort"}</small></span></label>'
        for i, t in enumerate(c["tiers"])
    )
    return f"""<form class="signup-form" data-enrol-form novalidate hidden>
  <p class="form-note" data-enrol-note hidden></p>
  <fieldset class="field">
    <legend>Your seat</legend>
    <div class="tier-pick">{options}</div>
    <p class="field-error" data-error-for="product" hidden></p>
  </fieldset>
  <div class="field">
    <label for="c-name">Your name</label>
    <input id="c-name" name="name" type="text" autocomplete="name" required minlength="2" maxlength="80" placeholder="Your full name" aria-describedby="c-name-error">
    <p class="field-error" id="c-name-error" data-error-for="name" hidden></p>
  </div>
  <div class="field">
    <label for="c-email">Email address</label>
    <input id="c-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254" placeholder="you@example.com" aria-describedby="c-email-hint c-email-error">
    <p class="field-hint" id="c-email-hint">Your receipt and the joining links go here. Already have a founding seat? Use that email and your {FOUNDING_DISCOUNT}% off applies by itself.</p>
    <p class="field-suggest" data-email-suggest hidden>Did you mean <button type="button"></button>?</p>
    <p class="field-error" id="c-email-error" data-error-for="email" hidden></p>
  </div>
  <div class="field">
    <label for="c-phone">Mobile number</label>
    <input id="c-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required maxlength="20" placeholder="98765 43210" aria-describedby="c-phone-hint c-phone-error">
    <p class="field-hint" id="c-phone-hint">For the payment receipt and payment updates. Indian numbers: just the 10 digits.</p>
    <p class="field-error" id="c-phone-error" data-error-for="phone" hidden></p>
  </div>
  <fieldset class="field gateway-pick" data-gateway-pick hidden>
    <legend>Pay with</legend>
    <div class="tier-pick">
      <label class="tier-option"><input type="radio" name="gateway" value="razorpay"><span><strong>Razorpay</strong></span></label>
      <label class="tier-option"><input type="radio" name="gateway" value="cashfree"><span><strong>Cashfree</strong></span></label>
    </div>
    <p class="field-hint">Both take UPI, cards and net banking. If one doesn't work for you, try the other.</p>
  </fieldset>
  <label class="check-field check-terms"><input type="checkbox" name="terms" value="yes" required aria-describedby="c-terms-error"><span>I've read the <a href="/terms/#cohorts">terms</a> and the <a href="/refund/">refund policy</a>: a full refund until Session 2 starts.</span></label>
  <p class="field-error" id="c-terms-error" data-error-for="terms" hidden></p>
  <div class="hp" aria-hidden="true"><label for="c-company">Company</label><input id="c-company" type="text" name="company" tabindex="-1" autocomplete="off"></div>
  <p class="form-error" data-form-error role="alert" hidden></p>
  <button class="button button-primary button-block" type="submit" data-submit><span data-pay-label>Pay {inr(c["tiers"][0]["price"])} securely</span> <span class="arrow" aria-hidden="true">→</span></button>
  <ul class="trust-row"><li>UPI, cards, net banking</li><li data-gateway-names>Secured by Razorpay or Cashfree</li><li>Refund until Session 2</li></ul>
  <p class="form-fineprint">The price includes all taxes. Razorpay or Cashfree handles the payment, so we never see your card or UPI details. See the <a href="/privacy/">privacy policy</a>.</p>
</form>"""


def cohort_done() -> str:
    return f"""<div class="webinar-done" data-enrol-done data-from="{e(SITE["email"])}" hidden tabindex="-1">
  <div class="success-icon" aria-hidden="true">✓</div>
  <h3 data-done-heading>You're in!</h3>
  <p data-done-text>Your confirmation is on its way from {e(SITE["email"])}.</p>
  <p class="done-small" data-done-payment></p>
  <a class="button button-outline button-block" href="/webinar/">Meanwhile: the free webinar</a>
</div>"""


def cohort_faqs() -> list[tuple[str, str]]:
    c = COHORT
    t0, t1 = c["tiers"]
    return [
        ("Who is this for?", e(c["for"]) + " If you can write a Python function and install a package with pip, you're ready."),
        ("What will I have at the end?", e(c["promise"])),
        ("How is it taught?", e(c["delivery"]) + " " + e(c["language"])),
        ("What if I miss a Saturday?", "Watch the recording and bring your questions to the live help after the next session, or reply to any cohort email."),
        ("Do I need to pay for any AI tools?", "No. The course runs on free tools and local models. If you'd rather use a paid model API "
                                               "(OpenAI, Anthropic or Google), you pay that provider for your own use. That's optional."),
        ("What's the difference between the two seats?", f"Both get the full cohort. {e(t1['name'])} adds two written reviews of your project "
                                                          f"repo and one 20-minute call about it. There are only {t1['seats']} of those seats."),
        ("I have a free founding seat. What do I pay?", f"{inr(t0['founding_price'])} for {e(t0['name'])} or {inr(t1['founding_price'])} for "
                                                    f"{e(t1['name'])}: {FOUNDING_DISCOUNT}% off. Pay with the email you signed up with and the "
                                                    "discount applies by itself."),
        ("What if not enough people join?", f"Cohort 1 runs with at least {c['min_seats']} students. If fewer enrol by "
                                            f"{cohort_date(c['enrol_closes'][:10])}, it moves to {e(c['fallback_start'])} and you choose: "
                                            "the new dates or a full refund."),
        ("Can I get a refund?", 'Yes, in full, until Session 2 starts. Come to Session 1 and then decide. Details in the '
                                '<a class="text-link" href="/refund/">refund policy</a>.'),
        ("How do I pay?", "Through Razorpay or Cashfree, whichever the checkout offers: UPI, debit and credit cards, net banking and wallets. The price includes all taxes, and "
                          "you get a receipt by email."),
        ("Will this get me a job?", "We don't promise jobs or salaries. You leave with a deployed project you can show, and on a review "
                                    "seat, written feedback on your code."),
        ("Is this an official OpenAI, Anthropic or Google course?", "No. Optimizer Step is independent and not affiliated with OpenAI, "
                                                                    "Anthropic or Google."),
    ]


def page_cohort() -> dict:
    c = COHORT
    url = f'{URL}/{c["slug"]}/'
    t0, t1 = c["tiers"]
    start, end = c["sessions"][0][0], c["sessions"][-1][0]
    t_start, t_end = c["session_time"]
    time_range = f"{clock(datetime.fromisoformat(start + 'T' + t_start))}–{clock(datetime.fromisoformat(start + 'T' + t_end))} IST"
    opens = datetime.fromisoformat(c["enrol_opens"])
    opens_text = f"{opens:%A} {opens.day} {opens:%B} at {clock(opens)} IST"
    closes = datetime.fromisoformat(c["enrol_closes"])
    availability = "https://schema.org/InStock" if datetime.now(opens.tzinfo) >= opens else "https://schema.org/PreOrder"
    sessions = "".join(
        f'<li><h3>Session {i} · {e(cohort_date(d))}: {e(title)}</h3><p>{e(text)}</p></li>'
        for i, (d, title, text) in enumerate(c["sessions"], 1)
    )
    tiers = "".join(cohort_tier_card(t) for t in c["tiers"])
    before_pay = [
        "The price includes all taxes. One payment; nothing renews.",
        "A full refund until Session 2 starts: come to Session 1, then decide.",
        f"Cohort 1 runs with at least {c['min_seats']} students. If fewer enrol by {cohort_date(c['enrol_closes'][:10])}, it moves to "
        f"{c['fallback_start']} and you choose the new dates or a full refund.",
        "Free tools and local models cover the course. A paid model API is optional, and its provider bills you for your own use.",
        "No job or salary promises: you leave with a shipped project, and on a review seat, written feedback on your code.",
        "Optimizer Step is independent and not affiliated with OpenAI, Anthropic or Google.",
        f"The seat count on this page comes straight from real enrolments: {c['seats']} seats, {t1['seats']} of them with code review.",
    ]
    before_html = "".join(f"<li>{e(x)}</li>" for x in before_pay)
    faqs = cohort_faqs()
    w = launch_webinar()
    if w:
        _, webinar_time, webinar_day = webinar_when(w)
        wait_text = (f"Enrolment opens during our free live webinar, “{e(w['title'])}”, on {e(webinar_day)}, {e(webinar_time)}. "
                     "Register and we'll remind you by email. If you keep this page open, the payment form appears here at opening time.")
        wait_action = '<a class="button button-primary button-block" href="/webinar/" data-cta="cohort-wait">Register for the free webinar</a>'
    else:
        wait_text = "If you keep this page open, the payment form appears here at opening time."
        wait_action = '<a class="button button-outline button-block" href="/webinar/">See the free webinars</a>'
    course_schema = {
        "@type": "Course",
        "@id": f"{url}#course",
        "name": f'{c["name"]} (live cohort)',
        "description": c["promise"],
        "url": url,
        "provider": {"@id": ORG_ID},
        "inLanguage": ["hi", "en"],
        "offers": [{"@type": "Offer", "price": str(t["price"]), "priceCurrency": "INR", "category": "Paid", "url": url,
                    "availability": availability, "validFrom": c["enrol_opens"]} for t in c["tiers"]],
        "hasCourseInstance": [{
            "@type": "CourseInstance",
            "courseMode": "Online",
            "startDate": start,
            "endDate": end,
            "instructor": {"@id": PERSON_ID},
            "courseSchedule": {"@type": "Schedule", "repeatFrequency": "P1W", "repeatCount": len(c["sessions"]),
                               "byDay": "https://schema.org/Saturday", "startTime": t_start, "endTime": t_end,
                               "startDate": start, "endDate": end, "scheduleTimezone": "Asia/Kolkata"},
        }],
    }
    faq_schema = {
        "@type": "FAQPage",
        "@id": f"{url}#faq",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(html.unescape(a))}} for q, a in faqs],
    }
    crumbs = [("Home", "/"), ("Live cohort", f'/{c["slug"]}/')]
    body = f"""
<section class="container page-hero webinar-hero">
  {breadcrumbs([("Home", "/"), ("Live cohort", None)])}
  <p class="eyebrow" style="margin-top:28px">{e(c["label"])} · live · Hinglish · {c["seats"]} seats</p>
  <h1>Ship an LLM app on your own documents. <em>In 4 Saturdays.</em></h1>
  <p class="lead">{e(c["name"])}. {e(c["promise"])}</p>
  <ul class="webinar-facts" aria-label="When, where and price">
    <li><span>When</span><strong>Saturdays, {e(cohort_date(start)[4:])} to {e(cohort_date(end)[4:])} {start[:4]}</strong><small>{e(time_range)}, plus live help after each session</small></li>
    <li><span>Where</span><strong>Live on Google Meet</strong><small>Recorded, in Hinglish</small></li>
    <li><span>Price</span><strong>From <span data-price-for="{e(t0["id"])}">{inr(t0["price"])}</span></strong><small>One payment, all taxes included</small></li>
  </ul>
  <div class="hero-actions"><a class="button button-primary" href="#enrol">Save my seat <span class="arrow" aria-hidden="true">→</span></a><a class="button button-outline" href="#plan">See the plan</a></div>
</section>
<section class="container" id="plan" aria-labelledby="plan-title">
  <div class="track-layout">
    <div>
      <div class="content-block">
        <h2 class="subhead" id="plan-title">Four Saturdays, one shipped app</h2>
        <ol class="module-list">{sessions}</ol>
        <div class="project-card"><span class="eyebrow">What you leave with</span><h3>Your own RAG + agent app, deployed</h3><p>Built on your documents, live on the web, with a test scorecard in its README: how it does on a test question set you keep aside, measured, not guessed.</p></div>
      </div>
    </div>
    <aside class="side-card" aria-label="Cohort details">
      <h2>Details</h2>
      <dl>
        <div><dt>Sessions</dt><dd>Saturdays {", ".join(e(cohort_date(d)[4:]) for d, _, _ in c["sessions"][:-1])} and {e(cohort_date(end)[4:])}, {e(time_range)}</dd></div>
        <div><dt>Live help</dt><dd>{e(c["lab"])}</dd></div>
        <div><dt>Language</dt><dd>{e(c["language"])}</dd></div>
        <div><dt>Who it's for</dt><dd>{e(c["for"])}</dd></div>
        <div><dt>You need</dt><dd>A laptop with Python and a free GitHub account. Setup steps come by email before Session 1.</dd></div>
        <div><dt>Seats</dt><dd>{c["seats"]} in total, {t1["seats"]} of them with code review</dd></div>
        <div><dt>Refund</dt><dd>In full, until Session 2 starts</dd></div>
      </dl>
      <a class="button button-primary button-block" href="#enrol">Save my seat</a>
      <p class="form-fineprint" style="margin-top:12px">Taught by {e(SITE["instructor"])}, creator of the Optimizer Step YouTube channel.</p>
    </aside>
  </div>
</section>
<section class="section container" id="seats" aria-labelledby="seats-title">
  <div class="section-heading"><div><span class="eyebrow">Two ways to join</span><h2 id="seats-title">Pick your seat.</h2></div><p>Both seats get every session, lab and recording. The review seat adds feedback on your own code.</p></div>
  <div class="tier-grid cohort-tiers">{tiers}</div>
</section>
<section class="section offer-section" id="enrol" aria-labelledby="enrol-title">
  <div class="container offer-grid">
    <div class="offer-copy">
      <span class="eyebrow">Before you pay</span>
      <h2 id="enrol-title">Save your <em>seat.</em></h2>
      <p>Good to know first:</p>
      <ul class="check-list">{before_html}</ul>
    </div>
    <div class="offer-card" id="enrol-card" data-cohort data-products="{e(",".join(t["id"] for t in c["tiers"]))}" data-opens="{e(c["enrol_opens"])}" data-closes="{e(c["enrol_closes"])}">
      <div class="offer-top"><span class="offer-icon" aria-hidden="true">●</span><span>{e(c["label"])} · Saturdays from {e(cohort_date(start)[4:])}</span></div>
      <p class="test-banner" data-test-banner hidden>Test mode: pay with the gateway's test cards or UPI. Nothing is charged.</p>
      <div class="enrol-wait" data-enrol-wait>
        <p class="enrol-status" data-enrol-status role="status">Enrolment opens {e(opens_text)} and closes {e(cohort_date(c["enrol_closes"][:10]))} at {e(clock(closes))} IST.</p>
        <p class="offer-sub">{wait_text}</p>
        <div class="enrol-actions">{wait_action}</div>
      </div>
      {cohort_form()}
      {cohort_done()}
    </div>
  </div>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="cohort-faq-title">
  <div class="faq-aside"><span class="eyebrow">Live cohort</span><h2 id="cohort-faq-title">Questions before you join.</h2><p>Anything else? Email <a class="text-link" href="mailto:{e(SITE["email"])}">{e(SITE["email"])}</a>.</p></div>
  {faq_list(faqs)}
</section>
"""
    return {
        "path": f'/{c["slug"]}/',
        "out": f'{c["slug"]}/index.html',
        "title": f'{c["name"]} | Live Cohort in Hinglish',
        "og_title": f'Ship an LLM app in 4 Saturdays: {c["name"]} (live cohort)',
        "description": (f'Live in Hinglish, 4 Saturdays from {cohort_date(start)} {start[:4]}: ship a RAG + agent app on your own documents. '
                        f'From {inr(t0["price"])}, {c["seats"]} seats.'),
        "body": body,
        "section": "cohort",
        "scripts": ["cohort"],
        "marketing": False,
        "header_cta": '<a class="button button-primary button-small" href="#enrol" data-cta="header-cohort">Save my seat</a>',
        "schema": [org_schema(), person_schema(), course_schema, faq_schema, breadcrumb_schema(crumbs)],
    }


def page_welcome() -> dict:
    # A first lesson right away: welcome.js swaps in the first video of the track the student picked.
    lessons = {t["id"]: t["videos"][0] for t in TRACKS}
    lessons["undecided"] = "D37cTKjtXvU"
    lesson_data = {k: {"id": v, "title": VIDEOS[v]["title"], "hindi": bool(VIDEOS[v].get("hindi"))} for k, v in lessons.items()}
    lesson_json = e(json.dumps(lesson_data, ensure_ascii=False, separators=(",", ":")))
    first = lessons["undecided"]
    body = f"""
<section class="container welcome-hero" data-welcome-personal>
  <div class="success-icon" aria-hidden="true">✓</div>
  <h1 data-welcome-heading>You're in!</h1>
  <p data-welcome-lead>You're on the waitlist. We've emailed your confirmation.</p>
  <p class="seat-badge" data-welcome-badge>Waitlist place confirmed</p>
</section>
<section class="container welcome-hero" data-welcome-generic hidden>
  <div class="success-icon" aria-hidden="true">✦</div>
  <h1>Join the course waitlist.</h1>
  <p>We email you the start date and the price before your course opens. It takes 30 seconds, and there is nothing to pay now.</p>
  <div class="hero-actions" style="justify-content:center;margin-top:28px">{cta("Join the waitlist", "welcome-generic")}</div>
</section>
<section class="container first-lesson" aria-labelledby="lesson-title" data-first-lesson="{lesson_json}">
  <div class="first-lesson-copy"><span class="eyebrow">Start now</span><h2 id="lesson-title">Your first free lesson</h2><p data-lesson-text>Watch this now while your track gets ready. It's a free lesson from the Optimizer Step YouTube channel.</p></div>
  <div class="first-lesson-video">{video_facade(first, "Watch: " + VIDEOS[first]["title"])}</div>
</section>
<section class="container" aria-labelledby="next-title" style="padding-bottom:100px">
  <h2 class="visually-hidden" id="next-title">What to do next</h2>
  <ol class="next-steps">
    <li><h2>Check your inbox</h2><p>Your confirmation comes from <strong>{e(SITE["email"])}</strong>. If you can't see it in a few minutes, check Promotions or Spam and mark it "Not spam" so you don't miss your start date.</p></li>
    <li><h2>Don't want to wait?</h2><p>{e(COHORT["label"])} is live from {e(cohort_date(COHORT["sessions"][0][0])[4:])}: ship a RAG + agent app on your own documents in 4 Saturdays. {enrolment_line()}.</p>{cohort_cta("welcome", "button button-outline")}</li>
    <li><h2>Start learning on YouTube</h2><p>Subscribe to the Optimizer Step channel for free lessons on Python, the maths behind ML, PyTorch and RAG while your track gets ready.</p><a class="button button-outline" href="{e(SITE["youtube"])}?sub_confirmation=1" target="_blank" rel="noopener" data-outbound="welcome">Subscribe on YouTube <span aria-hidden="true">↗</span></a></li>
    <li><h2>Play with a real model</h2><p>Open the free ML Playground and watch gradient descent, decision boundaries, k-means and attention work in your browser.</p><a class="button button-outline" href="/playground/">Open the ML Playground <span class="arrow" aria-hidden="true">→</span></a></li>
    <li><h2>Invite a friend</h2><p>Learning with a friend keeps you going. Share our free live webinar with someone who'd enjoy it.</p>
      <div class="share-row"><a class="button button-outline" data-share="whatsapp" href="https://wa.me/" target="_blank" rel="noopener">WhatsApp</a><a class="button button-outline" data-share="x" data-via="{e(SITE["x_handle"].lstrip("@"))}" href="https://twitter.com/intent/tweet" target="_blank" rel="noopener">X</a><a class="button button-outline" data-share="linkedin" href="https://www.linkedin.com/" target="_blank" rel="noopener">LinkedIn</a><button class="button button-outline" type="button" data-share="copy">Copy link</button><button class="button button-outline" type="button" data-share="native" hidden>Share</button></div>
    </li>
  </ol>
</section>
"""
    return {
        "path": "/welcome/",
        "out": "welcome/index.html",
        "title": "You're in! | Optimizer Step",
        "description": "Your Optimizer Step signup is confirmed. Here's what happens next.",
        "body": body,
        "scripts": ["welcome"],
        "noindex": True,
        "marketing": False,
    }


# --------------------------------------------------------------------------- free webinars

IST = timezone(timedelta(hours=5, minutes=30))
EXPERIENCES = ["Just starting", "Know some Python", "Building ML projects"]  # same list as the backend


def webinar_start(w: dict) -> datetime:
    return datetime.fromisoformat(w["start"])


def webinar_end(w: dict) -> datetime:
    return webinar_start(w) + timedelta(minutes=w["minutes"])


def next_webinar() -> dict | None:
    """The first webinar that hasn't ended when the site is built; the last one if all have ended."""
    ordered = sorted(WEBINARS, key=webinar_start)
    now = datetime.now(timezone.utc)
    for w in ordered:
        if webinar_end(w) > now:
            return w
    return ordered[-1] if ordered else None


def clock(d: datetime) -> str:
    return d.strftime("%I:%M %p").lstrip("0")


def webinar_when(w: dict) -> tuple[str, str, str]:
    """('Saturday 19 December 2026', '11:00 AM–12:15 PM IST', 'Sat 19 Dec')"""
    s, en = webinar_start(w).astimezone(IST), webinar_end(w).astimezone(IST)
    return f"{s:%A} {s.day} {s:%B %Y}", f"{clock(s)}–{clock(en)} IST", f"{s:%a} {s.day} {s:%b}"


def webinar_calendar_text(w: dict) -> tuple[str, str, str]:
    title = f'{w["title"]} (Optimizer Step, free webinar)'
    details = (f'Free live webinar on {w["where"]}. The live link comes by email before we start. '
               f"Details: {URL}/webinar/")
    return title, details, f'{w["where"]} (link by email)'


def gcal_link(w: dict) -> str:
    fmt = "%Y%m%dT%H%M%SZ"
    s, en = webinar_start(w).astimezone(timezone.utc), webinar_end(w).astimezone(timezone.utc)
    title, details, where = webinar_calendar_text(w)
    query = urllib.parse.urlencode({"action": "TEMPLATE", "text": title, "dates": f"{s:{fmt}}/{en:{fmt}}",
                                    "details": details, "location": where}, safe="/", quote_via=urllib.parse.quote)
    return "https://calendar.google.com/calendar/render?" + query


def webinar_ics(w: dict) -> str:
    """An iCalendar file (Apple Calendar, Outlook, Google) with a 30-minute alarm."""
    fmt = "%Y%m%dT%H%M%SZ"
    s, en = webinar_start(w).astimezone(timezone.utc), webinar_end(w).astimezone(timezone.utc)
    title, details, where = webinar_calendar_text(w)

    def esc(text: str) -> str:
        return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")

    def fold(line: str) -> str:  # RFC 5545: lines over 75 octets continue on the next line after a space
        parts = [line[:73]] + [line[i:i + 72] for i in range(73, len(line), 72)]
        return "\r\n ".join(parts)

    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Optimizer Step//Webinars//EN", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", "BEGIN:VEVENT", f'UID:{w["id"]}@optimizerstep.com',
             f'DTSTAMP:{w.get("announced", "2026-12-06").replace("-", "")}T000000Z', f"DTSTART:{s:{fmt}}", f"DTEND:{en:{fmt}}",
             "SUMMARY:" + esc(title), "DESCRIPTION:" + esc(details), "LOCATION:" + esc(where), f"URL:{URL}/webinar/",
             "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + esc(w["title"]), "TRIGGER:-PT30M", "END:VALARM",
             "END:VEVENT", "END:VCALENDAR"]
    return "\r\n".join(fold(line) for line in lines) + "\r\n"


def webinar_form(w: dict) -> str:
    chips = "".join(
        f'<label class="chip"><input type="radio" name="experience" value="{e(x)}"{" required" if i == 0 else ""} '
        f'aria-describedby="w-experience-error"><span>{e(x)}</span></label>'
        for i, x in enumerate(EXPERIENCES)
    )
    _, _, day_short = webinar_when(w)
    when = f"{day_short}, {clock(webinar_start(w).astimezone(IST))} IST"
    return f"""<form class="signup-form" data-webinar-form data-webinar-id="{e(w["id"])}" data-webinar-title="{e(w["title"])}" data-webinar-when="{e(when)}" novalidate>
  <p class="form-note" data-webinar-note hidden></p>
  <div class="field">
    <label for="w-name">Your name</label>
    <input id="w-name" name="name" type="text" autocomplete="name" required minlength="2" maxlength="80" placeholder="Your full name" aria-describedby="w-name-error">
    <p class="field-error" id="w-name-error" data-error-for="name" hidden></p>
  </div>
  <div class="field">
    <label for="w-email">Email address</label>
    <input id="w-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254" placeholder="you@example.com" aria-describedby="w-email-hint w-email-error">
    <p class="field-hint" id="w-email-hint">We'll send the live link, the reminders and the notebook here.</p>
    <p class="field-suggest" data-email-suggest hidden>Did you mean <button type="button"></button>?</p>
    <p class="field-error" id="w-email-error" data-error-for="email" hidden></p>
  </div>
  <label class="check-field"><input type="checkbox" name="wa_optin" value="yes" data-wa-toggle aria-controls="w-wa-field"><span>Also remind me on WhatsApp</span></label>
  <div class="field" id="w-wa-field" data-wa-field hidden>
    <label for="w-whatsapp">WhatsApp number</label>
    <input id="w-whatsapp" name="whatsapp" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="98765 43210" aria-describedby="w-whatsapp-hint w-whatsapp-error">
    <p class="field-hint" id="w-whatsapp-hint">Indian numbers: just the 10 digits. Other countries: start with + and the country code. We only send messages about this webinar.</p>
    <p class="field-error" id="w-whatsapp-error" data-error-for="whatsapp" hidden></p>
  </div>
  <fieldset class="field">
    <legend>Your experience</legend>
    <div class="chip-row">{chips}</div>
    <p class="field-error" id="w-experience-error" data-error-for="experience" hidden></p>
  </fieldset>
  <div class="field">
    <label for="w-idea">Anything you'd like me to cover? <span class="optional">(optional)</span></label>
    <input id="w-idea" name="idea" type="text" maxlength="200" placeholder="For example: how do I pick a model?">
  </div>
  <div class="hp" aria-hidden="true"><label for="w-company">Company</label><input id="w-company" type="text" name="company" tabindex="-1" autocomplete="off"></div>
  <p class="form-error" data-form-error role="alert" hidden></p>
  <button class="button button-primary button-block" type="submit" data-submit><span>Register free</span> <span class="arrow" aria-hidden="true">→</span></button>
  <ul class="trust-row"><li>Free</li><li>No payment details</li><li>Takes 20 seconds</li></ul>
  <p class="form-fineprint">We'll email you the live link, the reminders and the notebook, and now and then news about Optimizer Step courses. Unsubscribe any time. See the <a href="/privacy/">privacy policy</a> and <a href="/terms/">terms</a>.</p>
</form>"""


def webinar_done(w: dict) -> str:
    return f"""<div class="webinar-done" data-webinar-done data-from="{e(SITE["email"])}" hidden tabindex="-1">
  <div class="success-icon" aria-hidden="true">✓</div>
  <h3 data-done-heading>You're registered!</h3>
  <p data-done-text>Your confirmation is on its way from {e(SITE["email"])}. Add the session to your calendar so you don't miss it.</p>
  <div class="done-actions">
    <a class="button button-primary button-block" href="{e(gcal_link(w))}" target="_blank" rel="noopener" data-outbound="webinar-calendar">Add to Google Calendar</a>
    <a class="button button-outline button-block" href="/webinar/{e(w["id"])}.ics" download data-calendar-file>Apple or Outlook calendar (.ics)</a>
  </div>
  <p class="done-small">Want to go further? <a class="text-link" href="/{COHORT["slug"]}/" data-cta="webinar-done">{e(COHORT["label"])}</a> is our paid live cohort. {enrolment_line()}.</p>
  <p class="done-share-title">Learning with a friend helps. Invite one:</p>
  <div class="share-row"><a class="button button-outline" data-share="whatsapp" href="https://wa.me/" target="_blank" rel="noopener">WhatsApp</a><a class="button button-outline" data-share="x" data-via="{e(SITE.get("x_handle", "").lstrip("@"))}" href="https://twitter.com/intent/tweet" target="_blank" rel="noopener">X</a><a class="button button-outline" data-share="linkedin" href="https://www.linkedin.com/" target="_blank" rel="noopener">LinkedIn</a><button class="button button-outline" type="button" data-share="copy">Copy link</button><button class="button button-outline" type="button" data-share="native" hidden>Share</button></div>
  <button class="text-button" type="button" data-register-another>Register someone else</button>
</div>"""


def webinar_faqs(w: dict) -> list[tuple[str, str]]:
    day, time_range, _ = webinar_when(w)
    return [
        ("Is the webinar really free?", "Yes. It is free, with no payment details. Registering tells us where to send the live link, "
                                        "the reminders and the notebook."),
        ("When and where is it?", f"{e(day)}, {e(time_range)}, live on the Optimizer Step YouTube channel. Registered students "
                                  "get the link by email before we start."),
        ("Will there be a recording?", "Yes. The replay stays on the Optimizer Step YouTube channel, and registered students get the link "
                                       "and the notebook by email. Join live if you can: the quiz and the certificate are for "
                                       "people who attend live."),
        ("Do I need to install anything?", "No. We use Google Colab, which runs in your browser. You only need a free Google account. "
                                           "A laptop or computer works best."),
        ("Do I need to know Python?", "It helps, but it isn't required. We type every line together and explain what each one does."),
        ("What language is it in?", e(w["language"]) + "."),
        *([("How does the quiz prize work?", e(w["prize"]) + " " + e(w["prize_rules"]))] if w.get("prize") else []),
        ("Will you sell something?", f"The webinar is complete on its own. Near the end we show {e(COHORT['label'])}, our paid live cohort "
                                     f"({inr(COHORT['tiers'][0]['price'])}, or {inr(COHORT['tiers'][1]['price'])} with code review). Joining it is up to you."),
        ("What happens to my details?", "We use them to send the webinar emails, WhatsApp reminders if you ask for them, and now and then "
                                        "news about Optimizer Step courses. Unsubscribe any time. See the "
                                        '<a class="text-link" href="/privacy/">privacy policy</a>.'),
    ]


def page_webinar() -> dict | None:
    w = next_webinar()
    if not w:
        return None
    day, time_range, day_short = webinar_when(w)
    start_ist = webinar_start(w).astimezone(IST)
    agenda = "".join(f"<li><h3>{e(t)}</h3><p>{e(x)}</p></li>" for t, x in w["agenda"])
    gets = "".join(f"<li>{e(g)}</li>" for g in w["gets"])
    faqs = webinar_faqs(w)
    url = f"{URL}/webinar/"
    event_schema = {
        "@type": "EducationEvent",
        "@id": f"{url}#event",
        "name": w["title"],
        "description": w["lead"],
        "startDate": webinar_start(w).isoformat(),
        "endDate": webinar_end(w).isoformat(),
        "eventStatus": "https://schema.org/EventScheduled",
        "eventAttendanceMode": "https://schema.org/OnlineEventAttendanceMode",
        "location": {"@type": "VirtualLocation", "url": url},
        "image": [f"{URL}/assets/img/og-image.jpg"],
        "organizer": {"@id": ORG_ID},
        "performer": {"@id": PERSON_ID},
        "isAccessibleForFree": True,
        "inLanguage": ["hi", "en"],
        "offers": {"@type": "Offer", "price": "0", "priceCurrency": "INR", "availability": "https://schema.org/InStock",
                   "url": url, "validFrom": f"{TODAY}T00:00:00+05:30"},
    }
    faq_schema = {
        "@type": "FAQPage",
        "@id": f"{url}#faq",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(html.unescape(a))}} for q, a in faqs],
    }
    if w.get("prize"):
        extra_card = f'''<div class="project-card"><span class="eyebrow">Live quiz prize</span><h3>The top 3 win Optimizer Step Pro</h3><p>{e(w["prize"])}</p><p class="muted">{e(w["prize_rules"])}</p></div>'''
    else:
        extra_card = '''<div class="project-card"><span class="eyebrow">Live quiz</span><h3>Earn a certificate of participation</h3><p>Answer five quick questions near the end, with the email you registered with, and your certificate is ready as soon as you submit.</p></div>'''
    body = f"""
<section class="container page-hero webinar-hero">
  {breadcrumbs([("Home", "/"), ("Free webinar", None)])}
  <p class="eyebrow" style="margin-top:28px">Free live webinar · ₹0</p>
  <h1>{e(w["title"])}</h1>
  <p class="lead">{e(w["lead"])}</p>
  <ul class="webinar-facts" aria-label="When, where and price">
    <li><span>When</span><strong>{e(day)}</strong><small>{e(time_range)} <span class="countdown" data-webinar-countdown data-start="{e(webinar_start(w).isoformat())}" data-end="{e(webinar_end(w).isoformat())}"></span></small></li>
    <li><span>Where</span><strong>{e(w["where"])}</strong><small>Link by email before we start</small></li>
    <li><span>Price</span><strong>Free</strong><small>No payment details</small></li>
  </ul>
  <div class="hero-actions" data-hero-cta><a class="button button-primary" href="#register">Register free <span class="arrow" aria-hidden="true">→</span></a><a class="button button-outline" href="#agenda">See the plan</a></div>
</section>
<section class="container" id="agenda" aria-labelledby="agenda-title">
  <div class="track-layout">
    <div>
      <div class="content-block">
        <h2 class="subhead" id="agenda-title">What we'll do, live</h2>
        <ol class="module-list">{agenda}</ol>
        {extra_card}
      </div>
    </div>
    <aside class="side-card" aria-label="Webinar details">
      <h2>Details</h2>
      <dl>
        <div><dt>When</dt><dd>{e(day)}, {e(time_range)}</dd></div>
        <div><dt>Where</dt><dd>{e(w["where"])}. The link comes by email.</dd></div>
        <div><dt>Language</dt><dd>{e(w["language"])}</dd></div>
        <div><dt>Who it's for</dt><dd>{e(w["audience"])}</dd></div>
        <div><dt>You need</dt><dd>{e(w["needs"])}</dd></div>
        <div><dt>Price</dt><dd><strong>Free</strong>: ₹0, no payment details</dd></div>
      </dl>
      <a class="button button-primary button-block" href="#register">Register free</a>
      <p class="form-fineprint" style="margin-top:12px">Taught by {e(SITE["instructor"])}, creator of the Optimizer Step YouTube channel.</p>
    </aside>
  </div>
</section>
<section class="section offer-section" id="register" aria-labelledby="register-title" style="margin-top:96px">
  <div class="container offer-grid">
    <div class="offer-copy">
      <span class="eyebrow">Free · {e(day_short)}, {e(clock(start_ist))} IST</span>
      <h2 id="register-title">Save your <em>free spot.</em></h2>
      <p>It takes 20 seconds. Here's what you get:</p>
      <ul class="check-list">{gets}</ul>
    </div>
    <div class="offer-card" id="register-form" data-webinar-card>
      <div class="offer-top"><span class="offer-icon" aria-hidden="true">●</span><span>Free live webinar</span></div>
      <div class="price"><strong>₹0</strong><span>{e(day_short)} · {e(clock(start_ist))} IST</span></div>
      <p class="offer-sub" data-webinar-status>Register to get the live link, the reminders and the notebook.</p>
      {webinar_form(w)}
      {webinar_done(w)}
    </div>
  </div>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="webinar-faq-title">
  <div class="faq-aside"><span class="eyebrow">Free webinar</span><h2 id="webinar-faq-title">Questions about the webinar.</h2><p>Anything else? Email <a class="text-link" href="mailto:{e(SITE["email"])}">{e(SITE["email"])}</a>.</p></div>
  {faq_list(faqs)}
</section>
<section class="section-tight container" aria-labelledby="after-title" style="padding-bottom:100px">
  <div class="webinar-after">
    <div>
      <span class="eyebrow">After the webinar · {e(COHORT["label"])}</span>
      <h2 id="after-title">Take it all the way to a deployed app.</h2>
      <p>{e(COHORT["name"])}: four live Saturdays from {e(cohort_date(COHORT["sessions"][0][0])[4:])}, {COHORT["seats"]} seats, from {inr(COHORT["tiers"][0]["price"])} with all taxes included. Full refund until Session 2 starts.</p>
      <p class="enrol-status">{enrolment_line()}</p>
    </div>
    <div class="hero-actions">{cohort_cta("webinar-after")}</div>
  </div>
</section>
"""
    crumbs = [("Home", "/"), ("Free webinar", "/webinar/")]
    return {
        "path": "/webinar/",
        "out": "webinar/index.html",
        "title": f'{w["title"]} | Free Webinar, {day_short}',
        "og_title": f'Free live webinar: {w["title"]} ({day_short}, {clock(start_ist)} IST)',
        "description": f'Free live webinar, {day}, {time_range}. {w["lead"]}'[:300],
        "body": body,
        "section": "webinar",
        "scripts": ["webinar"],
        "marketing": False,
        "header_cta": '<a class="button button-primary button-small" href="#register-form" data-cta="header-webinar">Register free</a>',
        "schema": [org_schema(), person_schema(), event_schema, faq_schema, breadcrumb_schema(crumbs)],
        "body_attrs": f'data-webinar-page="{e(w["id"])}"',
    }


def write_webinar_files() -> None:
    folder = OUT / "webinar"
    folder.mkdir(parents=True, exist_ok=True)
    for w in WEBINARS:
        (folder / f'{w["id"]}.ics').write_bytes(webinar_ics(w).encode("utf-8"))
        nb = w.get("notebook")
        if nb:
            src = NOTEBOOK_SRC / nb["file"]
            if not src.exists():
                raise FileNotFoundError(f"Webinar notebook missing: {src}")
            (folder / "notebooks").mkdir(exist_ok=True)
            shutil.copy2(src, folder / "notebooks" / nb["file"])


# The quiz window: the same numbers as QUIZ_OPENS_AFTER_MINUTES and QUIZ_CLOSES_AFTER_MINUTES in the backend.
# The page shows these times before it hears from the backend, which has the final say.
QUIZ_OPENS_AFTER_MINUTES = 60
QUIZ_CLOSES_AFTER_MINUTES = 72
GITHUB_REPO = "optimizer-step/optimizer-step-website"
NOTEBOOK_SRC = SRC / "webinars"


def notebook_colab_url(w: dict) -> str:
    nb = w["notebook"]
    return f'https://colab.research.google.com/github/{GITHUB_REPO}/blob/{nb["ref"]}/docs/webinar/notebooks/{nb["file"]}'


def page_webinar_quiz() -> dict | None:
    w = next_webinar()
    if not w:
        return None
    _, _, day_short = webinar_when(w)
    start = webinar_start(w).astimezone(IST)
    opens = start + timedelta(minutes=QUIZ_OPENS_AFTER_MINUTES)
    closes = start + timedelta(minutes=QUIZ_CLOSES_AFTER_MINUTES)
    prize = bool(w.get("prize"))
    body = f"""
<section class="container page-hero quiz-hero">
  {breadcrumbs([("Home", "/"), ("Free webinar", "/webinar/"), ("Live quiz", None)])}
  <p class="eyebrow" style="margin-top:28px">Live quiz · {e(day_short)}</p>
  <h1>Live quiz: {e(w["title"])}</h1>
  <p class="lead">Five questions from today's session. Everyone who submits gets a certificate of participation{', and the top 3 scores win Optimizer Step Pro' if prize else ''}.</p>
</section>
<section class="container" aria-label="The quiz" style="padding-bottom:100px">
  <div class="track-layout">
    <div class="quiz-card" data-quiz data-webinar-id="{e(w["id"])}">
      <div class="quiz-status" data-quiz-status role="status" aria-live="polite">
        <p class="quiz-state" data-quiz-state>Loading the quiz…</p>
        <p class="quiz-when" data-quiz-when>It opens at {e(clock(opens))} IST, during the live session, and closes at {e(clock(closes))} IST.</p>
        <button class="button button-outline button-small" type="button" data-quiz-retry hidden>Try again</button>
      </div>
      <form class="signup-form quiz-form" data-quiz-form hidden novalidate>
        <div class="field">
          <label for="q-email">The email you registered with</label>
          <input id="q-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required maxlength="254" placeholder="you@example.com" aria-describedby="q-email-hint q-email-error">
          <p class="field-hint" id="q-email-hint">Only registered emails count, and only their first try.</p>
          <p class="field-suggest" data-email-suggest hidden>Did you mean <button type="button"></button>?</p>
          <p class="field-error" id="q-email-error" data-error-for="email" hidden></p>
        </div>
        <div class="quiz-questions" data-quiz-questions></div>
        <div class="hp" aria-hidden="true"><label for="q-website">Website</label><input id="q-website" type="text" name="website" tabindex="-1" autocomplete="off"></div>
        <p class="form-error" data-form-error role="alert" hidden></p>
        <button class="button button-primary button-block" type="submit" data-submit><span>Submit my answers</span> <span class="arrow" aria-hidden="true">→</span></button>
        <p class="form-fineprint">You can submit once: your first submission is final. See the <a href="/privacy/">privacy policy</a>.</p>
      </form>
      <div class="quiz-done webinar-done" data-quiz-done hidden tabindex="-1">
        <div class="success-icon" aria-hidden="true">✓</div>
        <h2 data-done-heading>Your answers are in!</h2>
        <p class="quiz-score" data-quiz-score hidden><strong data-score>0</strong> <span>of <span data-total>5</span></span></p>
        <p data-done-text></p>
        <a class="button button-primary button-block" href="/webinar/certificate/" data-cert-link hidden>Open my certificate</a>
        <button class="text-button" type="button" data-quiz-another>Take the quiz with another registered email</button>
      </div>
    </div>
    <aside class="side-card" aria-label="Quiz rules">
      <h2>The rules</h2>
      <ul class="check-list quiz-rules">
        <li>Use the email you registered with. Not registered yet? <a class="text-link" href="/webinar/#register">Register first</a>: it takes 30 seconds.</li>
        <li>One try per email: your first submission is final.</li>
        {'<li>The top 3 scores win Optimizer Step Pro. On a tie, the earlier submission wins.</li>' if prize else ''}
        <li>Everyone who submits gets a certificate of participation.</li>
        <li>The right answers{' and the winners' if prize else ''} come live when the quiz closes.</li>
      </ul>
    </aside>
  </div>
</section>
"""
    return {
        "path": "/webinar/quiz/",
        "out": "webinar/quiz/index.html",
        "title": f'Live quiz: {w["title"]} | Optimizer Step',
        "description": "The live quiz of the free Optimizer Step webinar: five questions and a certificate of participation.",
        "body": body,
        "section": "webinar",
        "scripts": ["quiz"],
        "marketing": False,
        "noindex": True,
    }


def page_webinar_certificate() -> dict:
    body = f"""
<section class="container cert-page">
  <div class="cert-status" data-cert-status role="status" aria-live="polite"><p>Loading the certificate…</p></div>
  <div class="cert-sheet" data-cert hidden>
    <div class="cert">
      <div class="cert-inner">
        <p class="cert-brand"><img src="{asset("img/icon-192.png")}" width="40" height="40" alt="">Optimizer Step</p>
        <p class="cert-kind">Certificate of participation</p>
        <p class="cert-line">This certifies that</p>
        <p class="cert-name" data-cert-name></p>
        <p class="cert-line">took part in the free live webinar</p>
        <p class="cert-title" data-cert-title></p>
        <p class="cert-line">on <span data-cert-date></span>, and completed its live quiz.</p>
        <div class="cert-foot">
          <div class="cert-sign"><strong>{e(SITE["instructor"])}</strong><span>Instructor, Optimizer Step</span></div>
          <div class="cert-id"><span>Certificate ID</span><strong data-cert-code></strong><span>Verify at optimizerstep.com/webinar/certificate</span></div>
        </div>
      </div>
    </div>
  </div>
  <div class="cert-actions" data-cert-actions hidden>
    <button class="button button-primary" type="button" data-cert-print>Save as PDF or print</button>
    <a class="button button-outline" href="https://www.linkedin.com/" target="_blank" rel="noopener" data-cert-linkedin>Add to my LinkedIn profile</a>
    <a class="button button-outline" href="https://www.linkedin.com/" target="_blank" rel="noopener" data-cert-share>Post it on LinkedIn</a>
    <button class="button button-outline" type="button" data-cert-copy>Copy link</button>
    <p class="cert-help">To save a PDF, pick "Save as PDF" as the printer and turn on "Background graphics" if your browser offers it.</p>
  </div>
</section>
"""
    return {
        "path": "/webinar/certificate/",
        "out": "webinar/certificate/index.html",
        "title": "Certificate of participation | Optimizer Step",
        "description": "A certificate of participation for a free live Optimizer Step webinar on AI and machine learning.",
        "body": body,
        "section": "webinar",
        "scripts": ["certificate"],
        "marketing": False,
        "noindex": True,
        "body_attrs": "data-cert-page",
    }


def notebook_webinar() -> dict | None:
    """The webinar whose notebook /webinar/notebook/ opens: the next one's once it has a notebook, otherwise the
    latest earlier one's, so the link in already-sent emails keeps working."""
    w = next_webinar()
    if w and w.get("notebook"):
        return w
    with_notebook = sorted((x for x in WEBINARS if x.get("notebook")), key=webinar_start)
    return with_notebook[-1] if with_notebook else None


def page_webinar_notebook() -> dict | None:
    w = notebook_webinar()
    if not w:
        return None
    if webinar_end(w) > datetime.now(timezone.utc):
        register = ('Not registered yet? <a class="text-link" href="/webinar/#register">Register free</a> to get the live link and the finished notebook by email.')
    else:
        register = f'From our webinar of {webinar_when(w)[2]}. <a class="text-link" href="/webinar/">See the next free webinar</a>.'
    colab = notebook_colab_url(w)
    file = w["notebook"]["file"]
    body = f"""
<section class="container page-hero narrow" style="padding-bottom:100px">
  {breadcrumbs([("Home", "/"), ("Free webinar", "/webinar/"), ("Notebook", None)])}
  <p class="eyebrow" style="margin-top:28px">Webinar notebook</p>
  <h1>Opening the notebook in Google Colab…</h1>
  <p class="lead">If Colab doesn't open by itself, use the button. Then, in Colab: <strong>File → Save a copy in Drive</strong>, and run the first cell with Shift + Enter. If Colab says the notebook was not authored by Google, click <strong>Run anyway</strong>.</p>
  <div class="hero-actions"><a class="button button-primary" href="{e(colab)}" rel="noopener" data-outbound="webinar-notebook">Open in Google Colab <span class="arrow" aria-hidden="true">→</span></a><a class="button button-outline" href="/webinar/notebooks/{e(file)}" download>Download the notebook (.ipynb)</a></div>
  <p class="muted" style="margin-top:22px">For “{e(w["title"])}”. {register}</p>
</section>
"""
    return {
        "path": "/webinar/notebook/",
        "out": "webinar/notebook/index.html",
        "title": f'Notebook: {w["title"]} | Optimizer Step',
        "description": "Open the free webinar's starter notebook in Google Colab.",
        "body": body,
        "section": "webinar",
        "marketing": False,
        "noindex": True,
        "head_extra": f'<meta http-equiv="refresh" content="1; url={e(colab)}">',
    }


DRAW_WEBINAR = "first-ml-model-2026-12-19"  # the digit model on /webinar/draw/ comes from this webinar


def page_webinar_draw() -> dict:
    w = next(x for x in WEBINARS if x["id"] == DRAW_WEBINAR)
    notebook = (f'<p class="muted" style="margin-top:22px"><a class="text-link" href="{e(notebook_colab_url(w))}" rel="noopener" '
                'data-outbound="webinar-notebook">Open the webinar notebook</a> to build this model yourself in Google Colab.</p>')
    body = f"""
<section class="container draw-hero">
  {breadcrumbs([("Home", "/"), ("Free webinar", "/webinar/"), ("Draw a digit", None)])}
  <h1>Draw a digit. The model guesses it.</h1>
  <p class="lead">The model from our webinar “{e(w["title"])}”: it finds the closest of its 1,078 train images and copies that image's answer. It runs on your phone; nothing you draw is sent anywhere.</p>
</section>
<section class="container" aria-label="Draw a digit" style="padding-bottom:100px">
  <div class="draw-card" data-draw>
    <div class="draw-left">
      <p class="draw-guess" data-draw-guess role="status" aria-live="polite">Draw a digit, 0 to 9</p>
      <div class="draw-pad-wrap">
        <canvas class="draw-pad" data-draw-pad width="360" height="360" aria-label="Drawing box: draw one digit with your finger or mouse"></canvas>
        <p class="draw-hint" data-draw-hint>Draw one digit here, big</p>
      </div>
      <div class="draw-actions"><button class="button button-outline button-small" type="button" data-draw-clear>Clear</button></div>
    </div>
    <div class="draw-right">
      <div class="draw-pair">
        <figure><div class="draw-grid" data-draw-mine></div><figcaption>your digit, 8 × 8</figcaption></figure>
        <figure><div class="draw-grid" data-draw-near></div><figcaption data-draw-near-label>closest train image</figcaption></figure>
      </div>
      <figure class="draw-numbers"><div class="draw-grid" data-draw-numbers></div><figcaption>What the computer sees: 64 numbers, 0 is black and 16 is white</figcaption></figure>
      <p class="muted draw-note">Wrong guess? Draw it big, in the middle, one digit only. The model can only copy its train images, so a digit written very differently from all of them can get the wrong answer.</p>
    </div>
  </div>
  {notebook}
</section>
"""
    return {
        "path": "/webinar/draw/",
        "out": "webinar/draw/index.html",
        "title": "Draw a digit: the webinar's handwriting model | Optimizer Step",
        "description": "Draw a digit on your phone and watch the free webinar's 1-neighbour model guess it from 1,078 train images.",
        "body": body,
        "section": "webinar",
        "scripts": ["digits-data", "draw"],
        "marketing": False,
        "noindex": True,
    }


def page_404() -> dict:
    body = f"""
<section class="container not-found">
  <p class="code">404 · PAGE NOT FOUND</p>
  <h1>This page took a <em>wrong step.</em></h1>
  <p>The page you're looking for doesn't exist or has moved. Even good optimizers overshoot sometimes.</p>
  <div class="hero-actions"><a class="button button-primary" href="/">Go to the homepage</a><a class="button button-outline" href="/courses/">See the courses</a><a class="button button-outline" href="/playground/">Open the ML Playground</a></div>
</section>
"""
    return {
        "path": "/404.html",
        "out": "404.html",
        "title": "Page not found | Optimizer Step",
        "description": "This page doesn't exist. Explore Optimizer Step's AI and machine learning courses and the free ML Playground.",
        "body": body,
        "noindex": True,
    }


def code_run(key: str) -> str:
    code, output = STEP_GUIDE["runs"][key]
    return (f'<figure class="code-run"><pre class="code-block"><code>{e(code)}</code></pre>'
            f'<figcaption>Output</figcaption><pre class="code-output"><samp>{e(output)}</samp></pre></figure>')


def page_step_guide() -> dict:
    g = STEP_GUIDE
    path = f'/{g["slug"]}/'
    faqs = [
        ("What is the difference between loss.backward() and optimizer.step()?",
         "<code>loss.backward()</code> computes the gradient of the loss for every weight and stores it in that weight's <code>.grad</code>. "
         "<code>optimizer.step()</code> reads those gradients and changes the weights. Backward measures, step moves."),
        ("Why do we call optimizer.zero_grad()?",
         "PyTorch adds each new gradient to <code>.grad</code> instead of replacing it. Without <code>zero_grad()</code>, every step uses the sum of all "
         "earlier gradients too. In the run above that pushed the weight from 3.8 past the answer to 5.78."),
        ("Where should optimizer.zero_grad() go in the loop?",
         "Anywhere, as long as it runs once per iteration before the next <code>loss.backward()</code>. Most code calls it at the start of the loop. "
         "Since PyTorch 2.0 it sets the gradients to <code>None</code> by default instead of filling them with zeros."),
        ("Does optimizer.step() return anything?",
         "Usually not: it returns <code>None</code>. If you pass a closure that recomputes the loss, as LBFGS requires, it returns that loss."),
        ("Do I call scheduler.step() before or after optimizer.step()?",
         "After. Call <code>optimizer.step()</code> first, then <code>scheduler.step()</code>. PyTorch prints a warning when the order is reversed, "
         "because the first learning rate in the schedule would be skipped."),
    ]
    videos = "".join(video_card(v) for v in g["videos"])
    article = {
        "@type": "TechArticle",
        "@id": URL + path + "#article",
        "headline": g["title"],
        "description": g["description"],
        "url": URL + path,
        "author": {"@id": PERSON_ID},
        "publisher": {"@id": ORG_ID},
        "dateModified": TODAY,
        "inLanguage": "en-IN",
        "proficiencyLevel": "Beginner",
        "about": ["PyTorch", "Gradient descent", "Optimizers", "Deep learning"],
    }
    crumbs = [("Home", "/"), ("optimizer.step() in PyTorch", path)]
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("optimizer.step() in PyTorch", None)])}
  <p class="eyebrow" style="margin-top:28px">PyTorch guide</p>
  <h1>What <code>optimizer.step()</code> does <em>in PyTorch.</em></h1>
  <p class="lead">It is the line where a model actually learns. <code>optimizer.step()</code> reads the gradient that <code>loss.backward()</code> stored on each weight and moves the weight a small step against it. Here is one step worked by hand, then the bugs that break it, with the output of every snippet from a real run.</p>
  <p class="muted">By <a class="text-link" href="/#instructor">{e(SITE["instructor"])}</a>, founder of Optimizer Step and creator of the <a class="text-link" href="{e(SITE["youtube"])}" target="_blank" rel="noopener" data-outbound="step-guide-byline">Optimizer Step YouTube channel</a>. Outputs from PyTorch {e(g["torch"])} on a CPU.</p>
</section>
<section class="section-tight container explainer" aria-label="Guide">
  <div class="prose">
    <h2>The short answer</h2>
    <p>For plain SGD, <code>optimizer.step()</code> does this to every parameter the optimizer holds:</p>
    <pre class="code-block"><code>w = w - lr * w.grad</code></pre>
    <p>It does not compute gradients (<code>loss.backward()</code> does that) and it does not clear them (<code>optimizer.zero_grad()</code> does that). Other optimizers such as Adam change the size of the step, but they still only read <code>.grad</code> and move the weights.</p>

    <h2>One step, worked by hand</h2>
    <p>One weight, one data point. The model predicts <code>w * x</code>; with <code>x = 3</code> and target <code>y = 12</code>, the right answer is <code>w = 4</code>. We start at <code>w = 2</code>.</p>
    {code_run("one_step")}
    <p>Every number can be checked on paper:</p>
    <ul>
      <li><strong>Loss:</strong> the prediction is 2 &times; 3 = 6, so the loss is (6 &minus; 12)&sup2; = 36.</li>
      <li><strong>Gradient:</strong> the derivative of (wx &minus; y)&sup2; is 2(wx &minus; y)x = 2 &times; (&minus;6) &times; 3 = &minus;36. Negative means a bigger <code>w</code> lowers the loss.</li>
      <li><strong>Step:</strong> 2 &minus; 0.05 &times; (&minus;36) = 2 + 1.8 = 3.8. The weight moved most of the way to 4.</li>
    </ul>

    <h2>The training loop, in the right order</h2>
    <p>A training loop repeats five lines: clear old gradients, predict, measure the loss, compute gradients, step.</p>
    {code_run("loop")}
    <p>Each line prints the loss measured before that step and the weight after it. The loss drops a hundredfold per step here, and after five steps the weight reads 4.0000. Watch the same thing happen to a whole curve in the <a href="/playground/gradient-descent/">gradient descent visualizer</a>: every update there is one optimizer step.</p>

    <h2>Mistake 1: forgetting <code>zero_grad()</code></h2>
    <p>Remove <code>optimizer.zero_grad()</code> and PyTorch keeps adding new gradients to the old ones:</p>
    {code_run("no_zero_grad")}
    <p>At <code>w = 3.8</code> the true gradient is only 2 &times; (11.4 &minus; 12) &times; 3 = &minus;3.6. But <code>.grad</code> still holds the &minus;36 from step 1, so the optimizer sees &minus;39.6 and jumps past the answer to 5.78. Nothing crashes; the model just trains badly. This is the most common silent bug in a PyTorch loop.</p>

    <h2>Mistake 2: calling <code>step()</code> before <code>backward()</code></h2>
    {code_run("no_backward")}
    <p>With no gradient stored, SGD skips the weight and nothing changes. If your loss never moves, check that <code>loss.backward()</code> runs before <code>optimizer.step()</code>, and that the parameters you passed to the optimizer are the ones your model actually uses.</p>

    <h2>SGD vs Adam: same gradient, different step</h2>
    {code_run("adam")}
    <p>SGD's step grows with the gradient: a gradient of &minus;36 moved the weight by 1.8. Adam divides by a running average of the gradient's size, so on its first step every weight moves by about the learning rate, 0.05, whatever the gradient. That is why Adam often needs a smaller learning rate than you would guess from SGD, and why the same <code>lr</code> means different things for different optimizers.</p>

    <h2>Remember</h2>
    <ol>
      <li><code>loss.backward()</code> fills <code>.grad</code>; <code>optimizer.step()</code> uses it to move the weights.</li>
      <li>Clear gradients once per iteration with <code>optimizer.zero_grad()</code>.</li>
      <li>Order inside the loop: <code>zero_grad()</code>, forward pass, loss, <code>backward()</code>, <code>step()</code>.</li>
      <li>The learning rate sets the step size, and its meaning depends on the optimizer.</li>
    </ol>
  </div>
  <aside class="side-card" aria-label="Related lessons">
    <h2>Watch the lessons</h2>
    <div class="video-grid">{videos}</div>
  </aside>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="step-faq-title">
  <div class="faq-aside"><span class="eyebrow">optimizer.step()</span><h2 id="step-faq-title">Common questions.</h2><p>See the update move in the free <a class="text-link" href="/playground/gradient-descent/">gradient descent lab</a>.</p></div>
  {faq_list(faqs)}
</section>
{cta_band("Learn it properly", "From one update step <em>to an app you ship.</em>", "Gradient descent, loss functions and the training loop, built step by step in Python: that is the ML Foundations track. Already comfortable with Python? Build an LLM app live in our cohort.", "step-guide-band", '<a class="text-link" href="/courses/ml-foundations/">See the ML Foundations syllabus</a>')}
"""
    return {
        "path": path,
        "out": f'{g["slug"]}/index.html',
        "title": f'{g["title"]} | Optimizer Step',
        "og_title": "What optimizer.step() does in PyTorch, with real outputs",
        "description": g["description"],
        "body": body,
        "schema": [org_schema(), person_schema(), article, *faq_schema(faqs, URL + path), breadcrumb_schema(crumbs)],
    }


def page_guide() -> dict:
    g = GUIDE
    path = f'/{g["slug"]}/'
    steps = []
    for i, (title, text, video, track_id) in enumerate(g["steps"], 1):
        link = ""
        if track_id:
            t = TRACK_BY_ID[track_id]
            link = (f'<p><a href="/courses/{t["slug"]}/">Learn this in the {e(t["title"])} track</a> '
                    f'({e(t["level"].lower())}, waitlist open).</p>')
        watch = (f'<p>Free lesson: <a href="https://www.youtube.com/watch?v={e(video)}" target="_blank" rel="noopener" '
                 f'data-outbound="guide">{e(VIDEOS[video]["title"])}</a>.</p>') if video else ""
        steps.append(f'<h3 id="step-{i}">Step {i}: {e(title)}</h3><p>{e(text)}</p>{watch}{link}')
    tips = "".join(f"<li><strong>{e(title)}.</strong> {e(text)}</li>" for title, text in g["tips"])
    faqs = [(q, e(a.format(**SITE))) for q, a in g["faqs"]]
    track_rows = "".join(
        f'<tr><th scope="row"><a href="/courses/{t["slug"]}/">{e(t["title"])}</a></th><td>{e(t["level"])}</td>'
        f'<td>{e(t["project"])}</td><td>{"Included in All Tracks, " + inr(TIER_BY_ID["all"]["price"]) if t["id"] == "foundations" else inr(TIER_BY_ID["track"]["price"])}</td></tr>'
        for t in TRACKS
    )
    article = {
        "@type": "Article",
        "@id": URL + path + "#article",
        "headline": g["title"],
        "description": g["description"],
        "url": URL + path,
        "author": {"@id": PERSON_ID},
        "publisher": {"@id": ORG_ID},
        "dateModified": TODAY,
        "inLanguage": "en-IN",
        "about": ["Machine learning", "Artificial intelligence", "Learning roadmap"],
    }
    faq_schema = {
        "@type": "FAQPage",
        "@id": URL + path + "#faq",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": html.unescape(a)}} for q, a in faqs],
    }
    crumbs = [("Home", "/"), ("AI & ML roadmap", path)]
    body = f"""
<section class="container page-hero">
  {breadcrumbs([("Home", "/"), ("AI &amp; ML roadmap", None)])}
  <p class="eyebrow" style="margin-top:28px">Guide · Updated {date.today().strftime("%B %Y")}</p>
  <h1>{g["h1"]}</h1>
  <p class="lead">{e(g["lead"])}</p>
  <p class="muted">By <a class="text-link" href="/#instructor">{e(SITE["instructor"])}</a>, founder of Optimizer Step and creator of the <a class="text-link" href="{e(SITE["youtube"])}" target="_blank" rel="noopener" data-outbound="guide-byline">Optimizer Step YouTube channel</a>.</p>
</section>
<section class="section-tight container">
  <div class="prose narrow">
    <h2>The roadmap in short</h2>
    <ol>{"".join(f'<li><a href="#step-{i}">{e(s[0])}</a></li>' for i, s in enumerate(g["steps"], 1))}</ol>
    <h2>The six steps</h2>
    {"".join(steps)}
    <h2>Four habits that make it stick</h2>
    <ul>{tips}</ul>
    <h2>Follow this roadmap with Optimizer Step</h2>
    <p>Optimizer Step teaches this path as four project-first tracks, each ending in a project you can show and explain. Every idea starts with a visual experiment, then you build it in Python.</p>
  </div>
  <div class="table-scroll narrow"><table class="tier-table"><caption class="visually-hidden">Optimizer Step tracks on this roadmap</caption>
    <thead><tr><th scope="col">Track</th><th scope="col">Level</th><th scope="col">Project</th><th scope="col">Planned price</th></tr></thead><tbody>{track_rows}</tbody></table></div>
</section>
<section class="section container faq-section" id="faq" aria-labelledby="guide-faq-title">
  <div class="faq-aside"><span class="eyebrow">Learning AI and ML</span><h2 id="guide-faq-title">Common questions.</h2><p>Try the ideas first in the free <a class="text-link" href="/playground/">ML Playground</a>.</p></div>
  {faq_list(faqs)}
</section>
{cta_band("Build it live", "Take your next <em>optimizer step.</em>", "Already know Python? The live cohort takes you from an API call to a deployed RAG + agent app in 4 Saturdays.", "guide-band")}
"""
    return {
        "path": path,
        "out": f'{g["slug"]}/index.html',
        "title": f'{g["title"]} | Optimizer Step',
        "description": g["description"],
        "body": body,
        "schema": [org_schema(), person_schema(), article, faq_schema, breadcrumb_schema(crumbs)],
    }


def llms_files() -> tuple[str, str]:
    """llms.txt (a short map of the site for AI assistants, see llmstxt.org) and llms-full.txt (the key facts in full)."""
    p = {key: tier["price"] for key, tier in TIER_BY_ID.items()}
    summary = (f"> Optimizer Step ({URL}/) is an online school for hands-on AI and machine learning courses, founded and taught by "
               f"{SITE['instructor']}, creator of the Optimizer Step YouTube channel ({SITE['subscribers']} subscribers, {SITE['videos']} videos). "
               "Four project-first tracks go from ML foundations to deep learning, NLP and transformers, and retrieval-augmented generation (RAG). "
               f"On sale: {COHORT['label']}, {COHORT['name']}, a live cohort on four Saturdays from {SITE['cohort_start']} ({SITE['cohort_price']}, or "
               f"{SITE['cohort_review_price']} with code review; enrolment {SITE['enrol_opens']} to {SITE['enrol_closes']}). The self-paced tracks have a waitlist; planned "
               f"prices are {inr(p['track'])} per advanced track, {inr(p['all'])} for All Tracks and {inr(p['pro'])} for Pro (one-time, taxes included).")
    courses = "\n".join(f'- [{t["title"]}]({URL}/courses/{t["slug"]}/): {t["level"]}. {t["tagline"]} Project: {t["project"]}' for t in TRACKS)
    courses += "\n" + "\n".join(f'- [{c["title"]}]({URL}/courses/{c["slug"]}/): {c["kind"]}, waitlist open. {c["tagline"]} Project: {c["project"]}' for c in NEW_COURSES)
    labs = "\n".join(f'- [{lab["name"][0].upper() + lab["name"][1:]}]({URL}/playground/{lab["slug"]}/): {lab["card"]}' for lab in LABS)
    short = f"""# Optimizer Step

{summary}

Every lesson follows the same idea: see the concept visually, build it in Python, then ship a project you can explain.
Audience: beginners, students and developers, mainly in India. Courses are online.

## Courses

- [{COHORT['label']}: {COHORT['name']}]({URL}/{COHORT['slug']}/): live cohort in Hinglish, {COHORT['seats']} seats. {COHORT['promise']}
- [All courses]({URL}/courses/): the four tracks and the suggested order.
{courses}
- [Pricing]({URL}/pricing/): live cohort {SITE['cohort_price']} or {SITE['cohort_review_price']}; planned self-paced plans: Single Track {inr(p['track'])}, All Tracks {inr(p['all'])}, Pro {inr(p['pro'])}.

## Guides

- [How to learn AI and machine learning: a step-by-step roadmap]({URL}/{GUIDE['slug']}/)
- [What optimizer.step() does in PyTorch, step by step]({URL}/{STEP_GUIDE['slug']}/): one SGD update worked by hand, the training-loop order and common bugs, with real outputs.

## Free live webinars

- [Next webinar]({URL}/webinar/): live on YouTube, free to attend.

## Free ML Playground (interactive, runs in the browser, no sign-up)

- [ML Playground]({URL}/playground/)
{labs}

## About

- [Instructor and FAQ]({URL}/#instructor)
- [YouTube channel]({SITE['youtube']}): free lessons on Python, the maths behind ML, PyTorch and RAG.
- Contact: {SITE['email']}

## Optional

- [Full details for AI assistants]({URL}/llms-full.txt)
- [Privacy policy]({URL}/privacy/)
- [Terms]({URL}/terms/)
"""
    blocks = []
    for t in TRACKS:
        modules = "\n".join(f"  - {title}: {text}" for title, text in t["modules"])
        price = (f"Not on sale yet (waitlist). Planned: included in All Tracks, {inr(p['all'])}." if t["id"] == "foundations" else
                 f"Not on sale yet (waitlist). Planned: {inr(p['track'])} for this track or {inr(p['all'])} for All Tracks.")
        blocks.append(f"""### {t['title']}

URL: {URL}/courses/{t['slug']}/
Level: {t['level']}
{t['intro']}
Who it's for: {t['audience']}
Background: {t['background']}
Modules:
{modules}
Project: {t['project_detail']}
Tools and topics: {', '.join(t['tags'])}
Price: {price}
""")
    tiers = "\n".join(f"- {t['name']} ({inr(t['price'])}): {t['tagline']} Includes: {'; '.join(t['includes'])}." for t in PRICE_TIERS)
    sessions = "; ".join(f"{cohort_date(d)}: {title}" for d, title, _ in COHORT["sessions"])
    faq = "\n\n".join(f"Q: {q}\nA: {strip_tags(html.unescape(a.format(**SITE)))}" for q, a in FAQS)
    full = f"""# Optimizer Step: full details

{summary}

## Instructor

{SITE['instructor']} is the founder and instructor of Optimizer Step and runs the Optimizer Step YouTube channel
({SITE['youtube']}): {SITE['videos']} videos on AI and machine learning, from Python and the maths behind ML to
backpropagation, optimizers and RAG pipelines built from scratch. LinkedIn: {SITE['linkedin']}

## Teaching approach

1. See the mechanism: every idea starts with a visual, hands-on experiment.
2. Write the code: build each algorithm in Python, then use Scikit-learn, PyTorch and vector search.
3. Ship a project: every track ends with a project you can show and explain.

## Suggested order

ML Foundations first (unless you already train models), then Deep Learning & Vision or NLP & Transformers, then Build with RAG.

## Courses

{chr(10).join(blocks)}
## Live cohort (on sale)

{COHORT['label']}: {COHORT['name']}. {COHORT['promise']}
Who it's for: {COHORT['for']}
Sessions: {sessions}
Price: {SITE['cohort_price']}, or {SITE['cohort_review_price']} with code review ({COHORT['tiers'][1]['seats']} seats). One payment, all taxes included.
Enrolment: {SITE['enrol_opens']} to {SITE['enrol_closes']}. {COHORT['seats']} seats. Full refund until Session 2 starts.
URL: {URL}/{COHORT['slug']}/

## Self-paced pricing (planned, not on sale yet; Indian rupees, one-time, all taxes included)

{tiers}
Upgrades cost only the difference. Free founding seats closed in {SITE['founding_closed']}; students who have one keep it.

## Frequently asked questions

{faq}

## Links

Website: {URL}/
Roadmap guide: {URL}/{GUIDE['slug']}/
YouTube: {SITE['youtube']}
Instagram: {SITE['instagram']}
X: {SITE['x']}
Contact: {SITE['email']}
"""
    return short, full


# --------------------------------------------------------------------------- build

def clean_output() -> None:
    OUT.mkdir(exist_ok=True)
    for item in OUT.iterdir():
        if item.name in KEEP:
            continue
        if item.is_dir():
            shutil.rmtree(item)
        else:
            item.unlink()
    (OUT / ".nojekyll").write_text("", encoding="utf-8")


def minify_assets(folder: Path) -> None:
    """Minify the published CSS and JS with esbuild (installed by `npm ci`). The readable source stays in site/assets."""
    node = shutil.which("node")
    if not node or not (ROOT / "node_modules" / "esbuild").exists():
        print("NOTE: esbuild is not installed (run `npm ci`), so CSS and JS are published unminified.")
        return
    result = subprocess.run([node, str(ROOT / "scripts" / "minify.mjs"), str(folder)],
                            capture_output=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        raise SystemExit("Minifying CSS/JS failed (docs/ was left as it was):\n" + (result.stderr or "") + (result.stdout or ""))
    print((result.stdout or "").strip())


def stage_assets() -> Path:
    """Copy and minify the assets in a temporary folder first, so a failure never empties docs/."""
    stage = Path(tempfile.mkdtemp(prefix="os-assets-"))
    shutil.copytree(SRC / "assets", stage / "assets")
    minify_assets(stage / "assets")
    return stage


def compact_html(text: str) -> str:
    # Drop indentation and blank lines. Safe because no page uses <pre> or <textarea>.
    if "<pre" in text or "<textarea" in text:
        return text
    return "\n".join(line.strip() for line in text.splitlines() if line.strip()) + "\n"


def copy_assets(stage: Path) -> None:
    dst = OUT / "assets"
    shutil.copytree(stage / "assets", dst)
    shutil.rmtree(stage, ignore_errors=True)
    for path in sorted(dst.rglob("*")):
        if path.is_file():
            rel = path.relative_to(dst).as_posix()
            ASSET_HASHES[rel] = hashlib.sha256(path.read_bytes()).hexdigest()[:10]
    static = SRC / "static"
    if static.exists():
        for path in static.iterdir():
            if path.is_file():
                shutil.copy2(path, OUT / path.name)


def page_dates(pages: list[dict]) -> dict[str, str]:
    """The date each indexable page last changed. site/lastmod.json keeps a fingerprint of every page's title,
    description and main content, so rebuilding without changing a page keeps its old date."""
    try:
        store = json.loads(LASTMOD_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        store = {}
    dates = {}
    for p in pages:
        if p.get("noindex"):
            continue
        text = re.sub(r"\?v=[0-9a-f]+", "", f'{p["title"]}\n{p["description"]}\n{p["body"]}')
        fingerprint = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
        entry = store.get(p["path"])
        if not entry or entry.get("hash") != fingerprint:
            entry = {"hash": fingerprint, "date": TODAY}
        dates[p["path"]] = entry
    LASTMOD_FILE.write_text(json.dumps(dates, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    return {path: entry["date"] for path, entry in dates.items()}


def write_meta_files(pages: list[dict]) -> None:
    urls = [p for p in pages if not p.get("noindex")]
    lastmod = page_dates(pages)
    priority = {"/": "1.0", "/courses/": "0.9", f'/{COHORT["slug"]}/': "0.9", "/webinar/": "0.9", "/pricing/": "0.8", "/playground/": "0.8", f'/{GUIDE["slug"]}/': "0.8", f'/{STEP_GUIDE["slug"]}/': "0.8"}
    entries = "".join(
        f"  <url><loc>{URL}{p['path']}</loc><lastmod>{lastmod[p['path']]}</lastmod><priority>{priority.get(p['path'], '0.7')}</priority></url>\n" for p in urls
    )
    (OUT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + entries + "</urlset>\n",
        encoding="utf-8",
    )
    short, full = llms_files()
    (OUT / "llms.txt").write_text(short, encoding="utf-8")
    (OUT / "llms-full.txt").write_text(full, encoding="utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {URL}/sitemap.xml\n", encoding="utf-8")
    manifest = {
        "name": "Optimizer Step",
        "short_name": "Optimizer Step",
        "description": "Learn AI and machine learning by building it.",
        "start_url": "/",
        "display": "standalone",
        "background_color": "#080b13",
        "theme_color": "#080b13",
        "icons": [
            {"src": "/assets/img/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "/assets/img/icon-512.png", "sizes": "512x512", "type": "image/png"},
        ],
    }
    (OUT / "site.webmanifest").write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def check_links() -> list[str]:
    problems = []
    pages = {p.relative_to(OUT).as_posix(): p.read_text(encoding="utf-8") for p in OUT.rglob("*.html")}
    ids = {name: set(re.findall(r'\sid="([^"]+)"', text)) for name, text in pages.items()}
    for name, text in pages.items():
        for attr, target in re.findall(r'\s(href|src|srcset)="([^"]+)"', text):
            for ref in [part.strip().split(" ")[0] for part in target.split(",")] if attr == "srcset" else [target]:
                if ref.startswith(("http://", "https://", "mailto:", "tel:", "data:")):
                    continue
                if ref.startswith("#"):
                    if ref[1:] and ref[1:] not in ids[name]:
                        problems.append(f"{name}: missing anchor {ref}")
                    continue
                path, _, anchor = ref.partition("#")
                path = path.split("?")[0]
                if not path.startswith("/"):
                    problems.append(f"{name}: relative link {ref}")
                    continue
                rel = path.lstrip("/")
                target_page = rel + "index.html" if (rel == "" or rel.endswith("/")) else rel
                if not (OUT / target_page).exists():
                    problems.append(f"{name}: broken link {ref}")
                elif anchor and target_page in ids and anchor not in ids[target_page]:
                    problems.append(f"{name}: missing anchor {ref}")
    return problems


def build() -> int:
    stage = stage_assets()
    clean_output()
    copy_assets(stage)
    pages = [page_home(), page_courses(), page_pricing(), *[page_track(t) for t in TRACKS], *[page_new_course(c) for c in NEW_COURSES], page_guide(), page_step_guide(), page_playground(), *[page_lab(lab) for lab in LABS],
             page_cohort(), page_privacy(), page_terms(), page_refund(), page_delivery(), page_contact(), page_welcome(), page_404()]
    webinar = page_webinar()
    if webinar:
        pages.insert(1, webinar)
        pages += [p for p in (page_webinar_quiz(), page_webinar_certificate(), page_webinar_notebook()) if p]
        pages.append(page_webinar_draw())
    for page in pages:
        target = OUT / page["out"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(compact_html(layout(page)), encoding="utf-8")
    write_webinar_files()
    write_meta_files(pages)
    problems = check_links()
    endpoint = config_endpoint()
    print(f"Built {len(pages)} pages into {OUT.relative_to(ROOT)}/")
    print("Enrollment endpoint:", endpoint or "NOT SET (signups will show 'opening soon')")
    if problems:
        print("\nLink problems:")
        for problem in problems:
            print("  -", problem)
        return 1
    print("Internal links and anchors: all OK")
    return 0


if __name__ == "__main__":
    sys.exit(build())
