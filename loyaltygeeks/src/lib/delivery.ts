/** Delivery rules shared by the server and the pages. No database or network access here. */

export const COURIERS = { uber: "Uber", doordash: "DoorDash", own: "Own driver" } as const;
export type Courier = keyof typeof COURIERS;
export type ApiCourier = Exclude<Courier, "own">;

export type Address = { street: string; unit?: string; city: string; region: string; postalCode: string; country: "CA" | "US" };
export type DropoffAddress = Address & { instructions?: string };

export type DeliverySettings = {
  enabled: boolean;
  /** "cheapest" asks every connected courier and takes the lowest price. */
  courier: Courier | "cheapest";
  /** What the customer pays. null = the courier's own price. */
  feeCents: number | null;
  minOrderCents: number;
  prepMinutes: number;
  /** Where drivers pick up. */
  address: Address;
  /** Own driver only: start of the postal codes the store delivers to ("V6K"). */
  postcodes: string[];
};

/**
 * waiting   not booked yet            booking   asking the courier right now
 * failed    no courier took it        unsure    the courier didn't answer; it may or may not be booked
 * booked    finding a driver          to_store  driver on the way to the store
 * picked_up on the way to the customer
 * delivered / returned / cancelled (by the courier)
 */
export type DeliveryStatus =
  | "waiting" | "booking" | "failed" | "unsure" | "booked" | "to_store" | "picked_up" | "delivered" | "returned" | "cancelled";

/** With a courier right now, so worth asking for news. */
export const MOVING: DeliveryStatus[] = ["booked", "to_store", "picked_up"];
/** Staff can book (again) from here. */
export const BOOKABLE: DeliveryStatus[] = ["waiting", "failed", "unsure", "cancelled", "returned"];

const UBER: Record<string, DeliveryStatus> = {
  pending: "booked",
  pickup: "to_store",
  pickup_complete: "picked_up",
  dropoff: "picked_up",
  delivered: "delivered",
  canceled: "cancelled",
  returned: "returned",
};
const DOORDASH: Record<string, DeliveryStatus> = {
  created: "booked",
  confirmed: "to_store",
  enroute_to_pickup: "to_store",
  arrived_at_pickup: "to_store",
  picked_up: "picked_up",
  enroute_to_dropoff: "picked_up",
  arrived_at_dropoff: "picked_up",
  delivered: "delivered",
  cancelled: "cancelled",
  enroute_to_return: "returned",
  arrived_at_return: "returned",
  returned: "returned",
};
/** null = a status we don't know, so leave ours as it is. */
export function courierStatus(courier: ApiCourier, raw: unknown): DeliveryStatus | null {
  return (courier === "uber" ? UBER : DOORDASH)[String(raw)] ?? null;
}

const POSTAL = { CA: /^[ABCEGHJ-NPRSTVXY]\d[A-Z] ?\d[A-Z]\d$/, US: /^\d{5}(-\d{4})?$/ };

export function cleanAddress(a: Record<keyof Address, string | null | undefined>): Address {
  const country = a.country === "US" ? "US" : "CA";
  const street = a.street?.trim() ?? "";
  const city = a.city?.trim() ?? "";
  const region = a.region?.trim().toUpperCase() ?? "";
  let postalCode = a.postalCode?.trim().toUpperCase() ?? "";
  if (!street) throw new Error("Enter the street address");
  if (!city) throw new Error("Enter the city");
  if (!/^[A-Z]{2}$/.test(region)) throw new Error(country === "CA" ? "Enter the province as two letters, like BC" : "Enter the state as two letters, like WA");
  if (!POSTAL[country].test(postalCode)) throw new Error(country === "CA" ? "Check the postal code" : "Check the ZIP code");
  if (country === "CA") postalCode = postalCode.replace(/^(...) ?(...)$/, "$1 $2");
  return { street: street.slice(0, 120), unit: a.unit?.trim().slice(0, 30) || undefined, city: city.slice(0, 60), region, postalCode, country };
}

export function addressLine(a: Address) {
  return `${a.unit ? `${a.unit}, ` : ""}${a.street}, ${a.city}, ${a.region} ${a.postalCode}`;
}

export function cleanPostcodes(text: string): string[] {
  return [...new Set(text.toUpperCase().split(/[\s,;]+/).filter((p) => /^[A-Z0-9]{2,6}$/.test(p)))];
}

export function inOwnArea(postcodes: string[], a: Address) {
  const code = a.postalCode.replace(/\W/g, "");
  return postcodes.some((p) => code.startsWith(p));
}

/** What the customer reads on their order page. */
export function deliveryLabel(orderStatus: string, status: string) {
  if (orderStatus === "cancelled") return "Cancelled";
  if (orderStatus === "completed" || status === "delivered") return "Delivered";
  if (status === "picked_up") return "On the way to you";
  if (orderStatus === "ready") return "Ready, waiting for the driver";
  if (orderStatus === "preparing") return "Being prepared";
  return "Order received";
}
