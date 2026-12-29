"use server";

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertLocationAccess, requireDeliveryAccess, type AuthContext } from "@/lib/auth";
import { back, bool, cents, errMsg, int, optStr, str } from "@/lib/forms";
import { cleanAddress, cleanPostcodes, COURIERS, type ApiCourier, type DeliverySettings } from "@/lib/delivery";
import { normalizePhone } from "@/lib/loyalty";
import { checkKeys, sealKeys, type Account } from "@/server/couriers";

const PAGE = "/dashboard/delivery";

/** The location a form is about, if it's in this business and this person may manage it. */
async function ownLocation(auth: AuthContext, id: string) {
  assertLocationAccess(auth, id);
  const [loc] = await db
    .select()
    .from(schema.locations)
    .where(and(eq(schema.locations.id, id), eq(schema.locations.orgId, auth.org.id)));
  if (!loc) throw new Error("Location not found");
  return loc;
}

export async function connectCourier(fd: FormData) {
  const auth = await requireDeliveryAccess();
  let name = "";
  const courier: ApiCourier = str(fd, "courier") === "uber" ? "uber" : "doordash";
  const account: Account =
    courier === "uber"
      ? { courier, keys: { customerId: str(fd, "customerId"), clientId: str(fd, "clientId"), clientSecret: str(fd, "clientSecret") } }
      : { courier, keys: { developerId: str(fd, "developerId"), keyId: str(fd, "keyId"), signingSecret: str(fd, "signingSecret") } };
  try {
    const loc = await ownLocation(auth, str(fd, "locationId"));
    name = loc.name;
    if (Object.values(account.keys).some((v) => !v)) throw new Error("Fill in all three keys");
    await checkKeys(account);
    const values = { keys: sealKeys(account.keys), test: bool(fd, "test") };
    await db
      .insert(schema.courierConnections)
      .values({ orgId: auth.org.id, locationId: loc.id, courier, ...values })
      .onConflictDoUpdate({ target: [schema.courierConnections.locationId, schema.courierConnections.courier], set: values });
  } catch (e) {
    back(PAGE, `Not connected. ${errMsg(e)}`, "error");
  }
  back(PAGE, `${COURIERS[courier]} connected for ${name}`);
}

export async function disconnectCourier(fd: FormData) {
  const auth = await requireDeliveryAccess();
  try {
    const loc = await ownLocation(auth, str(fd, "locationId"));
    await db
      .delete(schema.courierConnections)
      .where(and(eq(schema.courierConnections.locationId, loc.id), eq(schema.courierConnections.courier, str(fd, "courier"))));
  } catch (e) {
    back(PAGE, errMsg(e), "error");
  }
  back(PAGE, "Disconnected");
}

export async function saveDelivery(fd: FormData) {
  const auth = await requireDeliveryAccess();
  const id = str(fd, "locationId");
  let enabled = false;
  try {
    const loc = await ownLocation(auth, id);
    enabled = bool(fd, "enabled");
    const picked = str(fd, "courier");
    const courier: DeliverySettings["courier"] = picked === "uber" || picked === "doordash" || picked === "own" ? picked : "cheapest";
    const feeCents = cents(fd, "fee");
    const postcodes = cleanPostcodes(str(fd, "postcodes"));
    const prepMinutes = int(fd, "prepMinutes") ?? 20;
    const minOrderCents = cents(fd, "minOrder") ?? 0;
    if ((feeCents ?? 0) < 0 || minOrderCents < 0) throw new Error("Amounts can't be below 0");
    if (prepMinutes < 0 || prepMinutes > 180) throw new Error("Cooking time should be between 0 and 180 minutes");
    if (enabled && courier === "own") {
      if (feeCents == null) throw new Error("Set a delivery fee for your own driver (0 for free delivery)");
      if (!postcodes.length) throw new Error("Add the postal codes your own driver delivers to, like V6K");
    }
    if (enabled && !normalizePhone(loc.phone)) throw new Error("Add this location's phone number on the Locations page first. Drivers need it");
    const delivery: DeliverySettings = {
      enabled,
      courier,
      feeCents,
      minOrderCents,
      prepMinutes,
      postcodes,
      address: cleanAddress({
        street: optStr(fd, "street"),
        unit: optStr(fd, "unit"),
        city: optStr(fd, "city"),
        region: optStr(fd, "region"),
        postalCode: optStr(fd, "postalCode"),
        country: optStr(fd, "country"),
      }),
    };
    await db.update(schema.locations).set({ delivery }).where(eq(schema.locations.id, id));
  } catch (e) {
    back(PAGE, errMsg(e), "error");
  }
  back(PAGE, enabled ? "Delivery settings saved" : "Saved. Delivery is off for this location");
}
