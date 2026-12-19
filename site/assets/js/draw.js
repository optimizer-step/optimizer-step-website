/* Draw a digit: the webinar's 1-neighbour model, run in the browser.
   A drawing becomes 64 numbers the way the train images were made: the digit fills a
   32 x 32 box top to bottom, centred, then each 4 x 4 block counts its inked pixels (0 to 16). */
(function () {
  "use strict";

  var root = document.querySelector("[data-draw]");
  if (!root || !window.OS_DIGITS) return;

  var SIZE = 32;            // the box each digit fills, in pixels
  var BLOCK = 4;            // 32 / 4 = 8 blocks a side
  var INK = 310;            // inked pixels in a typical train image
  var MAX_WIDTH = 23;       // train digits are rarely wider than this
  var CODES = "0123456789abcdefg";

  var labels = window.OS_DIGITS.labels;
  var count = labels.length;
  var train = new Uint8Array(count * 64);
  var text = window.OS_DIGITS.pixels;
  for (var i = 0; i < train.length; i++) train[i] = CODES.indexOf(text.charAt(i));

  var pad = root.querySelector("[data-draw-pad]");
  var hint = root.querySelector("[data-draw-hint]");
  var guessLine = root.querySelector("[data-draw-guess]");
  var mine = root.querySelector("[data-draw-mine]");
  var near = root.querySelector("[data-draw-near]");
  var nearLabel = root.querySelector("[data-draw-near-label]");
  var numbers = root.querySelector("[data-draw-numbers]");
  var ctx = pad.getContext("2d");
  var strokes = [];
  var current = null;

  function makeGrid(el, withNumbers) {
    el.textContent = "";
    for (var k = 0; k < 64; k++) {
      var cell = document.createElement("span");
      if (withNumbers) cell.textContent = "0";
      el.appendChild(cell);
    }
  }

  function paintGrid(el, pixels) {
    var cells = el.children;
    for (var k = 0; k < 64; k++) {
      var v = pixels ? pixels[k] : 0;
      var shade = Math.round(v / 16 * 255);
      cells[k].style.backgroundColor = "rgb(" + shade + "," + shade + "," + shade + ")";
      cells[k].style.color = v > 8 ? "#0f1115" : "#e9ecef";
      if (cells[k].textContent !== "") cells[k].textContent = String(v);
    }
  }

  function penWidth() { return pad.width * 0.065; }

  function resize() {
    var ratio = window.devicePixelRatio || 1;
    var side = Math.round(pad.clientWidth * ratio);
    if (pad.width !== side) { pad.width = side; pad.height = side; }
    redraw();
  }

  function redraw() {
    ctx.clearRect(0, 0, pad.width, pad.height);
    ctx.strokeStyle = getComputedStyle(pad).color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = penWidth();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    strokes.forEach(function (stroke) {
      ctx.beginPath();
      ctx.moveTo(stroke[0].x * pad.width, stroke[0].y * pad.height);
      if (stroke.length === 1) ctx.lineTo(stroke[0].x * pad.width + 0.01, stroke[0].y * pad.height);
      for (var k = 1; k < stroke.length; k++) ctx.lineTo(stroke[k].x * pad.width, stroke[k].y * pad.height);
      ctx.stroke();
    });
  }

  function point(event) {
    var rect = pad.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
    };
  }

  pad.addEventListener("pointerdown", function (event) {
    event.preventDefault();
    try { pad.setPointerCapture(event.pointerId); } catch (err) { /* keeps drawing without capture */ }
    current = [point(event)];
    strokes.push(current);
    hint.hidden = true;
    redraw();
  });

  pad.addEventListener("pointermove", function (event) {
    if (!current) return;
    event.preventDefault();
    var events = event.getCoalescedEvents ? event.getCoalescedEvents() : [event];
    if (!events.length) events = [event];
    ctx.strokeStyle = getComputedStyle(pad).color;
    ctx.lineWidth = penWidth();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    events.forEach(function (e) {
      var last = current[current.length - 1];
      var p = point(e);
      current.push(p);
      ctx.beginPath();
      ctx.moveTo(last.x * pad.width, last.y * pad.height);
      ctx.lineTo(p.x * pad.width, p.y * pad.height);
      ctx.stroke();
    });
  });

  function finish() {
    if (!current) return;
    current = null;
    guess();
  }
  pad.addEventListener("pointerup", finish);
  pad.addEventListener("pointercancel", finish);

  root.querySelector("[data-draw-clear]").addEventListener("click", function () {
    strokes = [];
    current = null;
    hint.hidden = false;
    redraw();
    show(null);
  });

  // Distance from (px, py) to the segment a-b, squared.
  function segmentDistance(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var length = dx * dx + dy * dy;
    var t = length ? ((px - ax) * dx + (py - ay) * dy) / length : 0;
    t = Math.max(0, Math.min(1, t));
    var ex = ax + t * dx - px, ey = ay + t * dy - py;
    return ex * ex + ey * ey;
  }

  // Inked pixels of the 32 x 32 box for strokes already placed in it, drawn `thick` pixels wide.
  function rasterize(placed, thick) {
    var bitmap = new Uint8Array(SIZE * SIZE);
    var r = thick / 2, r2 = r * r;
    function ink(a, b) {
      var c0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - r - 0.5));
      var c1 = Math.min(SIZE - 1, Math.ceil(Math.max(a.x, b.x) + r - 0.5));
      var r0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - r - 0.5));
      var r1 = Math.min(SIZE - 1, Math.ceil(Math.max(a.y, b.y) + r - 0.5));
      for (var row = r0; row <= r1; row++) {
        for (var col = c0; col <= c1; col++) {
          var at = row * SIZE + col;
          if (!bitmap[at] && segmentDistance(col + 0.5, row + 0.5, a.x, a.y, b.x, b.y) <= r2) bitmap[at] = 1;
        }
      }
    }
    placed.forEach(function (line) {
      if (line.length === 1) ink(line[0], line[0]);
      for (var k = 1; k < line.length; k++) ink(line[k - 1], line[k]);
    });
    return bitmap;
  }

  function toPixels(drawn) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    drawn.forEach(function (stroke) {
      stroke.forEach(function (p) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      });
    });
    var w = maxX - minX, h = maxY - minY;
    if (!isFinite(w) || (w < 0.01 && h < 0.01)) return null;

    var thick = 4, bitmap = null;
    for (var round = 0; round < 5; round++) {
      var sy = h > 0.01 ? (SIZE - thick) / h : 0;
      var sx = sy;
      if (w * sx > MAX_WIDTH - thick || sy === 0) sx = (MAX_WIDTH - thick) / Math.max(w, 0.01);
      var cx = (minX + maxX) / 2;
      var top = sy === 0 ? SIZE / 2 : thick / 2;
      var placed = drawn.map(function (stroke) {
        var out = [];
        stroke.forEach(function (p) {
          var q = { x: SIZE / 2 + (p.x - cx) * sx, y: top + (p.y - minY) * sy };
          var last = out[out.length - 1];
          if (!last || Math.abs(q.x - last.x) + Math.abs(q.y - last.y) > 0.3) out.push(q);
        });
        return out;
      });
      bitmap = rasterize(placed, thick);
      var inked = 0;
      for (var k = 0; k < bitmap.length; k++) inked += bitmap[k];
      if (round === 4 || !inked) break;
      var next = Math.max(2, Math.min(11, thick * INK / inked));
      if (Math.abs(next - thick) < 0.05) break;
      thick = next;
    }

    var pixels = new Array(64);
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var sum = 0;
        for (var y = 0; y < BLOCK; y++) {
          for (var x = 0; x < BLOCK; x++) sum += bitmap[(r * BLOCK + y) * SIZE + c * BLOCK + x];
        }
        pixels[r * 8 + c] = sum;
      }
    }
    return pixels;
  }

  // The 1-neighbour model: the train image with the smallest distance wins.
  function closest(pixels) {
    var best = Infinity, place = -1;
    for (var n = 0; n < count; n++) {
      var d = 0, base = n * 64;
      for (var k = 0; k < 64; k++) {
        var diff = pixels[k] - train[base + k];
        d += diff * diff;
      }
      if (d < best) { best = d; place = n; }
    }
    return place;
  }

  function show(pixels) {
    if (!pixels) {
      guessLine.innerHTML = "Draw a digit, 0 to 9";
      paintGrid(mine, null);
      paintGrid(near, null);
      paintGrid(numbers, null);
      nearLabel.textContent = "closest train image";
      return;
    }
    var place = closest(pixels);
    var answer = labels.charAt(place);
    var train64 = Array.prototype.slice.call(train, place * 64, place * 64 + 64);
    guessLine.innerHTML = "Guess: <strong>" + answer + "</strong>";
    paintGrid(mine, pixels);
    paintGrid(near, train64);
    paintGrid(numbers, pixels);
    nearLabel.textContent = "closest train image: " + answer;
  }

  function guess() {
    show(strokes.length ? toPixels(strokes) : null);
  }

  makeGrid(mine, false);
  makeGrid(near, false);
  makeGrid(numbers, true);
  show(null);
  resize();
  window.addEventListener("resize", resize);

  window.OS_DRAW = { toPixels: toPixels, closest: closest, labels: labels };
})();
