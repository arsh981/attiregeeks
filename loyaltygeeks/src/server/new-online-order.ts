import "server-only";
import { after } from "next/server";
import { sendOrderToClover } from "./clover-orders";
import { pushNewOrder } from "./order-push";

/**
 * Call once when an online order is ready to be made: placed with pay at pickup, or paid by card.
 * Never for an order still waiting for payment. The customer's order must go through whatever
 * happens here, so this never throws, and each job runs on its own after they have their answer.
 */
export function newOnlineOrder(orderId: string) {
  later("notifying staff", () => pushNewOrder(orderId));
  later("sending to Clover", () => sendOrderToClover(orderId));
}

function later(what: string, job: () => Promise<unknown>) {
  const run = () => job().catch((e) => console.error(`[new order] ${what} failed`, e));
  try {
    after(run);
  } catch {
    setTimeout(run, 0); // outside a request (scripts, tests)
  }
}
