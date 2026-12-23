/* Optimizer Step — /webinar/challenge/: five real answers, right or wrong, then the registration form. */
(function () {
  "use strict";
  var OS = window.OS;
  var root = document.querySelector("[data-catch]");
  if (!OS || !root) return;

  function $(s, scope) { return (scope || root).querySelector(s); }
  var rounds = Array.prototype.slice.call(root.querySelectorAll("[data-round]"));
  var dots = $("[data-dots]").children;
  var count = $("[data-count]");
  var end = $("[data-end]");
  var score = 0;
  var started = false;

  function top() {
    var header = document.querySelector("header");
    var room = (header ? Math.max(0, header.getBoundingClientRect().bottom) : 0) + 12;
    var y = $("[data-card]").getBoundingClientRect().top;
    if (y < room || y > room + 90) window.scrollBy({ top: y - room, behavior: "smooth" });
  }

  function answer(round, i, say) {
    if (round.getAttribute("data-done")) return;
    round.setAttribute("data-done", "1");
    if (!started) { started = true; OS.track("challenge_start", { challenge: "webinar-2" }); }
    var right = round.getAttribute("data-right");
    var caught = say === right;
    if (caught) score += 1;
    round.classList.add(right === "yes" ? "is-right" : "is-wrong");
    dots[i].className = caught ? "hit" : "miss";
    $("[data-pick]", round).hidden = true;
    $("[data-verdict]", round).textContent = (caught ? "Pakad liya! " : "Is baar nahi. ") + (right === "yes" ? "AI ka jawab sahi tha." : "AI ka jawab galat tha.");
    var result = $("[data-result]", round);
    result.classList.add(caught ? "hit" : "miss");
    result.hidden = false;
    result.focus({ preventScroll: true });
    var box = result.getBoundingClientRect();
    if (box.bottom > window.innerHeight) window.scrollBy({ top: box.bottom - window.innerHeight + 16, behavior: "smooth" });
  }

  function next(i) {
    rounds[i].hidden = true;
    if (i + 1 < rounds.length) {
      rounds[i + 1].hidden = false;
      count.textContent = i + 2 + " / " + rounds.length;
      top();
      $("[data-say]", rounds[i + 1]).focus({ preventScroll: true });
      return;
    }
    count.textContent = "Aapka score";
    $("[data-score]").textContent = score;
    $("[data-line]").textContent = score === rounds.length ? "Paanchon sahi pakde. AI se ek kadam aage."
      : score === 4 ? "Achhi nazar hai. Bas ek nikal gaya."
      : score === 3 ? "Theek pakda. Do nikal gaye."
        : "AI itne confidence se bolta hai ki galti chhup jaati hai.";
    end.hidden = false;
    top();
    end.focus({ preventScroll: true });
    OS.track("challenge_done", { challenge: "webinar-2", score: score });
  }

  rounds.forEach(function (round, i) {
    $("[data-pick]", round).addEventListener("click", function (event) {
      var button = event.target.closest("[data-say]");
      if (button) answer(round, i, button.getAttribute("data-say"));
    });
    $("[data-next]", round).addEventListener("click", function () { next(i); });
  });

  var dare = $("[data-dare]");
  dare.addEventListener("click", function () {
    var url = "https://www.optimizerstep.com/webinar/challenge/?utm_source=referral&utm_medium=share&utm_campaign=ai-challenge";
    var text = "AI ke 5 jawab, maine " + score + " pe sahi pakda. Tum kitne pakad loge?";
    var label = dare.textContent;
    OS.track("share", { method: navigator.share ? "native" : "copy", page: "challenge" });
    if (navigator.share) { navigator.share({ title: "AI ki galti pakdo", text: text, url: url }).catch(function () {}); return; }
    var done = function () { dare.textContent = "Link copy ho gaya"; setTimeout(function () { dare.textContent = label; }, 2200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text + " " + url).then(done, function () { window.prompt("Ye link copy karo:", url); });
    else window.prompt("Ye link copy karo:", url);
  });
})();
