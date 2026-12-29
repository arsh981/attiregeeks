import "server-only";
import { after } from "next/server";
import { pushNewOrder } from "./order-push";

/**
 * An online order is ready to be made: placed with pay at pickup, or paid by card. Never called
 * for an order still waiting for payment. The customer's order must go through whatever happens
 * here, so this never throws, and the work runs once they have their answer.
 */
export function newOnlineOrder(orderId: string) {
  later("push", () => pushNewOrder(orderId));
}

function later(what: string, job: () => Promise<unknown>) {
  const run = () => job().catch((e) => console.error(`[new order] ${what} failed`, e));
  try {
    after(run);
  } catch {
    setTimeout(run, 0); // outside a request (scripts, tests)
  }
}
