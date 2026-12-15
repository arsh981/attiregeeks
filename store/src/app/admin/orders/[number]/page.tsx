import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { loadOrder } from "@/server/orders";
import { orderUrl } from "@/server/orders";
import { AdminNav } from "../../nav";
import { ActionForm } from "../../ui";
import { inputClass } from "../../input-class";
import { markShippedAction, refreshPrintfulAction, retryPrintfulAction } from "../../actions";

export const metadata = { title: "Order", robots: { index: false } };

export default async function AdminOrder({ params }: PageProps<"/admin/orders/[number]">) {
  await requireAdmin();
  const { number } = await params;
  let data;
  try {
    data = await loadOrder(Number(number));
  } catch {
    notFound();
  }
  const { order, items, fulfillments } = data;
  const a = order.shippingAddress;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin" />
      <Link href="/admin" className="text-sm text-neutral-500 underline">
        ← Orders
      </Link>
      <h1 className="mt-2 text-2xl font-black">Order #{order.number}</h1>
      <p className="text-sm text-neutral-500">
        {order.paymentStatus} · {order.paidAt?.toLocaleString("en-CA") ?? order.createdAt.toLocaleString("en-CA")} ·{" "}
        <a href={orderUrl(order)} className="underline">
          customer&apos;s page
        </a>
      </p>

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        <section>
          <h2 className="font-semibold">Ship to</h2>
          {a ? (
            <address className="mt-2 text-sm not-italic leading-relaxed">
              {a.name}
              <br />
              {a.line1}
              {a.line2 && (
                <>
                  <br />
                  {a.line2}
                </>
              )}
              <br />
              {a.city} {a.state} {a.postalCode}
              <br />
              {a.country}
              {a.phone && (
                <>
                  <br />
                  {a.phone}
                </>
              )}
              <br />
              {order.email}
            </address>
          ) : (
            <p className="mt-2 text-sm text-neutral-500">No address yet (not paid).</p>
          )}
          <h2 className="mt-6 font-semibold">Items</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {items.map((i) => (
              <li key={i.id}>
                {i.quantity} × {i.productTitle}
                {i.variantTitle !== "Default Title" && <span className="text-neutral-500"> ({i.variantTitle})</span>}
                <span className="ml-2 rounded bg-neutral-100 px-1.5 text-xs">{i.fulfillment === "manual" ? "ship by hand" : "Printful"}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            Shipping {formatMoney(order.shippingCents, order.currency)} ({order.shippingMethod ?? "flat rate"}) · Total{" "}
            <strong>{formatMoney(order.totalCents, order.currency)}</strong>
            {order.paidCurrency && order.paidAmount && order.paidCurrency !== order.currency && (
              <> · customer paid {formatMoney(order.paidAmount, order.paidCurrency)}</>
            )}
          </p>
        </section>

        <section className="space-y-6">
          {fulfillments.map((f) => (
            <div key={f.id} className="rounded-2xl bg-neutral-50 p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{f.kind === "manual" ? "Shipped by your team" : "Printful"}</h2>
                <span className="rounded bg-white px-2 py-0.5 text-xs">{f.status.replace("_", " ")}</span>
              </div>
              {f.error && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{f.error}</p>}
              {f.printfulOrderId && <p className="mt-2 text-sm text-neutral-600">Printful order {f.printfulOrderId} ({f.printfulStatus})</p>}
              {f.status === "shipped" && (
                <p className="mt-2 text-sm">
                  {f.carrier} {f.trackingNumber}{" "}
                  {f.trackingUrl && (
                    <a href={f.trackingUrl} className="underline" target="_blank" rel="noreferrer">
                      track
                    </a>
                  )}
                  {f.customerNotifiedAt && <span className="text-neutral-500"> · customer emailed</span>}
                </p>
              )}
              {f.kind === "manual" && f.status !== "shipped" && order.paymentStatus === "paid" && (
                <ActionForm action={markShippedAction} submit="Mark shipped and email the customer" className="mt-4 space-y-2">
                  <input type="hidden" name="fulfillmentId" value={f.id} />
                  <input name="carrier" placeholder="Carrier (e.g. Canada Post)" className={inputClass} />
                  <input name="trackingNumber" placeholder="Tracking number" className={inputClass} />
                  <input name="trackingUrl" placeholder="Tracking link (optional)" className={inputClass} />
                </ActionForm>
              )}
              {f.kind === "printful" && (f.status === "failed" || f.status === "pending") && (
                <ActionForm action={retryPrintfulAction} submit="Send to Printful again" className="mt-4">
                  <input type="hidden" name="fulfillmentId" value={f.id} />
                </ActionForm>
              )}
              {f.kind === "printful" && f.printfulOrderId && f.status !== "shipped" && (
                <ActionForm action={refreshPrintfulAction} submit="Check Printful for updates" className="mt-4">
                  <input type="hidden" name="orderNumber" value={order.number} />
                </ActionForm>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
