/* Rack Roll Off — visual animations only. No content/pricing/booking logic. */
(function () {
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Sticky header shadow on scroll */
  var header = document.querySelector(".site-header");
  if (header) {
    var onScroll = function () {
      header.classList.toggle("scrolled", window.scrollY > 24);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* Service-city ticker after hero / page hero */
  var anchor = document.querySelector(".hero") || document.querySelector(".page-hero");
  if (anchor) {
    var cities = ["Houston","Pasadena","Baytown","Spring","Katy","Sugar Land",
                  "Cypress","Conroe","The Woodlands","Tomball","Same-Day Delivery","Flat 7-Day Rates"];
    var ticker = document.createElement("div");
    ticker.className = "city-ticker";
    ticker.setAttribute("aria-hidden", "true");
    var track = document.createElement("div");
    track.className = "ticker-track";
    for (var r = 0; r < 2; r++) {
      cities.forEach(function (c) {
        var s = document.createElement("span");
        s.textContent = c;
        track.appendChild(s);
      });
    }
    ticker.appendChild(track);
    anchor.insertAdjacentElement("afterend", ticker);
  }

  /* Scroll reveal (progressive enhancement: content visible if this fails) */
  var revealEls = [];
  if (!reduced && "IntersectionObserver" in window) {
    var groups = [
      [".section > h2, .section > .section-lead", ""],
      [".size-card", "zoom"],
      [".county-card", ""],
      [".steps li", "from-left"],
      [".table-wrap", "from-right"],
      [".city-pills li", "zoom"],
      [".promo-video", "zoom"],
      [".summary", "from-right"]
    ];
    groups.forEach(function (g) {
      document.querySelectorAll(g[0]).forEach(function (el, i) {
        el.classList.add("reveal");
        if (g[1]) el.classList.add(g[1]);
        el.classList.add("d" + (i % 4));
        revealEls.push(el);
      });
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
          if (e.target.classList.contains("size-card")) countPrice(e.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el) { io.observe(el); });
    /* Safety net: never leave content hidden */
    setTimeout(function () {
      revealEls.forEach(function (el) { el.classList.add("in"); });
    }, 3000);
  }

  /* Price count-up (visual only; ends on the exact printed price) */
  function countPrice(card) {
    var priceEl = card.querySelector(".price");
    if (!priceEl || priceEl.dataset.counted) return;
    var match = priceEl.textContent.match(/\$(\d+)/);
    if (!match) return;
    priceEl.dataset.counted = "1";
    var target = parseInt(match[1], 10);
    var span = priceEl.querySelector("span");
    var suffix = span ? " " + span.outerHTML : "";
    var start = null, dur = 900;
    function frame(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      priceEl.innerHTML = "$" + Math.round(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(frame);
      else priceEl.innerHTML = "$" + target + suffix;
    }
    requestAnimationFrame(frame);
  }

  /* FAQ accordion: h3 followed by p, inside a section mentioning FAQ */
  document.querySelectorAll(".section").forEach(function (section) {
    var heading = section.querySelector("h2");
    if (!heading || !/frequently asked/i.test(heading.textContent)) return;
    section.querySelectorAll("h3").forEach(function (h3) {
      var body = h3.nextElementSibling;
      if (!body || body.tagName !== "P") return;
      var item = document.createElement("div");
      item.className = "faq-item";
      var wrap = document.createElement("div");
      wrap.className = "faq-body";
      h3.parentNode.insertBefore(item, h3);
      item.appendChild(h3);
      item.appendChild(wrap);
      wrap.appendChild(body);
      h3.setAttribute("role", "button");
      h3.setAttribute("tabindex", "0");
      h3.setAttribute("aria-expanded", "false");
      function toggle() {
        var open = item.classList.toggle("open");
        h3.setAttribute("aria-expanded", String(open));
        wrap.style.maxHeight = open ? wrap.scrollHeight + "px" : "0px";
      }
      h3.addEventListener("click", toggle);
      h3.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
      });
    });
  });

  /* Booking page: animated step indicator + summary total pulse (visual only) */
  var bookingMain = document.querySelector(".booking-main");
  var bookingForm = document.getElementById("booking-form");
  if (bookingMain && bookingForm) {
    var bar = document.createElement("div");
    bar.className = "step-bar";
    bar.setAttribute("aria-hidden", "true");
    ["1 · Check ZIP", "2 · Booking Details", "3 · Pay Online"].forEach(function (label) {
      var chip = document.createElement("div");
      chip.className = "step-chip";
      chip.textContent = label;
      bar.appendChild(chip);
    });
    bookingMain.insertBefore(bar, bookingMain.firstChild);
    var chips = bar.querySelectorAll(".step-chip");
    var success = document.getElementById("booking-success");
    var payment = document.getElementById("payment-step");
    function syncSteps() {
      var formOpen = !bookingForm.hidden;
      var paying = payment && !payment.hidden;
      var done = success && !success.hidden;
      chips[0].className = "step-chip" + (formOpen || paying || done ? " done" : " active");
      chips[1].className = "step-chip" + (paying || done ? " done" : formOpen ? " active" : "");
      chips[2].className = "step-chip" + (done ? " done" : paying ? " active" : "");
    }
    syncSteps();
    var mo = new MutationObserver(syncSteps);
    mo.observe(bookingForm, { attributes: true, attributeFilter: ["hidden"] });
    if (success) mo.observe(success, { attributes: true, attributeFilter: ["hidden"] });
    if (payment) mo.observe(payment, { attributes: true, attributeFilter: ["hidden"] });
  }
  var totalEl = document.getElementById("summary-total");
  if (totalEl && !reduced) {
    var lastTotal = totalEl.textContent;
    new MutationObserver(function () {
      if (totalEl.textContent === lastTotal) return;
      lastTotal = totalEl.textContent;
      var wrap = totalEl.closest(".summary-total");
      if (!wrap) return;
      wrap.classList.remove("pulse");
      void wrap.offsetWidth; /* restart animation */
      wrap.classList.add("pulse");
    }).observe(totalEl, { childList: true, characterData: true, subtree: true });
  }
})();
