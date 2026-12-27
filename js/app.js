
(function () {
  "use strict";
  var cfg = (typeof window !== "undefined" && window.RACK_CONFIG) || {};
  var zips = (typeof window !== "undefined" && window.SERVICE_ZIPS) || {};

  function findCitiesForZip(zip) {
    zip = String(zip || "").trim();
    if (!/^\d{5}$/.test(zip)) return null;
    var hits = [];
    Object.keys(zips).forEach(function (city) {
      if (zips[city].indexOf(zip) !== -1) hits.push(city);
    });
    return hits;
  }

  function computeTotal(sizeId, extraDays, wasteId, promoCode) {
    var size = cfg.sizes.filter(function (s) { return s.id === String(sizeId); })[0];
    var waste = cfg.wasteTypes.filter(function (w) { return w.id === wasteId; })[0] || cfg.wasteTypes[0];
    extraDays = Math.max(0, parseInt(extraDays, 10) || 0);
    var base = size.price;
    var wasteAdj = Math.round(base * waste.pct / 100);
    var ext = extraDays * cfg.extensionRatePerDay;
    var promo = (String(promoCode || "").trim().toUpperCase() === cfg.promo.code) ? cfg.promo.amount : 0;
    var total = base + wasteAdj + ext - promo;
    return { size: size, waste: waste, base: base, wasteAdj: wasteAdj, extraDays: extraDays,
             extension: ext, promo: promo, total: total };
  }

  // Exposed for automated tests (Node) and debugging.
  var api = { findCitiesForZip: findCitiesForZip, computeTotal: computeTotal };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (typeof document === "undefined") return;

  function money(n) { return "$" + n.toLocaleString("en-US"); }

  // ZIP checker (all pages) + booking gate
  document.querySelectorAll("[data-zip-check]").forEach(function (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = form.querySelector("input[name=zip]");
      var result = form.querySelector("[data-zip-result]");
      var zip = input.value.trim();
      var hits = findCitiesForZip(zip);
      if (hits === null) {
        result.textContent = "Please enter a valid 5-digit ZIP code.";
        result.className = "zip-result zip-no";
        return;
      }
      if (hits.length) {
        result.innerHTML = "Good news — we deliver to " + zip + " (" + hits.join(" / ") +
          "). <a href=\"" + (location.pathname.indexOf("/cities/") !== -1 ? "../book.html" : "book.html") +
          "?zip=" + zip + "\">Book online now</a>.";
        result.className = "zip-result zip-ok";
        if (form.hasAttribute("data-zip-gate")) unlockBooking(zip, hits[0]);
      } else {
        result.textContent = "Sorry, " + zip + " is outside our current service area. " +
          "We serve Houston, Pasadena, Baytown, Spring, Katy, Sugar Land, Cypress, Conroe, The Woodlands and Tomball.";
        result.className = "zip-result zip-no";
      }
    });
  });

  var bookingForm = document.getElementById("booking-form");
  function unlockBooking(zip, city) {
    if (!bookingForm) return;
    bookingForm.hidden = false;
    var zipField = document.getElementById("bk-zip");
    var cityField = document.getElementById("bk-city");
    if (zipField) zipField.value = zip;
    if (cityField && city) cityField.value = city;
    updateSummary();
    bookingForm.scrollIntoView({ behavior: "smooth" });
  }

  function updateSummary() {
    var lines = document.getElementById("summary-lines");
    if (!lines) return;
    var t = computeTotal(
      document.getElementById("bk-size").value,
      document.getElementById("bk-days").value,
      document.getElementById("bk-waste").value,
      document.getElementById("bk-promo").value
    );
    var rows = [
      [t.size.yards + " Yard Container (" + t.size.dims + ")", money(t.base)],
      ["Rental length", (7 + t.extraDays) + " days"],
      ["Waste: " + t.waste.label, (t.wasteAdj === 0 ? "Included" : (t.wasteAdj > 0 ? "+" : "-") + money(Math.abs(t.wasteAdj)))]
    ];
    if (t.extension) rows.push(["Extra days (" + t.extraDays + " × $" + cfg.extensionRatePerDay + ")", "+" + money(t.extension)]);
    if (t.promo) rows.push(["Promo " + cfg.promo.code, "-" + money(t.promo)]);
    lines.innerHTML = rows.map(function (r) {
      return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>";
    }).join("");
    document.getElementById("summary-total").textContent = money(t.total);
    var payAmt = document.getElementById("payment-amount");
    if (payAmt) payAmt.textContent = money(t.total);
    return t;
  }

  if (bookingForm) {
    ["bk-size", "bk-days", "bk-waste", "bk-promo"].forEach(function (id) {
      document.getElementById(id).addEventListener("input", updateSummary);
      document.getElementById(id).addEventListener("change", updateSummary);
    });
    var params = new URLSearchParams(location.search);
    if (params.get("size")) document.getElementById("bk-size").value = params.get("size");
    updateSummary();
    if (params.get("zip")) {
      var gate = document.querySelector("[data-zip-gate] input[name=zip]");
      if (gate) { gate.value = params.get("zip"); gate.form.dispatchEvent(new Event("submit", { cancelable: true })); }
    }

    bookingForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var err = document.getElementById("bk-error");
      var zip = document.getElementById("bk-zip").value.trim();
      var hits = findCitiesForZip(zip);
      if (!hits || !hits.length) {
        err.textContent = "That ZIP code is outside our service area, so we can't complete this booking online.";
        return;
      }
      var required = ["bk-street", "bk-city", "bk-name", "bk-phone", "bk-email"];
      for (var i = 0; i < required.length; i++) {
        var el = document.getElementById(required[i]);
        if (!el.value.trim()) { err.textContent = "Please complete all required delivery fields."; el.focus(); return; }
      }
      var deliveryDate = document.getElementById("bk-date").value;
      // Add "2026-12-25" and/or "2027-01-01" here only if holiday delivery is closed.
      var blockedDeliveryDates = ["2027-01-01"];
      var todayChicago = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
      if (!deliveryDate) {
        err.textContent = "Please choose a delivery date.";
        document.getElementById("bk-date").focus(); return;
      }
      if (deliveryDate < todayChicago) {
        err.textContent = "Please choose today or a future delivery date.";
        document.getElementById("bk-date").focus(); return;
      }
      if (blockedDeliveryDates.indexOf(deliveryDate) !== -1) {
        err.textContent = "Delivery is not available on that date. Please choose another day.";
        document.getElementById("bk-date").focus(); return;
      }
      err.textContent = "";
      var t = updateSummary();
      var payload = {
        size: t.size.yards + " Yard", dimensions: t.size.dims, waste: t.waste.label,
        rentalDays: 7 + t.extraDays, total: t.total,
        street: document.getElementById("bk-street").value,
        unit: document.getElementById("bk-unit").value,
        city: document.getElementById("bk-city").value, zip: zip,
        placement: document.getElementById("bk-placement").value,
        contactName: document.getElementById("bk-name").value,
        contactPhone: document.getElementById("bk-phone").value,
        email: document.getElementById("bk-email").value,
        deliveryDate: deliveryDate
      };
      showPaymentStep(payload);
    });

    var paypalRendered = false;
    function currentBooking() {
      var t = updateSummary();
      return { total: t.total, size: t.size, waste: t.waste, extraDays: t.extraDays,
               city: document.getElementById("bk-city").value,
               zip: document.getElementById("bk-zip").value.trim() };
    }
    function showPaymentStep(payload) {
      if (typeof fbq === "function") fbq("track", "InitiateCheckout", { value: (payload && payload.total) || 0, currency: "USD" });
      var step = document.getElementById("payment-step");
      var msg = document.getElementById("payment-message");
      step.hidden = false;
      document.getElementById("payment-amount").textContent = money(currentBooking().total);
      step.scrollIntoView({ behavior: "smooth" });
      if (paypalRendered) return;
      if (!window.paypal || !window.paypal.Buttons) {
        msg.textContent = "Online payment is temporarily unavailable. Please refresh and try again in a few minutes. For information only, call " + cfg.phone + ".";
        return;
      }
      paypalRendered = true;
      window.paypal.Buttons({
        style: { layout: "vertical", shape: "rect", label: "paypal" },
        createOrder: function (data, actions) {
          // Read the LIVE total at payment time so any selection change is charged correctly.
          var b = currentBooking();
          document.getElementById("payment-amount").textContent = money(b.total);
          return actions.order.create({
            purchase_units: [{
              description: "Rack Roll Off " + b.size.yards + " Yard dumpster rental, " +
                (7 + b.extraDays) + " days, delivery to " + b.city + " " + b.zip,
              amount: { currency_code: "USD", value: b.total.toFixed(2) }
            }]
          });
        },
        onApprove: function (data, actions) {
          return actions.order.capture().then(function (details) {
            var b = currentBooking();
            var payer = (details.payer && details.payer.name)
              ? (details.payer.name.given_name + " " + details.payer.name.surname) : "PayPal customer";
            var finalPayload = Object.assign({}, payload, {
              total: b.total, paymentStatus: "paid", paymentMethod: "PayPal",
              paypalOrderId: details.id, paypalPayer: payer
            
            });
            function done() {
              if (typeof fbq === "function") fbq("track", "Purchase", { value: finalPayload.total, currency: "USD" });
              bookingForm.hidden = true;
              document.getElementById("payment-step").hidden = true;
              var box = document.getElementById("booking-success");
              box.hidden = false;
              document.querySelector("#booking-success h2").textContent = "Booking confirmed — payment received";
              document.getElementById("booking-success-text").textContent =
                "Thank you, " + finalPayload.contactName + ". Your " + finalPayload.size +
                " container for " + finalPayload.city + " " + finalPayload.zip +
                " is booked and paid (" + money(finalPayload.total) + " via PayPal). " +
                "PayPal order ID: " + finalPayload.paypalOrderId + ". " +
                "A confirmation will be sent to " + finalPayload.email + ".";
              box.scrollIntoView({ behavior: "smooth" });
            }
            if (cfg.BOOKING_ENDPOINT) {
              fetch(cfg.BOOKING_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify(finalPayload) }).then(done).catch(done);
            } else {
              // Staging: no endpoint configured yet. Do not send customer data anywhere.
              console.warn("BOOKING_ENDPOINT not configured (staging). Paid booking payload not transmitted.");
              done();
            }
          }).catch(function () {
            msg.textContent = "Payment could not be completed. Your booking is not confirmed yet — please try again.";
          });
        },
        onCancel: function () {
          msg.textContent = "Payment cancelled. Your booking is not confirmed yet — you can try again when ready.";
        },
        onError: function () {
          msg.textContent = "Payment encountered an issue. Your booking is not confirmed yet — please try again.";
        }
      }).render("#paypal-button-container").catch(function () {
        paypalRendered = false;
        msg.textContent = "Online payment is temporarily unavailable. Please refresh and try again in a few minutes. For information only, call " + cfg.phone + ".";
      });
    }
  }
})();
