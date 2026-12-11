import "server-only";

/** Currency all prices are stored and charged in. Stripe shows local currencies at checkout. */
export function storeCurrency() {
  return (process.env.STORE_CURRENCY || "cad").toLowerCase();
}

export function appUrl(path = "") {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

/**
 * Flat shipping for items the team ships by hand (shilajit), in cents of the
 * store currency, by country code with "*" for everywhere else.
 * MANUAL_SHIPPING_RATES='{"CA":1000,"US":1500,"*":2500}'
 */
export function manualShippingCents(country: string): number {
  let rates: Record<string, number> = { CA: 1000, US: 1500, "*": 2500 };
  try {
    if (process.env.MANUAL_SHIPPING_RATES) rates = JSON.parse(process.env.MANUAL_SHIPPING_RATES);
  } catch {
    console.error("MANUAL_SHIPPING_RATES isn't valid JSON, using defaults");
  }
  const v = rates[country.toUpperCase()] ?? rates["*"];
  return Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
}

/** Where new hand-ship orders are emailed (comma separated). */
export function orderAlertEmails() {
  return (process.env.ORDER_ALERT_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Who gets the morning briefing and urgent alerts (comma separated). Falls back to ORDER_ALERT_EMAILS. */
export function ownerEmails() {
  const list = (process.env.BRIEFING_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : orderAlertEmails();
}
