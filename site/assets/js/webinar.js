/* Optimizer Step — /webinar/: registration form, WhatsApp opt-in, countdown, calendar and share buttons. */
(function () {
  "use strict";
  var OS = window.OS;
  if (!OS) return;
  var doc = document;
  var CFG = OS.config || {};
  var KEY = "os-webinar-v1";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function $(s, scope) { return (scope || doc).querySelector(s); }
  function $$(s, scope) { return Array.prototype.slice.call((scope || doc).querySelectorAll(s)); }
  function firstName(name) { return String(name || "").trim().split(/\s+/)[0].slice(0, 40); }

  var form = $("form[data-webinar-form]");
  var done = $("[data-webinar-done]");
  if (!form) return;
  var webinarId = form.getAttribute("data-webinar-id");
  var title = form.getAttribute("data-webinar-title") || doc.title;
  var when = form.getAttribute("data-webinar-when") || "";

  /* ---------------- Countdown ---------------- */
  var countdown = $("[data-webinar-countdown]");
  var startAt = countdown ? Date.parse(countdown.getAttribute("data-start")) : NaN;
  var endAt = countdown ? Date.parse(countdown.getAttribute("data-end")) : NaN;

  function phase() {
    var now = Date.now();
    if (isNaN(startAt)) return "before";
    if (now < startAt) return "before";
    if (now < endAt) return "live";
    return "after";
  }

  function untilText(ms) {
    var minutes = Math.max(1, Math.round(ms / 60000));
    var hours = Math.floor(minutes / 60);
    var days = Math.floor(hours / 24);
    if (days >= 2) return "starts in " + days + " days";
    if (hours >= 24) return "starts tomorrow";
    if (hours >= 1) return "starts in " + hours + " h " + (minutes % 60) + " min";
    return "starts in " + minutes + " min";
  }

  function updatePhase() {
    var p = phase();
    if (countdown) {
      countdown.textContent = p === "before" ? "· " + untilText(startAt - Date.now()) : p === "live" ? "· live now" : "· this session has ended";
      countdown.classList.toggle("is-live", p === "live");
    }
    var status = $("[data-webinar-status]");
    if (status) {
      status.textContent = p === "live"
        ? "We're live now. Register and the link comes straight to your email."
        : p === "after"
          ? "This session has ended. Register to get the replay, the notebook and the date of the next webinar."
          : "Register to get the live link, the reminders and the notebook.";
    }
    var submitLabel = $("[data-submit] span", form);
    if (submitLabel && !form.getAttribute("data-busy")) submitLabel.textContent = p === "after" ? "Send me the replay" : "Register free";
  }
  updatePhase();
  setInterval(updatePhase, 30000);

  /* ---------------- Registrations this browser made ---------------- */
  function saved() {
    var all = OS.store.get("localStorage", KEY) || {};
    return all[webinarId] || null;
  }
  function cookie(name) {
    var match = doc.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]).slice(0, 300) : "";
  }

  function remember(info) {
    var all = OS.store.get("localStorage", KEY) || {};
    all[webinarId] = info;
    OS.store.set("localStorage", KEY, all);
  }

  var note = $("[data-webinar-note]", form);
  var previous = saved();
  if (note && previous && previous.first) {
    note.textContent = "This browser already registered " + previous.first + " for this webinar. Registering someone else? Go ahead.";
    note.hidden = false;
  }

  /* ---------------- WhatsApp opt-in ---------------- */
  var waToggle = $("[data-wa-toggle]", form);
  var waField = $("[data-wa-field]", form);
  var waInput = form.elements.whatsapp;
  function syncWhatsApp() {
    var on = Boolean(waToggle && waToggle.checked);
    if (waField) waField.hidden = !on;
    if (waToggle) waToggle.setAttribute("aria-expanded", String(on));
    if (waInput) {
      waInput.required = on;
      if (!on) fieldError("whatsapp", "");
    }
  }
  if (waToggle) {
    waToggle.addEventListener("change", function () {
      syncWhatsApp();
      if (waToggle.checked && waInput) waInput.focus();
    });
    syncWhatsApp();
  }

  // 98765 43210 → +919876543210; +44 7700 900123 → +447700900123. Returns "" when it can't be a phone number.
  function normalisePhone(raw) {
    var text = String(raw || "").trim();
    var plus = text.charAt(0) === "+" || text.indexOf("00") === 0;
    var digits = text.replace(/\D/g, "");
    if (text.indexOf("00") === 0) digits = digits.slice(2);
    if (!plus) {
      if (digits.length === 11 && digits.charAt(0) === "0") digits = digits.slice(1);
      if (digits.length === 12 && digits.indexOf("91") === 0) digits = digits.slice(2);
      if (/^[6-9]\d{9}$/.test(digits)) return "+91" + digits;
      return "";
    }
    if (digits.indexOf("91") === 0) return /^91[6-9]\d{9}$/.test(digits) ? "+" + digits : "";
    return /^[1-9]\d{7,14}$/.test(digits) ? "+" + digits : "";
  }

  /* ---------------- Validation ---------------- */
  function fieldError(name, message) {
    var input = form.elements[name];
    var box = $("[data-error-for='" + name + "']", form);
    if (input && input.length && input[0] && input[0].type === "radio") {
      Array.prototype.forEach.call(input, function (r) { r.setAttribute("aria-invalid", message ? "true" : "false"); });
    } else if (input && input.setAttribute) {
      input.setAttribute("aria-invalid", message ? "true" : "false");
    }
    if (box) { box.textContent = message || ""; box.hidden = !message; }
  }

  function generalError(message) {
    var box = $("[data-form-error]", form);
    if (!box) return;
    box.textContent = message || "";
    box.hidden = !message;
  }

  function validate() {
    ["name", "email", "experience", "whatsapp"].forEach(function (n) { fieldError(n, ""); });
    generalError("");
    var name = form.elements.name.value.trim().replace(/\s+/g, " ");
    var email = form.elements.email.value.trim().toLowerCase();
    var experience = form.querySelector("input[name='experience']:checked");
    var optin = Boolean(waToggle && waToggle.checked);
    var phone = optin ? normalisePhone(waInput.value) : "";
    var firstInvalid = null;
    if (name.length < 2) { fieldError("name", "Please enter your name."); firstInvalid = firstInvalid || form.elements.name; }
    if (!EMAIL_RE.test(email)) { fieldError("email", "Please enter a valid email address, like you@gmail.com."); firstInvalid = firstInvalid || form.elements.email; }
    if (optin && !phone) {
      fieldError("whatsapp", waInput.value.trim()
        ? "Please check the number: 10 digits for India, or + and the country code."
        : "Please enter your WhatsApp number, or untick the WhatsApp box.");
      firstInvalid = firstInvalid || waInput;
    }
    if (!experience) {
      fieldError("experience", "Please choose your experience level.");
      firstInvalid = firstInvalid || form.querySelector("input[name='experience']");
    }
    if (firstInvalid) {
      firstInvalid.focus();
      OS.track("form_error", { form: "webinar", field: firstInvalid.name });
      return null;
    }
    return {
      name: name,
      email: email,
      experience: experience.value,
      whatsapp: phone,
      wa_optin: optin,
      idea: form.elements.idea ? form.elements.idea.value.trim().slice(0, 200) : ""
    };
  }

  /* ---------------- Email typo suggestion ---------------- */
  var emailInput = form.elements.email;
  var suggestBox = $("[data-email-suggest]", form);
  if (emailInput && suggestBox && OS.suggestEmail) {
    var suggestButton = $("button", suggestBox);
    var check = function () {
      var suggestion = OS.suggestEmail(emailInput.value.trim());
      suggestBox.hidden = !suggestion;
      if (suggestion) suggestButton.textContent = suggestion;
    };
    emailInput.addEventListener("blur", check);
    emailInput.addEventListener("change", check);
    suggestButton.addEventListener("click", function () {
      emailInput.value = suggestButton.textContent;
      suggestBox.hidden = true;
      emailInput.focus();
    });
  }

  /* ---------------- Conversion tracking ---------------- */
  function trackRegistration(info) {
    try {
      if (typeof window.gtag === "function") {
        window.gtag("event", "sign_up", { method: "webinar_form", webinar: webinarId });
        window.gtag("event", "generate_lead", { currency: "INR", value: 0, webinar: webinarId });
      }
      if (typeof window.fbq === "function") {
        var eventId = info.eventKey || "webinar-" + info.ts;
        window.fbq("track", "Lead", { content_name: "Webinar: " + title, content_category: "Webinar", value: 0, currency: "INR" }, { eventID: eventId + "-lead" });
        window.fbq("trackCustom", "WebinarRegistration", { webinar: webinarId, whatsapp: info.whatsapp ? "yes" : "no" }, { eventID: eventId + "-reg" });
      }
      if (typeof window.clarity === "function") window.clarity("event", "webinar_registration");
    } catch (e) { /* tracking must never break the form */ }
  }

  /* ---------------- Submit ---------------- */
  function setBusy(busy) {
    var button = $("[data-submit]", form);
    if (!button) return;
    if (busy) {
      form.setAttribute("data-busy", "1");
      button.disabled = true;
      button.setAttribute("data-original", button.innerHTML);
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Registering...</span>';
    } else {
      form.removeAttribute("data-busy");
      button.disabled = false;
      if (button.getAttribute("data-original")) button.innerHTML = button.getAttribute("data-original");
    }
  }

  function showDone(result, data) {
    var first = firstName(data.name);
    var heading = $("[data-done-heading]", done);
    var text = $("[data-done-text]", done);
    var p = phase();
    if (heading) {
      heading.textContent = result.duplicate
        ? "You're already registered, " + first + "!"
        : p === "after" ? "Done, " + first + "!" : "You're registered, " + first + "!";
    }
    if (text) {
      var from = done.getAttribute("data-from") || "admin@optimizerstep.com";
      text.textContent = result.duplicate
        ? "This email is already on the list, so we didn't add it twice. Your confirmation came from " + from + ": check your spam folder if you can't find it."
        : result.pending
          ? "We've received your registration. Your confirmation from " + from + " will arrive shortly."
          : p === "after"
            ? "We'll email you the replay, the notebook and the date of the next webinar from " + from + "."
            : "Your confirmation is on its way from " + from + (data.wa_optin ? ", and we'll remind you on WhatsApp too" : "") + ". Add the session to your calendar so you don't miss it.";
    }
    $$(".done-actions", done).forEach(function (el) { el.hidden = p === "after"; });
    form.hidden = true;
    var card = $("[data-webinar-card]");
    if (card) card.classList.add("is-done");
    done.hidden = false;
    done.focus();

    var info = { first: first, ts: Date.now(), whatsapp: Boolean(data.wa_optin), eventKey: data.eventKey };
    if (!result.duplicate) {
      remember(info);
      trackRegistration(info);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (form.getAttribute("data-busy")) return;
    var honeypot = form.elements.company && form.elements.company.value.trim();
    var data = validate();
    if (!data) return;
    if (honeypot) return;
    if (!CFG.enrollmentEndpoint) {
      generalError("Registrations open very soon. Please check back in a few minutes.");
      return;
    }
    var openedAt = Number(form.getAttribute("data-opened-at")) || Date.now();
    // One id per registration: the browser Lead and the server Lead share it, so Meta counts it once.
    data.eventKey = "webinar-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    var payload = {
      kind: "webinar",
      webinar: webinarId,
      name: data.name,
      email: data.email,
      experience: data.experience,
      idea: data.idea,
      whatsapp: data.whatsapp,
      wa_optin: data.wa_optin ? "yes" : "no",
      company: "",
      page: location.pathname,
      device: /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? "mobile" : "desktop",
      elapsedMs: Date.now() - openedAt,
      attribution: OS.attribution ? OS.attribution() : {},
      meta: { event_id: data.eventKey + "-lead", fbp: cookie("_fbp"), fbc: cookie("_fbc"), url: location.href.slice(0, 500), ua: navigator.userAgent.slice(0, 400) }
    };
    setBusy(true);
    OS.fetchJSON(CFG.enrollmentEndpoint, { method: "POST", body: JSON.stringify(payload) }, 25000)
      .then(function (result) {
        setBusy(false);
        if (result && result.ok && result.accepted) { showDone(result, data); return; }
        var message = (result && result.error) || "Something went wrong. Please try again.";
        if (result && result.field && form.elements[result.field]) fieldError(result.field, message);
        else generalError(message);
        OS.track("form_error", { form: "webinar", field: (result && result.field) || "server" });
      })
      .catch(function (error) {
        // No answer (offline, timeout, blocked): let the browser deliver it in the background.
        // The server drops duplicates, so a retry can't register anyone twice.
        var queued = false;
        if (error && error.kind === "network" && navigator.sendBeacon) {
          try {
            queued = navigator.sendBeacon(CFG.enrollmentEndpoint, new Blob([JSON.stringify(payload)], { type: "text/plain;charset=UTF-8" }));
          } catch (e) { queued = false; }
        }
        setBusy(false);
        if (queued) { showDone({ ok: true, accepted: true, pending: true }, data); return; }
        generalError("We couldn't reach our server. Check your internet connection and try again.");
        OS.track("form_error", { form: "webinar", field: "network" });
      });
  }

  form.setAttribute("data-opened-at", String(Date.now()));
  form.addEventListener("submit", submit);
  var started = false;
  form.addEventListener("input", function () {
    if (started) return;
    started = true;
    OS.track("form_start", { form: "webinar", webinar: webinarId });
  });

  /* ---------------- After registering: another person, share ---------------- */
  var another = $("[data-register-another]", done);
  if (another) {
    another.addEventListener("click", function () {
      form.reset();
      syncWhatsApp();
      updatePhase();
      done.hidden = true;
      form.hidden = false;
      var card = $("[data-webinar-card]");
      if (card) card.classList.remove("is-done");
      form.elements.name.focus();
    });
  }

  var shareUrl = "https://www.optimizerstep.com/webinar/?utm_source=referral&utm_medium=share&utm_campaign=" + encodeURIComponent(webinarId);
  var shareText = "I'm joining a free live webinar from Optimizer Step: " + title + (when ? " (" + when + ")" : "") + ". Join me:";
  var wa = $("[data-share='whatsapp']", done);
  var x = $("[data-share='x']", done);
  var li = $("[data-share='linkedin']", done);
  var copy = $("[data-share='copy']", done);
  var native = $("[data-share='native']", done);
  if (wa) wa.href = "https://wa.me/?text=" + encodeURIComponent(shareText + " " + shareUrl);
  if (x) {
    var via = x.getAttribute("data-via");
    x.href = "https://twitter.com/intent/tweet?text=" + encodeURIComponent(shareText) + "&url=" + encodeURIComponent(shareUrl) + (via ? "&via=" + encodeURIComponent(via) : "");
  }
  if (li) li.href = "https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent(shareUrl);
  [wa, x, li].forEach(function (a) {
    if (a) a.addEventListener("click", function () { OS.track("share", { method: a.getAttribute("data-share"), page: "webinar" }); });
  });
  if (copy) {
    copy.addEventListener("click", function () {
      var label = copy.textContent;
      var ok = function () { copy.textContent = "Link copied"; setTimeout(function () { copy.textContent = label; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(shareUrl).then(ok, function () { window.prompt("Copy this link:", shareUrl); });
      else window.prompt("Copy this link:", shareUrl);
      OS.track("share", { method: "copy", page: "webinar" });
    });
  }
  if (native && navigator.share) {
    native.hidden = false;
    native.addEventListener("click", function () {
      navigator.share({ title: title, text: shareText, url: shareUrl }).catch(function () {});
      OS.track("share", { method: "native", page: "webinar" });
    });
  }
  $$("[data-calendar-file]").forEach(function (a) {
    a.addEventListener("click", function () { OS.track("calendar_add", { method: "ics", webinar: webinarId }); });
  });
})();
