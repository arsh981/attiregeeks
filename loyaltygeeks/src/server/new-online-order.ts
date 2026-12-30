import "server-only";
import { after } from "next/server";
import { sendOrderToClover } from "./clover-orders";

/**
 * Call once when an online order is ready to be made: placed with pay at pickup, or paid by card.
 * Everything that should happen then goes in here. Runs after the response is sent and never throws.
 */
export function newOnlineOrder(orderId: string) {
  const run = () => sendOrderToClover(orderId).catch((e) => console.error("[clover] sending an order failed", e));
  try {
    after(run);
  } catch {
    setTimeout(run, 0); // outside a request (scripts, tests)
  }
}
