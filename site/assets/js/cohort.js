/* Optimizer Step — /cohort/: live prices and seats, the enrolment form and the Razorpay payment window. */
(function () {
  "use strict";
  var OS = window.OS;
  if (!OS) return;
  var doc = document;
  var CFG = OS.config || {};
  var KEY = "os-cohort-v1";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var CHECKOUT_JS = "https://checkout.razorpay.com/v1/checkout.js";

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
  // ?checkout=test shows the form before enrolment opens, but only while the backend uses a Razorpay test key.
  var preview = /[?&]checkout=test(&|$)/.test(location.search);
  var server = { mode: "", products: {} };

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

  function testing() { return preview && server.mode === "test"; }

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
    if (!done || done.hidden) {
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

  function loadProducts() {
    if (!CFG.enrollmentEndpoint || !ids.length) { render(); return; }
    OS.fetchJSON(CFG.enrollmentEndpoint + "?action=products&ids=" + encodeURIComponent(ids.join(",")), { method: "GET" }, 15000)
      .then(function (res) {
        if (!res || !res.ok) return;
        server.mode = res.mode || "";
        (res.products || []).forEach(function (p) { server.products[p.id] = p; });
        render();
      })
      .catch(function () { /* the page's own dates decide until the server answers */ });
  }

  /* ---------------- Choosing a seat from the cards ---------------- */
  $$("[data-pick]").forEach(function (link) {
    link.addEventListener("click", function () {
      var radio = $("input[name='product'][value='" + link.getAttribute("data-pick") + "']", form);
      if (radio && !radio.disabled) { radio.checked = true; updatePayLabel(); }
      OS.track("cta_click", { cta: "cohort-pick", product: link.getAttribute("data-pick") });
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
        : "Please enter your WhatsApp number.");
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

  /* ---------------- Razorpay ---------------- */
  var checkoutPromise = null;
  function loadCheckout() {
    if (window.Razorpay) return Promise.resolve();
    if (checkoutPromise) return checkoutPromise;
    checkoutPromise = new Promise(function (resolve, reject) {
      var s = doc.createElement("script");
      var timer = setTimeout(function () { reject(new Error("timeout")); }, 20000);
      s.src = CHECKOUT_JS;
      s.async = true;
      s.onload = function () { clearTimeout(timer); if (window.Razorpay) resolve(); else reject(new Error("no Razorpay")); };
      s.onerror = function () { clearTimeout(timer); reject(new Error("blocked")); };
      doc.head.appendChild(s);
    }).catch(function (err) { checkoutPromise = null; throw err; });
    return checkoutPromise;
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

  function showDone(order, data, paymentId, pending) {
    setBusy("");
    var first = firstName(data.name);
    var heading = $("[data-done-heading]", done);
    var text = $("[data-done-text]", done);
    var payment = $("[data-done-payment]", done);
    var from = done.getAttribute("data-from") || "admin@optimizerstep.com";
    if (heading) heading.textContent = (order.test ? "Test payment done, " : "You're in, ") + first + "!";
    if (text) {
      text.textContent = pending
        ? "Razorpay has your payment and we're confirming it. Your confirmation email from " + from + " arrives within 30 minutes."
        : "Your confirmation is on its way from " + from + ". The Meet link, the setup steps and the WhatsApp group come by email before Session 1.";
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
    var payload = {
      kind: "order",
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
    // Start loading Razorpay's script while the order is being made.
    var scriptReady = loadCheckout();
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
        return scriptReady.then(function () { openCheckout(order, data); }, function () {
          setBusy("");
          generalError("Razorpay's payment window didn't load. Check your connection, or switch off an ad blocker for this page, and try again.");
          OS.track("form_error", { form: "cohort", field: "razorpay-script" });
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
})();
