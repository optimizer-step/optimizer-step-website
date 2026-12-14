/* Optimizer Step — /webinar/certificate/: shows a certificate of participation from its code, to print or add to LinkedIn. */
(function () {
  "use strict";
  var OS = window.OS;
  if (!OS) return;
  var doc = document;
  var CFG = OS.config || {};

  function $(s, scope) { return (scope || doc).querySelector(s); }

  var status = $("[data-cert-status]");
  var sheet = $("[data-cert]");
  var actions = $("[data-cert-actions]");
  if (!status || !sheet) return;
  var code = (new URLSearchParams(location.search).get("c") || "").trim().toUpperCase();

  function say(text) {
    status.hidden = false;
    $("p", status).textContent = text;
  }

  if (!/^OS[A-HJ-NP-Z2-9]{8}$/.test(code)) {
    say("Open this page from the link in your quiz result or your email. The link ends in your certificate ID, which starts with OS.");
    return;
  }
  if (!CFG.enrollmentEndpoint) {
    say("Certificates aren't available yet.");
    return;
  }

  var pageUrl = location.origin + "/webinar/certificate/?c=" + code;

  function render(c) {
    $("[data-cert-name]").textContent = c.name;
    $("[data-cert-name]").classList.toggle("is-long", c.name.length > 26);
    $("[data-cert-title]").textContent = c.title;
    $("[data-cert-date]").textContent = c.date;
    $("[data-cert-code]").textContent = c.code;
    doc.title = "Certificate of participation: " + c.name + " | Optimizer Step";
    status.hidden = true;
    sheet.hidden = false;
    actions.hidden = false;

    var issued = new Date(c.start);
    var certName = "Certificate of participation: " + c.title;
    var linkedIn = $("[data-cert-linkedin]");
    linkedIn.href = "https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME" +
      "&name=" + encodeURIComponent(certName) +
      "&organizationName=" + encodeURIComponent("Optimizer Step") +
      (isNaN(issued) ? "" : "&issueYear=" + issued.getFullYear() + "&issueMonth=" + (issued.getMonth() + 1)) +
      "&certUrl=" + encodeURIComponent(pageUrl) +
      "&certId=" + encodeURIComponent(c.code);
    var share = $("[data-cert-share]");
    share.href = "https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent(pageUrl);
    linkedIn.addEventListener("click", function () { OS.track("certificate_linkedin", { method: "profile" }); });
    share.addEventListener("click", function () { OS.track("certificate_linkedin", { method: "post" }); });
  }

  $("[data-cert-print]").addEventListener("click", function () {
    OS.track("certificate_print", {});
    window.print();
  });
  var copy = $("[data-cert-copy]");
  copy.addEventListener("click", function () {
    var label = copy.textContent;
    var ok = function () { copy.textContent = "Link copied"; setTimeout(function () { copy.textContent = label; }, 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(pageUrl).then(ok, function () { window.prompt("Copy this link:", pageUrl); });
    else window.prompt("Copy this link:", pageUrl);
  });

  function load(attempt) {
    OS.fetchJSON(CFG.enrollmentEndpoint + "?action=certificate&code=" + encodeURIComponent(code), {}, 15000)
      .then(function (result) {
        if (result && result.ok) render(result);
        else say((result && result.error) || "We could not find this certificate. Please check the link.");
      })
      .catch(function () {
        if (attempt < 2) { setTimeout(function () { load(attempt + 1); }, 4000); return; }
        say("We couldn't reach the server. Check your internet connection and reload the page.");
      });
  }
  load(1);
})();
