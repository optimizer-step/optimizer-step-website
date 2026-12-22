/* Optimizer Step — /cohort/: live prices and seats, the enrolment form and the Razorpay or Cashfree payment window. */
(function () {
  "use strict";
  var OS = window.OS;
  if (!OS) return;
  var doc = document;
  var CFG = OS.config || {};
  var KEY = "os-cohort-v1";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var CF_KEY = "os-cohort-cf";
  var SCRIPTS = {
    razorpay: { src: "https://checkout.razorpay.com/v1/checkout.js", global: "Razorpay", name: "Razorpay" },
    cashfree: { src: "https://sdk.cashfree.com/js/v3/cashfree.js", global: "Cashfree", name: "Cashfree" }
  };

  function $(s, scope) { return (scope || doc).querySelector(s); }
  function $$(s, scope) { return Array.prototype.slice.call((scope || doc).querySelectorAll(s)); }
  function firstName(name) { return String(name || "").trim().split(/\s+/)[0].slice(0, 40); }
  function inr(n) { return "₹" + Number(n).toLocaleString("en-IN"); }
  function cookie(name) {
    var match = doc.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]).slice(0, 300) : "";
  }

  var card = $("[data-cohort]");
  var form = $("form[data-enrol-form]");
  var done = $("[data-enrol-done]");
  var wait = $("[data-enrol-wait]");
  if (!card || !form) return;
  var ids = (card.getAttribute("data-products") || "").split(",").filter(Boolean);
  var opensAt = Date.parse(card.getAttribute("data-opens") || "");
  var closesAt = Date.parse(card.getAttribute("data-closes") || "");
  // ?checkout=test shows the form before enrolment opens and offers only gateways that use a test key.
  var preview = /[?&]checkout=test(&|$)/.test(location.search);
  var server = { mode: "", gateways: [], products: {} };

  function whenText(ms) {
    try {
      return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
        .format(new Date(ms)) + " IST";
    } catch (e) { return new Date(ms).toString(); }
  }

  /* ---------------- Prices, seats and whether the form shows ---------------- */
  function productState(id) {
    var p = server.products[id];
    if (p) return p.state;
    var now = Date.now();
    if (!isNaN(opensAt) && now < opensAt) return "before";
    if (!isNaN(closesAt) && now > closesAt) return "closed";
    return "open";
  }

  // Real counts from the Payments sheet: "8 seats" until someone pays, then "5 of 8 seats left".
  function seatsText(p) {
    if (!p || p.left == null) return "";
    if (p.state === "full" || p.left === 0) return "All seats taken";
    var own = p.seats || Infinity;
    var shared = p.group_seats || Infinity;
    var total = Math.min(own, shared);
    if (!isFinite(total)) return "";
    if (p.left < total) return p.left + " of " + total + " seats left";
    return total + (own < shared ? " seats" : " seats in the cohort");
  }

  // The ways to pay this page offers: live gateways normally, test gateways on ?checkout=test.
  function usable() {
    return server.gateways.filter(function (g) { return preview ? g.mode === "test" : g.mode === "live"; })
      .map(function (g) { return g.id; });
  }

  function testing() { return preview && usable().length > 0; }

  function renderGateways() {
    var box = $("[data-gateway-pick]", form);
    if (!box) return;
    var ids = usable();
    $$("input[name='gateway']", box).forEach(function (r) {
      var on = ids.indexOf(r.value) >= 0;
      r.disabled = !on;
      r.closest("label").hidden = !on;
      if (!on) r.checked = false;
    });
    var picked = $("input[name='gateway']:checked", box);
    if (!picked && ids.length) {
      var first = $("input[name='gateway'][value='" + ids[0] + "']", box);
      if (first) first.checked = true;
    }
    box.hidden = ids.length < 2;
    var names = $("[data-gateway-names]", form);
    if (names && ids.length === 1) names.textContent = "Secured by " + SCRIPTS[ids[0]].name;
  }

  function chosenGateway() {
    var picked = $("input[name='gateway']:checked:not(:disabled)", form);
    return picked ? picked.value : (usable()[0] || "");
  }

  function render() {
    ids.forEach(function (id) {
      var p = server.products[id];
      if (!p) return;
      $$("[data-price-for='" + id + "']").forEach(function (el) { el.textContent = inr(p.price); });
      if (p.founding_price) $$("[data-founding-price-for='" + id + "']").forEach(function (el) { el.textContent = inr(p.founding_price); });
      $$("[data-seats-for='" + id + "']").forEach(function (el) { el.textContent = seatsText(p); });
      var radio = $("input[name='product'][value='" + id + "']", form);
      if (radio) {
        radio.setAttribute("data-price", String(p.price));
        radio.disabled = p.state === "full" && !testing();
        if (radio.disabled && radio.checked) {
          var other = $$("input[name='product']", form).filter(function (r) { return !r.disabled; })[0];
          if (other) other.checked = true;
        }
      }
    });
    var states = ids.map(productState);
    var open = states.indexOf("open") >= 0 || testing();
    var status = $("[data-enrol-status]");
    if (status && !open) {
      var first = server.products[ids[0]];
      if (states.every(function (s) { return s === "full"; })) {
        status.textContent = "All seats in this cohort are taken. Email admin@optimizerstep.com to hear about the next one first.";
      } else if (states.indexOf("closed") >= 0 && states.indexOf("before") < 0) {
        status.textContent = "Enrolment for this cohort has closed. Email admin@optimizerstep.com to hear about the next one first.";
      } else if (first && first.opens && Date.parse(first.opens) !== opensAt) {
        // The sheet moved the opening time: say the new one instead of the page's.
        status.textContent = "Enrolment opens " + whenText(Date.parse(first.opens)) + ".";
      }
    }
    var banner = $("[data-test-banner]");
    if (banner) banner.hidden = !testing();
    renderGateways();
    // Never take the form away from someone who is in the middle of paying.
    if ((!done || done.hidden) && !form.getAttribute("data-busy")) {
      form.hidden = !open;
      if (wait) wait.hidden = open;
    }
    updatePayLabel();
  }

  function selected() { return $("input[name='product']:checked", form); }

  function updatePayLabel() {
    var label = $("[data-pay-label]", form);
    var radio = selected();
    if (!label || !radio || form.getAttribute("data-busy")) return;
    label.textContent = "Pay " + inr(radio.getAttribute("data-price")) + " securely";
  }

  // When enrolment opens (or closes) while the page is already open, ask the server again so the payment form
  // appears without a reload. The answer can be 30 seconds old and this device's clock can be off, so once the
  // time has come it asks every few seconds until the server agrees. The random part spreads out a full webinar.
  // After two minutes of asking it slows down to once a minute, for a device whose clock is simply wrong.
  var recheck = 0;
  var overdue = 0;
  function scheduleRecheck() {
    clearTimeout(recheck);
    if (preview || (done && !done.hidden)) return;
    var now = Date.now();
    var times = [];
    ids.forEach(function (id) {
      var p = server.products[id] || {};
      var state = productState(id);
      var at = state === "before" ? (p.opens ? Date.parse(p.opens) : opensAt)
        : state === "open" ? (p.closes ? Date.parse(p.closes) : closesAt) : NaN;
      if (!isNaN(at)) times.push(at);
    });
    if (!times.length) return;
    var wait = Math.min.apply(null, times) - now;
    overdue = wait > 0 ? 0 : overdue + 1;
    var delay = wait > 0 ? wait + 500 + Math.random() * 3000 : overdue <= 12 ? 8000 + Math.random() * 4000 : 60000;
    recheck = setTimeout(loadProducts, Math.min(delay, 30 * 60000));
  }

  doc.addEventListener("visibilitychange", function () {
    // Phones pause timers in the background: check at once when the buyer comes back to the page.
    if (doc.visibilityState === "visible" && form.hidden && (!done || done.hidden)) loadProducts();
  });

  function loadProducts() {
    if (!CFG.enrollmentEndpoint || !ids.length) { render(); return; }
    OS.fetchJSON(CFG.enrollmentEndpoint + "?action=products&ids=" + encodeURIComponent(ids.join(",")), { method: "GET" }, 15000)
      .then(function (res) {
        if (!res || !res.ok) return;
        server.mode = res.mode || "";
        // An older backend only says its Razorpay mode.
        server.gateways = res.gateways || (res.mode && res.mode !== "off" ? [{ id: "razorpay", mode: res.mode }] : []);
        (res.products || []).forEach(function (p) { server.products[p.id] = p; });
        render();
      })
      .catch(function () { /* the page's own dates decide until the server answers */ })
      .then(scheduleRecheck);
  }

  /* ---------------- Choosing a seat from the cards ---------------- */
  $$("[data-pick]").forEach(function (link) {
    link.addEventListener("click", function () {
      var radio = $("input[name='product'][value='" + link.getAttribute("data-pick") + "']", form);
      if (radio && !radio.disabled) { radio.checked = true; updatePayLabel(); }
      OS.track("cta_click", { location: "cohort-pick", product: link.getAttribute("data-pick") });
    });
  });
  $$("input[name='product']", form).forEach(function (r) { r.addEventListener("change", updatePayLabel); });

  /* ---------------- This browser paid before ---------------- */
  var note = $("[data-enrol-note]", form);
  var previous = OS.store.get("localStorage", KEY);
  if (note && previous && previous.first) {
    note.textContent = "This browser already enrolled " + previous.first + ". Enrolling someone else? Go ahead.";
    note.hidden = false;
  }

  /* ---------------- Validation ---------------- */
  function normalisePhone(raw) {
    var text = String(raw || "").trim();
    var plus = text.charAt(0) === "+" || text.indexOf("00") === 0;
    var digits = text.replace(/\D/g, "");
    if (text.indexOf("00") === 0) digits = digits.slice(2);
    if (!plus) {
      if (digits.length === 11 && digits.charAt(0) === "0") digits = digits.slice(1);
      if (digits.length === 12 && digits.indexOf("91") === 0) digits = digits.slice(2);
      return /^[6-9]\d{9}$/.test(digits) ? "+91" + digits : "";
    }
    if (digits.indexOf("91") === 0) return /^91[6-9]\d{9}$/.test(digits) ? "+" + digits : "";
    return /^[1-9]\d{7,14}$/.test(digits) ? "+" + digits : "";
  }

  function fieldError(name, message) {
    var input = form.elements[name];
    var box = $("[data-error-for='" + name + "']", form);
    if (input && input.setAttribute) input.setAttribute("aria-invalid", message ? "true" : "false");
    if (box) { box.textContent = message || ""; box.hidden = !message; }
  }

  function generalError(message) {
    var box = $("[data-form-error]", form);
    if (!box) return;
    box.textContent = message || "";
    box.hidden = !message;
  }

  function validate() {
    ["name", "email", "phone", "terms", "product"].forEach(function (n) { fieldError(n, ""); });
    generalError("");
    var name = form.elements.name.value.trim().replace(/\s+/g, " ");
    var email = form.elements.email.value.trim().toLowerCase();
    var phone = normalisePhone(form.elements.phone.value);
    var product = selected();
    var firstInvalid = null;
    if (!product) { fieldError("product", "Please choose a seat."); firstInvalid = $("input[name='product']", form); }
    if (name.length < 2) { fieldError("name", "Please enter your name."); firstInvalid = firstInvalid || form.elements.name; }
    if (!EMAIL_RE.test(email)) { fieldError("email", "Please enter a valid email address, like you@gmail.com."); firstInvalid = firstInvalid || form.elements.email; }
    if (!phone) {
      fieldError("phone", form.elements.phone.value.trim()
        ? "Please check the number: 10 digits for India, or + and the country code."
        : "Please enter your mobile number.");
      firstInvalid = firstInvalid || form.elements.phone;
    }
    if (!form.elements.terms.checked) { fieldError("terms", "Please tick the box to accept the terms and refund policy."); firstInvalid = firstInvalid || form.elements.terms; }
    if (firstInvalid) {
      firstInvalid.focus();
      OS.track("form_error", { form: "cohort", field: firstInvalid.name });
      return null;
    }
    return { name: name, email: email, phone: phone, product: product.value, productName: product.getAttribute("data-name") || product.value };
  }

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

  /* ---------------- Conversion tracking (never for test payments) ---------------- */
  function items(order) {
    return [{ item_id: order.product, item_name: order.description, price: order.price, quantity: 1 }];
  }

  function trackCheckout(order) {
    if (order.test) return;
    try {
      if (typeof window.gtag === "function") window.gtag("event", "begin_checkout", { currency: "INR", value: order.price, items: items(order) });
      if (typeof window.fbq === "function") {
        window.fbq("track", "InitiateCheckout", { content_ids: [order.product], content_type: "product", value: order.price, currency: "INR", num_items: 1 },
          { eventID: "checkout-" + order.order_id });
      }
    } catch (e) { /* tracking must never break the payment */ }
  }

  function trackPurchase(order, paymentId) {
    if (order.test) return;
    try {
      if (typeof window.gtag === "function") {
        window.gtag("event", "purchase", { transaction_id: paymentId, currency: "INR", value: order.price, items: items(order) });
      }
      // The server sends the same Purchase with the same event id, so Meta counts it once.
      if (typeof window.fbq === "function") {
        window.fbq("track", "Purchase", { content_ids: [order.product], content_type: "product", content_name: order.description, value: order.price, currency: "INR", num_items: 1 },
          { eventID: "purchase-" + paymentId });
      }
      if (typeof window.clarity === "function") window.clarity("event", "purchase");
    } catch (e) { /* ignore */ }
  }

  /* ---------------- The payment window's script ---------------- */
  var loading = {};
  function loadCheckout(gateway) {
    var info = SCRIPTS[gateway] || SCRIPTS.razorpay;
    if (window[info.global]) return Promise.resolve();
    if (loading[gateway]) return loading[gateway];
    loading[gateway] = new Promise(function (resolve, reject) {
      var s = doc.createElement("script");
      var timer = setTimeout(function () { reject(new Error("timeout")); }, 20000);
      s.src = info.src;
      s.async = true;
      s.onload = function () { clearTimeout(timer); if (window[info.global]) resolve(); else reject(new Error("no " + info.name)); };
      s.onerror = function () { clearTimeout(timer); reject(new Error("blocked")); };
      doc.head.appendChild(s);
    }).catch(function (err) { loading[gateway] = null; throw err; });
    return loading[gateway];
  }

  function setBusy(text) {
    var button = $("[data-submit]", form);
    if (!button) return;
    if (text) {
      form.setAttribute("data-busy", "1");
      button.disabled = true;
      if (!button.getAttribute("data-original")) button.setAttribute("data-original", button.innerHTML);
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span><span></span>';
      button.lastChild.textContent = text;
    } else {
      form.removeAttribute("data-busy");
      button.disabled = false;
      if (button.getAttribute("data-original")) button.innerHTML = button.getAttribute("data-original");
      button.removeAttribute("data-original");
      updatePayLabel();
    }
  }

  function openCheckout(order, data) {
    var finished = false;
    var options = {
      key: order.key_id,
      amount: order.amount,
      currency: order.currency || "INR",
      order_id: order.order_id,
      name: "Optimizer Step",
      description: order.description,
      image: "https://www.optimizerstep.com/assets/img/icon-192.png",
      prefill: order.prefill || { name: data.name, email: data.email, contact: data.phone },
      notes: { product: order.product },
      theme: { color: "#6b4fe3" },
      handler: function (response) { finished = true; confirmPayment(response, order, data); },
      modal: {
        confirm_close: true,
        ondismiss: function () {
          if (finished) return;
          setBusy("");
          generalError("The payment wasn't completed, so nothing was charged. You can try again whenever you're ready.");
          OS.track("checkout_closed", { product: order.product });
        }
      }
    };
    var rz = new window.Razorpay(options);
    rz.on("payment.failed", function (response) {
      var reason = response && response.error ? (response.error.reason || response.error.code || "") : "";
      OS.track("payment_failed", { product: order.product, reason: String(reason).slice(0, 60) });
    });
    rz.open();
    trackCheckout(order);
  }

  function confirmPayment(response, order, data) {
    setBusy("Confirming your payment...");
    var payload = {
      kind: "payment",
      order_id: response.razorpay_order_id,
      payment_id: response.razorpay_payment_id,
      signature: response.razorpay_signature
    };
    OS.fetchJSON(CFG.enrollmentEndpoint, { method: "POST", body: JSON.stringify(payload) }, 30000)
      .then(function (result) {
        if (result && result.ok && result.paid) { showDone(order, data, response.razorpay_payment_id, false); return; }
        if (result && result.pending) { showDone(order, data, response.razorpay_payment_id, true); return; }
        setBusy("");
        generalError((result && result.error) || ("We couldn't confirm the payment. Please email admin@optimizerstep.com with your payment ID: " + response.razorpay_payment_id));
        OS.track("form_error", { form: "cohort", field: "verify" });
      })
      .catch(function () {
        // Razorpay has taken the payment; the server's 10-minute check will record it and send the email.
        showDone(order, data, response.razorpay_payment_id, true);
      });
  }

  /* ---------------- Cashfree ---------------- */
  function openCashfree(order, data) {
    var cashfree = window.Cashfree({ mode: order.cf_mode === "production" ? "production" : "sandbox" });
    // If the window has to leave the page (some in-app browsers), the return URL brings the buyer back here.
    OS.store.set("sessionStorage", CF_KEY, { order: order, name: data.name, ts: Date.now() });
    trackCheckout(order);
    cashfree.checkout({ paymentSessionId: order.payment_session_id, redirectTarget: "_modal" }).then(function (result) {
      if (result && result.redirect && !result.paymentDetails) return;
      confirmCashfree(order, data);
    }, function () { confirmCashfree(order, data); });
  }

  // Cashfree's window only says it closed; the server asks Cashfree whether the order was paid.
  function confirmCashfree(order, data) {
    setBusy("Checking your payment...");
    OS.fetchJSON(CFG.enrollmentEndpoint, { method: "POST", body: JSON.stringify({ kind: "cfpayment", order_id: order.order_id }) }, 30000)
      .then(function (result) {
        if (result && result.ok && result.paid) {
          OS.store.remove("sessionStorage", CF_KEY);
          if (order.price == null) order.price = result.amount;
          if (order.test == null) order.test = Boolean(result.test);
          if (!order.product) order.product = result.product;
          showDone(order, data, result.payment_id, false);
          return;
        }
        setBusy("");
        generalError((result && result.error) || "We couldn't confirm the payment. If money left your account, email admin@optimizerstep.com.");
        OS.track(result && result.unpaid ? "checkout_closed" : "form_error", { form: "cohort", product: order.product, field: "verify" });
      })
      .catch(function () {
        setBusy("");
        generalError("We couldn't reach our server to check the payment. If money left your account, your confirmation email arrives within 30 minutes.");
      });
  }

  // Back from Cashfree's own page: ?cf_order=... names the order to check.
  function cashfreeLanding() {
    var match = location.search.match(/[?&]cf_order=(cf-[A-Za-z0-9_-]+)/);
    if (!match || !CFG.enrollmentEndpoint) return;
    var saved = OS.store.get("sessionStorage", CF_KEY) || {};
    var order = saved.order && saved.order.order_id === match[1] ? saved.order : { order_id: match[1], price: null, test: null, product: "" };
    try { history.replaceState(null, "", location.pathname + (preview ? "?checkout=test" : "") + location.hash); } catch (e) { /* ignore */ }
    confirmCashfree(order, { name: saved.name || "" });
  }

  function showDone(order, data, paymentId, pending) {
    setBusy("");
    var first = firstName(data.name);
    var heading = $("[data-done-heading]", done);
    var text = $("[data-done-text]", done);
    var payment = $("[data-done-payment]", done);
    var from = done.getAttribute("data-from") || "admin@optimizerstep.com";
    if (heading) heading.textContent = (order.test ? "Test payment done" : "You're in") + (first ? ", " + first : "") + "!";
    if (text) {
      text.textContent = pending
        ? "Your payment went through and we're confirming it. Your confirmation email from " + from + " arrives within 30 minutes."
        : "Your confirmation is on its way from " + from + ". The Meet link and the setup steps come by email before Session 1.";
    }
    if (payment) payment.textContent = (order.test ? "Test mode, nothing charged. " : "") + "Paid " + inr(order.price) + (order.founding ? " (founding price)" : "") + " · Payment ID " + paymentId;
    form.hidden = true;
    card.classList.add("is-done");
    done.hidden = false;
    done.focus();
    if (!order.test) OS.store.set("localStorage", KEY, { first: first, product: order.product, ts: Date.now() });
    trackPurchase(order, paymentId);
  }

  /* ---------------- Submit ---------------- */
  function submit(event) {
    event.preventDefault();
    if (form.getAttribute("data-busy")) return;
    var honeypot = form.elements.company && form.elements.company.value.trim();
    var data = validate();
    if (!data || honeypot) return;
    if (!CFG.enrollmentEndpoint) { generalError("Payments open very soon. Please check back in a few minutes."); return; }
    var openedAt = Number(form.getAttribute("data-opened-at")) || Date.now();
    var gateway = chosenGateway();
    var payload = {
      kind: "order",
      gateway: gateway,
      product: data.product,
      name: data.name,
      email: data.email,
      phone: data.phone,
      terms: true,
      preview: preview,
      company: "",
      page: location.pathname,
      device: /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? "mobile" : "desktop",
      elapsedMs: Date.now() - openedAt,
      attribution: OS.attribution ? OS.attribution() : {},
      meta: { fbp: cookie("_fbp"), fbc: cookie("_fbc"), url: location.href.slice(0, 500), ua: navigator.userAgent.slice(0, 400) }
    };
    setBusy("Opening the payment window...");
    // Start loading the payment window's script while the order is being made.
    var scriptReady = loadCheckout(gateway || "razorpay");
    scriptReady.catch(function () {});
    OS.fetchJSON(CFG.enrollmentEndpoint, { method: "POST", body: JSON.stringify(payload) }, 25000)
      .then(function (order) {
        if (!order || !order.ok || !order.order_id) {
          setBusy("");
          var message = (order && order.error) || "Something went wrong. Please try again.";
          if (order && order.field && form.elements[order.field]) fieldError(order.field, message);
          else generalError(message);
          OS.track("form_error", { form: "cohort", field: (order && order.field) || "server" });
          if (order && /opens|closed|taken/i.test(message)) loadProducts();
          return;
        }
        var used = order.gateway || "razorpay";
        var ready = used === (gateway || "razorpay") ? scriptReady : loadCheckout(used);
        return ready.then(function () {
          if (used === "cashfree") openCashfree(order, data);
          else openCheckout(order, data);
        }, function () {
          setBusy("");
          generalError(SCRIPTS[used].name + "'s payment window didn't load. Check your connection, or switch off an ad blocker for this page, and try again.");
          OS.track("form_error", { form: "cohort", field: used + "-script" });
        });
      })
      .catch(function () {
        setBusy("");
        generalError("We couldn't reach our server. Check your internet connection and try again.");
        OS.track("form_error", { form: "cohort", field: "network" });
      });
  }

  form.setAttribute("data-opened-at", String(Date.now()));
  form.addEventListener("submit", submit);
  var started = false;
  form.addEventListener("input", function () {
    if (started) return;
    started = true;
    OS.track("form_start", { form: "cohort" });
  });

  render();
  loadProducts();
  cashfreeLanding();
})();
