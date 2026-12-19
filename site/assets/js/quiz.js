/* Optimizer Step — /webinar/quiz/: the live quiz. Opens by itself, scores on the server, links the certificate. */
(function () {
  "use strict";
  var OS = window.OS;
  if (!OS) return;
  var doc = document;
  var CFG = OS.config || {};
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var LETTERS = ["A", "B", "C", "D"];

  function $(s, scope) { return (scope || doc).querySelector(s); }
  function $$(s, scope) { return Array.prototype.slice.call((scope || doc).querySelectorAll(s)); }

  var root = $("[data-quiz]");
  if (!root) return;
  var params = new URLSearchParams(location.search);
  var webinarId = (params.get("id") || root.getAttribute("data-webinar-id") || "").slice(0, 80);
  var KEY = "os-quiz-v1:" + webinarId;

  var stateBox = $("[data-quiz-status]", root);
  var stateText = $("[data-quiz-state]", root);
  var whenText = $("[data-quiz-when]", root);
  var retry = $("[data-quiz-retry]", root);
  var form = $("[data-quiz-form]", root);
  var list = $("[data-quiz-questions]", root);
  var done = $("[data-quiz-done]", root);
  var formError = $("[data-form-error]", form);
  var submitButton = $("[data-submit]", form);

  var info = null;        // the last answer from the server
  var skew = 0;           // server clock minus this device's clock
  var shownAt = 0;        // when the questions appeared
  var timer = null;
  var ticker = null;
  var busy = false;

  function serverNow() { return Date.now() + skew; }
  function clock(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toUpperCase() + " IST";
  }
  function untilText(ms) {
    var seconds = Math.max(0, Math.round(ms / 1000));
    if (seconds < 60) return seconds + " s";
    var minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + " min";
    var hours = Math.floor(minutes / 60);
    if (hours < 48) return hours + " h " + (minutes % 60) + " min";
    return Math.floor(hours / 24) + " days";
  }
  function store(value) {
    try {
      if (value) localStorage.setItem(KEY, JSON.stringify(value));
      else localStorage.removeItem(KEY);
    } catch (e) { /* private mode: the page still works */ }
  }
  function saved() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }
  function later(fn, ms) {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  }
  function jitter(ms) { return Math.round(Math.random() * ms); }

  function showState(text, when, canRetry) {
    stateBox.hidden = false;
    stateText.textContent = text;
    whenText.textContent = when || "";
    whenText.hidden = !when;
    retry.hidden = !canRetry;
  }

  /* ---------------- Loading and the quiz window ---------------- */
  function load() {
    if (!CFG.enrollmentEndpoint || !webinarId) {
      showState("The quiz isn't available yet.", "", false);
      return;
    }
    OS.fetchJSON(CFG.enrollmentEndpoint + "?action=quiz&id=" + encodeURIComponent(webinarId), {}, 15000)
      .then(function (result) {
        if (!result || !result.ok) {
          showState((result && result.error) || "We couldn't load the quiz.", "", true);
          return;
        }
        var serverTime = Date.parse(result.now);
        if (!isNaN(serverTime)) skew = serverTime - Date.now();
        info = result;
        apply();
      })
      .catch(function () {
        showState("We couldn't reach the quiz server. Check your internet connection.", "", true);
        later(load, 20000 + jitter(10000));
      });
  }

  function apply() {
    var mine = saved();
    if (mine && mine.score !== undefined && form.hidden) { showDone(mine, true); return; }
    if (!done.hidden) return;
    clearInterval(ticker);
    if (info.state === "before") {
      var opens = Date.parse(info.opens);
      var tick = function () {
        var left = opens - serverNow();
        showState("The quiz hasn't opened yet. It opens at " + clock(info.opens) + ", during the live session.",
          left > 0 ? "Opens in " + untilText(left) + ". Keep this page open: the questions appear by themselves." : "Opening…", false);
      };
      tick();
      ticker = setInterval(tick, 1000);
      var wait = opens - serverNow();
      // Far away: look again every 10 minutes. Close to it: every minute, and right at the opening time
      // (spread over a few seconds, so hundreds of pages don't all ask at the same moment).
      later(load, wait > 1800000 ? 600000 : Math.max(4000, Math.min(60000, wait)) + jitter(6000));
      return;
    }
    if (info.state === "open") {
      if (form.hidden) openForm();
      var closes = Date.parse(info.closes);
      var closing = function () {
        if (isNaN(closes)) { whenText.textContent = ""; return; }
        var left = closes - serverNow();
        whenText.textContent = left > 0 ? "Closes at " + clock(info.closes) + " (in " + untilText(left) + ")." : "Closing now…";
      };
      stateBox.hidden = false;
      stateText.textContent = "The quiz is open. " + info.total + " questions: pick one answer for each.";
      whenText.hidden = false;
      retry.hidden = true;
      closing();
      ticker = setInterval(closing, 1000);
      // Check again in a minute (the host can close it early) or just after the closing time.
      var untilClose = isNaN(closes) ? Infinity : closes - serverNow();
      later(load, Math.min(60000, Math.max(2000, untilClose + 2000)) + jitter(3000));
      return;
    }
    closeForm();
    showState("The quiz has closed. Thank you for joining!",
      "The answers and the top 3 were announced live: they're in the replay, and everyone who registered gets the replay by email.", false);
  }

  /* ---------------- The questions ---------------- */
  function openForm() {
    list.textContent = "";
    info.questions.forEach(function (q, i) {
      var n = i + 1;
      var set = doc.createElement("fieldset");
      set.className = "field quiz-q";
      set.setAttribute("data-question", String(i));
      var legend = doc.createElement("legend");
      var num = doc.createElement("span");
      num.className = "quiz-num";
      num.textContent = String(n);
      legend.appendChild(num);
      legend.appendChild(doc.createTextNode(q.q));
      set.appendChild(legend);
      var options = doc.createElement("div");
      options.className = "quiz-options";
      q.options.forEach(function (text, j) {
        var label = doc.createElement("label");
        label.className = "quiz-option";
        var input = doc.createElement("input");
        input.type = "radio";
        input.name = "q" + n;
        input.value = String(j);
        input.setAttribute("aria-describedby", "q" + n + "-error");
        var span = doc.createElement("span");
        var letter = doc.createElement("b");
        letter.textContent = LETTERS[j];
        span.appendChild(letter);
        span.appendChild(doc.createTextNode(text));
        label.appendChild(input);
        label.appendChild(span);
        options.appendChild(label);
      });
      set.appendChild(options);
      var error = doc.createElement("p");
      error.className = "field-error";
      error.id = "q" + n + "-error";
      error.setAttribute("data-error-for", "q" + n);
      error.hidden = true;
      set.appendChild(error);
      list.appendChild(set);
    });
    form.hidden = false;
    shownAt = Date.now();
    OS.track("quiz_open", { webinar: webinarId });
  }

  function closeForm() {
    form.hidden = true;
    list.textContent = "";
  }

  function fieldError(name, message) {
    var box = $("[data-error-for='" + name + "']", form);
    var input = form.elements[name];
    if (box) { box.textContent = message; box.hidden = !message; }
    if (input && input.setAttribute) input.setAttribute("aria-invalid", message ? "true" : "false");
  }
  function generalError(message) {
    formError.textContent = message || "";
    formError.hidden = !message;
  }
  function clearErrors() {
    $$("[data-error-for]", form).forEach(function (el) { el.hidden = true; el.textContent = ""; });
    $$("[aria-invalid]", form).forEach(function (el) { el.setAttribute("aria-invalid", "false"); });
    generalError("");
  }

  function collect() {
    clearErrors();
    var email = form.elements.email.value.trim().toLowerCase();
    var firstBad = null;
    if (!EMAIL_RE.test(email)) {
      fieldError("email", "Please enter the email you registered with.");
      firstBad = form.elements.email;
    }
    var answers = [];
    $$("[data-question]", list).forEach(function (set, i) {
      var picked = $("input:checked", set);
      if (picked) { answers.push(Number(picked.value)); return; }
      answers.push(null);
      fieldError("q" + (i + 1), "Please pick an answer.");
      if (!firstBad) firstBad = $("input", set);
    });
    if (firstBad) {
      firstBad.focus();
      return null;
    }
    return { email: email, answers: answers };
  }

  function setBusy(on, label) {
    busy = on;
    submitButton.disabled = on;
    $("span", submitButton).textContent = on ? (label || "Sending…") : "Submit my answers";
  }

  function send(payload, attempt) {
    OS.fetchJSON(CFG.enrollmentEndpoint, { method: "POST", body: JSON.stringify(payload) }, 25000)
      .then(function (result) {
        if (result && result.ok && result.accepted) {
          setBusy(false);
          showDone(result, false);
          return;
        }
        if (result && result.busy && attempt < 4) {
          setBusy(true, "Busy, trying again…");
          setTimeout(function () { send(payload, attempt + 1); }, 2500 + jitter(3500));
          return;
        }
        setBusy(false);
        if (result && result.state === "closed") {
          info.state = "closed";
          apply();
          return;
        }
        var message = (result && result.error) || "Something went wrong. Please press submit again.";
        if (result && result.field === "email") { fieldError("email", message); form.elements.email.focus(); }
        else generalError(message);
        OS.track("form_error", { form: "quiz", field: (result && result.field) || "server" });
      })
      .catch(function () {
        if (attempt < 3) {
          setBusy(true, "Connection slow, trying again…");
          setTimeout(function () { send(payload, attempt + 1); }, 3000 + jitter(3000));
          return;
        }
        setBusy(false);
        generalError("We couldn't reach the quiz server. Check your internet connection and press submit again.");
        OS.track("form_error", { form: "quiz", field: "network" });
      });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (busy) return;
    var data = collect();
    if (!data) return;
    if (form.elements.website && form.elements.website.value.trim()) return;
    setBusy(true);
    send({
      kind: "quiz",
      webinar: webinarId,
      email: data.email,
      answers: data.answers,
      company: "",
      page: location.pathname,
      elapsedMs: Date.now() - (shownAt || Date.now())
    }, 1);
  });
  form.addEventListener("change", function (event) {
    var set = event.target.closest && event.target.closest("[data-question]");
    if (set) fieldError("q" + (Number(set.getAttribute("data-question")) + 1), "");
  });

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
    emailInput.addEventListener("input", function () { fieldError("email", ""); });
    suggestButton.addEventListener("click", function () {
      emailInput.value = suggestButton.textContent;
      suggestBox.hidden = true;
      emailInput.focus();
    });
  }

  /* ---------------- After submitting ---------------- */
  function showDone(result, fromMemory) {
    clearInterval(ticker);
    clearTimeout(timer);
    var heading = $("[data-done-heading]", done);
    var text = $("[data-done-text]", done);
    var scoreBox = $("[data-quiz-score]", done);
    var link = $("[data-cert-link]", done);
    var closes = info && info.closes ? clock(info.closes) : "";
    if (result.duplicate) {
      heading.textContent = "This email has already taken the quiz";
      text.textContent = "Only the first try counts, so we kept your first answers. Your certificate link comes with the replay email.";
      scoreBox.hidden = true;
      link.hidden = true;
    } else {
      heading.textContent = fromMemory ? "You've taken the quiz" : "Your answers are in!";
      $("[data-score]", done).textContent = String(result.score);
      $("[data-total]", done).textContent = String(result.total);
      scoreBox.hidden = false;
      text.textContent = info && info.state === "closed"
        ? "Your certificate of participation is ready. The right answers and the top 3 were announced live: they're in the replay."
        : "Your certificate of participation is ready. The right answers and the top 3 come live" + (closes ? " once the quiz closes at " + closes : " once the quiz closes") + ".";
      if (result.certificate) {
        link.href = "/webinar/certificate/?c=" + encodeURIComponent(result.certificate);
        link.hidden = false;
      }
    }
    closeForm();
    stateBox.hidden = true;
    done.hidden = false;
    if (!fromMemory) {
      done.focus();
      if (!result.duplicate) {
        store({ score: result.score, total: result.total, certificate: result.certificate, ts: Date.now() });
        OS.track("quiz_submit", { webinar: webinarId, score: result.score });
      }
    }
  }

  var another = $("[data-quiz-another]", done);
  if (another) {
    another.addEventListener("click", function () {
      store(null);
      done.hidden = true;
      form.reset();
      if (info) apply();
      else load();
    });
  }
  retry.addEventListener("click", function () {
    showState("Loading the quiz…", "", false);
    load();
  });

  load();
})();
