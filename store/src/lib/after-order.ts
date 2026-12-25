/**
 * The words and progress steps a customer sees after ordering, shared by the order page, the order emails
 * and Printful's packing slip so they always say the same thing.
 */

/** Who signs the notes, as on the About Us page. */
export const SIGNED_BY = "Arshpreet";
export const SIGNED_AS = "Founder, AttireGeeks";
export const MOTTO = "Wear it with faith. Wear it with heart.";
export const HELP_EMAIL = "attiregeeks@gmail.com";

export const CARE_TIP = "Wash it inside out in cold water, then hang it to dry or tumble dry on low. Don't iron straight onto the design.";

/** "MAYA SINGH" or "maya singh" → "Maya". Empty when there is no usable name. */
export function firstName(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^\p{L}[\p{L}\p{M}'’.-]{0,29}$/u.test(first)) return "";
  const oneCase = first === first.toUpperCase() || first === first.toLowerCase();
  return oneCase && first.length > 2 ? first[0].toUpperCase() + first.slice(1).toLowerCase() : first;
}

/** "Thank you" + "Maya" → "Thank you, Maya" */
export const withName = (words: string, name: string) => (name ? `${words}, ${name}` : words);

/** Business days, as promised in the shipping policy (/pages/shipping-policy). Change both together. */
export const MAKING_DAYS = "1–3";
export function deliveryDays(country: string | null | undefined) {
  return country === "CA" || country === "US" ? "5–10" : "10–20";
}

type Shipment = { kind: "printful" | "manual"; status: string };

/** Where a shipment is: its steps and the one it is on now. Null once it's canceled. */
export function orderSteps(f: Shipment): { labels: string[]; current: number } | null {
  if (f.status === "canceled") return null;
  const labels = ["Order placed", f.kind === "manual" ? "Being packed" : "Being made", "On its way"];
  return { labels, current: f.status === "shipped" ? 2 : 1 };
}

/** The note on the packing slip in the parcel. Plain and short: Printful prints it in black and white. */
export function packingSlipMessage(name: string) {
  return `${withName("Thank you", name)}. This was made just for you. ${MOTTO} With gratitude, ${SIGNED_BY}`;
}
