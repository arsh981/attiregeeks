import { z } from "zod";
import { SIGNAGE_PRICES } from "@/lib/signage-plans";
import { stripe, stripeEnabled } from "@/server/stripe";

const body = z.object({
  plan: z.enum(["single", "pack5"]),
  quantity: z.number().int().min(1).max(50),
  email: z.email().max(200),
});

/**
 * Opens a Stripe page for a SignageGeeks plan, called by the SignageGeeks dashboard on the same hub
 * address. The email is fixed on Stripe's page because SignageGeeks matches payments to logins by it.
 * It grants nothing by itself: screens turn on when SignageGeeks hears about the paid invoice.
 */
export async function POST(req: Request) {
  const input = body.safeParse(await req.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Choose a plan and try again" }, { status: 400 });
  if (!stripeEnabled()) return Response.json({ error: "Payments aren't set up yet" }, { status: 503 });
  const { plan, quantity, email } = input.data;
  const back = `${process.env.HUB_URL ?? "https://hub.attiregeeks.com"}/signage/#billing`;
  const metadata = { app: "signagegeeks", plan };
  try {
    const session = await stripe().checkout.sessions.create({
      mode: "subscription",
      customer_email: email.toLowerCase(),
      line_items: [{ price: SIGNAGE_PRICES[plan], quantity }],
      automatic_tax: { enabled: true }, // same as the payment links it replaces
      metadata,
      subscription_data: { metadata },
      success_url: back,
      cancel_url: back,
    });
    return Response.json({ url: session.url });
  } catch (e) {
    console.error("signage checkout failed", e instanceof Error ? e.message : e);
    return Response.json({ error: "Couldn't open the payment page. Please try again." }, { status: 502 });
  }
}
