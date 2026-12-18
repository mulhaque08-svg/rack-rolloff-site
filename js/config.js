// Rack Roll Off — central configuration. Single source of truth for sizes/prices.
// Booking submission endpoint is injected server-side at deploy time.
// NEVER put email-service credentials or API keys in client-side code.
window.RACK_CONFIG = {
  BOOKING_ENDPOINT: "/api/booking/submit",
  phone: "832-510-8005",
  email: "info@rackrolloff.com",
  extensionRatePerDay: 15,
  promo: { code: "RACK25", amount: 25 },
  // TEMPORARY launch test only — remove immediately after the $1 test + refund.
  testPromo: { code: "TESTAKI6MTPD" },
  sizes: [{"id": "11", "yards": 11, "price": 399, "dims": "12 \u00d7 7 \u00d7 4 ft"}, {"id": "20", "yards": 20, "price": 499, "dims": "16 \u00d7 7 \u00d7 5 ft"}, {"id": "25", "yards": 25, "price": 599, "dims": "16 \u00d7 7 \u00d7 6 ft"}, {"id": "40", "yards": 40, "price": 699, "dims": "22 \u00d7 8 \u00d7 8 ft"}],
  wasteTypes: [{"id": "general", "label": "General / Household Debris", "pct": 0}, {"id": "construction", "label": "Construction & Demolition", "pct": 15}, {"id": "concrete", "label": "Concrete / Brick / Asphalt", "pct": 20}, {"id": "yard", "label": "Yard Waste", "pct": -10}],
  cities: ["Houston", "Pasadena", "Baytown", "Spring", "Katy", "Sugar Land", "Cypress", "Conroe", "The Woodlands", "Tomball"]
};
