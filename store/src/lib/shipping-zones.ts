/**
 * Apparel shipping prices, copied from the Shopify store's shipping settings
 * (General profile, set up by the Printful app) in Dec 2026. Flat per order,
 * in CAD cents. Checkout uses Printful's live rates by default (the owner's choice);
 * set SHIPPING_RATES=flat to charge these instead.
 */
export type ZoneRate = { method: string; name: string; cents: number; minDays: number; maxDays: number };

const std = (cents: number, minDays = 5, maxDays = 8): ZoneRate => ({ method: "STANDARD", name: "Standard Shipping", cents, minDays, maxDays });

const EUROPE = "AD AL AT BA BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MC MD ME MK MT NL PL PT RO RS SE SI SK SM UA VA".split(" ");
const EFTA = "CH IS LI NO".split(" ");

export function apparelShipping(country: string): ZoneRate[] {
  const c = country.toUpperCase();
  if (c === "CA") return [std(1129)];
  if (c === "US") return [std(699), { method: "EXPRESS", name: "Express Shipping", cents: 1409, minDays: 1, maxDays: 2 }];
  if (c === "GB") return [std(649)];
  if (c === "JP") return [std(679)];
  if (c === "AU" || c === "NZ") return [std(999)];
  if (c === "BR") return [std(1579)];
  if (EFTA.includes(c)) return [std(1309)];
  if (EUROPE.includes(c)) return [std(689)];
  return [std(1579, 10, 20)];
}
