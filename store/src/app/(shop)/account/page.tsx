import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { currentCustomer } from "@/lib/customer-auth";
import { formatMoney } from "@/lib/money";
import { addressesFrom, ordersForCustomer } from "@/server/accounts";
import { remindersAction, resendVerifyAction, signOutAction } from "./actions";

export const metadata = { title: "Account", robots: { index: false } };
export const dynamic = "force-dynamic";

const fmtDate = (d: Date) => d.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });

export default async function Account({ searchParams }: { searchParams: Promise<{ welcome?: string; reset?: string }> }) {
  const customer = await currentCustomer();
  if (!customer) redirect("/account/login");
  const { welcome, reset } = await searchParams;
  const orders = await ordersForCustomer(customer);
  const addresses = addressesFrom(orders);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-12 md:px-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-black">Account</h1>
          <p className="mt-1 text-white/70">{customer.name ? `${customer.name} · ${customer.email}` : customer.email}</p>
        </div>
        <form action={signOutAction}>
          <button className="btn-outline-neon px-5 py-2">Log out</button>
        </form>
      </div>

      {welcome && <p className="mb-6 rounded-lg border border-[var(--shop-line)] bg-white/5 p-4">Welcome to AttireGeeks! Your account is ready.</p>}
      {reset && <p className="mb-6 rounded-lg border border-[var(--shop-line)] bg-white/5 p-4">Your new password is saved.</p>}
      {!customer.emailVerifiedAt && (
        <div className="panel-neon mb-8 p-5">
          <p className="mb-3 text-white/85">
            Confirm your email to see orders you placed before you had an account. We sent a link to <strong>{customer.email}</strong>.
          </p>
          <div className="max-w-xs">
            <AuthForm action={resendVerifyAction} submit="Send the link again">
              {null}
            </AuthForm>
          </div>
        </div>
      )}

      <form action={remindersAction} className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--shop-line)] bg-white/5 p-4 text-sm">
        <span className="text-white/80">
          {customer.marketingOptIn
            ? "You get new drops, offers and cart reminders by email."
            : "Want new drops, offers and a reminder if you leave something in your cart?"}
        </span>
        <input type="hidden" name="on" value={customer.marketingOptIn ? "0" : "1"} />
        <button className="btn-outline-neon px-4 py-2">{customer.marketingOptIn ? "Stop these emails" : "Yes, email me"}</button>
      </form>

      <div className="grid gap-10 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section>
          <h2 className="mb-4 text-xl font-bold">Order history</h2>
          {orders.length === 0 ? (
            <p className="text-white/70">
              You haven&apos;t placed any orders yet.{" "}
              <Link href="/collections/all" className="text-neon-sky underline">
                Start shopping
              </Link>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/15 text-white/60">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Order</th>
                    <th className="py-2 pr-4 font-medium">Date</th>
                    <th className="py-2 pr-4 font-medium">Payment</th>
                    <th className="py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.number} className="border-b border-white/10">
                      <td className="py-3 pr-4">
                        <Link href={`/orders/${o.token}`} className="font-semibold text-neon-sky underline underline-offset-4">
                          #{o.number}
                        </Link>
                      </td>
                      <td className="py-3 pr-4">{fmtDate(o.paidAt ?? o.createdAt)}</td>
                      <td className="py-3 pr-4 capitalize">{o.paymentStatus}</td>
                      <td className="py-3 text-right">{formatMoney(o.paidAmount ?? o.totalCents, o.paidCurrency ?? o.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-4 text-xl font-bold">Addresses</h2>
          {addresses.length === 0 ? (
            <p className="text-white/70">Your shipping address is saved at checkout and shows here after your first order.</p>
          ) : (
            <ul className="space-y-4">
              {addresses.map((a, i) => (
                <li key={i} className="panel-neon p-4 text-sm leading-6 text-white/85">
                  {i === 0 && <div className="mb-1 text-xs font-bold tracking-widest text-neon-sky uppercase">Most recent</div>}
                  {a.name && <div className="font-semibold text-white">{a.name}</div>}
                  <div>{a.line1}</div>
                  {a.line2 && <div>{a.line2}</div>}
                  <div>{[a.city, a.state, a.postalCode].filter(Boolean).join(", ")}</div>
                  <div>{a.country}</div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-white/55">Checkout remembers your last address while you&apos;re logged in.</p>
        </section>
      </div>
    </div>
  );
}
