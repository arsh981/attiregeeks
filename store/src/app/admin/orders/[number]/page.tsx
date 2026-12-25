import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { adminTimeZone } from "@/server/admin-stats";
import { loadOrder, orderUrl } from "@/server/orders";
import { ActionForm } from "../../ui";
import { inputClass } from "../../input-class";
import { Badge, Card, FulfilmentBadge, PageHeader, Thumb, secondaryButtonClass } from "../../_ui/kit";
import { Icon } from "../../_ui/icons";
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
  const tz = adminTimeZone();
  const when = (d: Date | null | undefined) => d?.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: tz });
  const money = (c: number) => formatMoney(c, order.currency);

  return (
    <>
      <PageHeader
        back={{ href: "/admin/orders", label: "Orders" }}
        title={`Order #${order.number}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={order.paymentStatus === "paid" ? "green" : order.paymentStatus === "refunded" ? "neutral" : "amber"}>{order.paymentStatus}</Badge>
            {fulfillments.map((f) => (
              <FulfilmentBadge key={f.id} kind={f.kind} status={f.status} />
            ))}
            <span>{when(order.paidAt) ?? when(order.createdAt)}</span>
          </span>
        }
        actions={
          <a href={orderUrl(order)} target="_blank" rel="noreferrer" className={secondaryButtonClass}>
            <Icon name="external" className="size-4" /> Customer&apos;s page
          </a>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Items" padded={false}>
            <ul className="divide-y divide-black/[0.06]">
              {items.map((i) => (
                <li key={i.id} className="flex items-center gap-4 px-5 py-3 text-sm">
                  <Thumb src={i.imageUrl} size="size-14" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{i.productTitle}</div>
                    {i.variantTitle !== "Default Title" && <div className="text-neutral-500">{i.variantTitle}</div>}
                    <div className="mt-1">
                      <Badge tone={i.fulfillment === "manual" ? "amber" : "violet"}>{i.fulfillment === "manual" ? "Ship by hand" : "Printful"}</Badge>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-neutral-500">
                      {i.quantity} × {money(i.unitPriceCents)}
                    </div>
                    <div className="font-medium">{money(i.quantity * i.unitPriceCents)}</div>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-black/[0.06] px-5 py-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-neutral-500">Subtotal</dt>
                <dd className="tabular-nums">{money(order.subtotalCents)}</dd>
              </div>
              {order.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-neutral-500">
                    {order.discountPercent}% off ({order.discountCode})
                  </dt>
                  <dd className="tabular-nums">−{money(order.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-neutral-500">Shipping ({order.shippingMethod ?? "flat rate"})</dt>
                <dd className="tabular-nums">{money(order.shippingCents)}</dd>
              </div>
              <div className="flex justify-between pt-1 text-base font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{money(order.totalCents)}</dd>
              </div>
              {order.paidCurrency && order.paidAmount && order.paidCurrency !== order.currency && (
                <div className="flex justify-between text-neutral-500">
                  <dt>Customer paid</dt>
                  <dd className="tabular-nums">{formatMoney(order.paidAmount, order.paidCurrency)}</dd>
                </div>
              )}
            </dl>
          </Card>

          {fulfillments.map((f) => (
            <Card key={f.id} title={f.kind === "manual" ? "Shipped by your team" : "Printful"} actions={<FulfilmentBadge kind={f.kind} status={f.status} />}>
              {f.error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{f.error}</p>}
              {f.printfulOrderId && (
                <p className="text-sm text-neutral-600">
                  Printful order {f.printfulOrderId} ({f.printfulStatus})
                </p>
              )}
              {f.status === "shipped" && (
                <p className="mt-2 text-sm">
                  {f.carrier} {f.trackingNumber}{" "}
                  {f.trackingUrl && (
                    <a href={f.trackingUrl} className="underline" target="_blank" rel="noreferrer">
                      track
                    </a>
                  )}
                  {f.shippedAt && <span className="text-neutral-500"> · shipped {when(f.shippedAt)}</span>}
                  {f.customerNotifiedAt && <span className="text-neutral-500"> · customer emailed</span>}
                </p>
              )}
              {f.kind === "manual" && f.status !== "shipped" && order.paymentStatus === "paid" && (
                <ActionForm action={markShippedAction} submit="Mark shipped and email the customer" className="mt-2 space-y-3">
                  <input type="hidden" name="fulfillmentId" value={f.id} />
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input name="carrier" placeholder="Carrier (e.g. Canada Post)" className={inputClass} />
                    <input name="trackingNumber" placeholder="Tracking number" className={inputClass} />
                    <input name="trackingUrl" placeholder="Tracking link (optional)" className={inputClass} />
                  </div>
                </ActionForm>
              )}
              <div className="flex flex-wrap gap-3">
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
            </Card>
          ))}
        </div>

        <div className="space-y-6">
          <Card title="Customer">
            <p className="text-sm">{a?.name ?? "—"}</p>
            {order.email && (
              <a href={`mailto:${order.email}`} className="text-sm text-sky-700 hover:underline">
                {order.email}
              </a>
            )}
            {a?.phone && <p className="text-sm text-neutral-600">{a.phone}</p>}
          </Card>
          <Card title="Ship to">
            {a ? (
              <address className="text-sm not-italic leading-relaxed">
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
              </address>
            ) : (
              <p className="text-sm text-neutral-500">No address yet (not paid).</p>
            )}
          </Card>
          <Card title="Timeline">
            <ol className="space-y-3 border-l border-black/10 pl-4 text-sm">
              <li>
                <div className="font-medium">Checkout started</div>
                <div className="text-xs text-neutral-500">{when(order.createdAt)}</div>
              </li>
              {order.paidAt && (
                <li>
                  <div className="font-medium">Paid</div>
                  <div className="text-xs text-neutral-500">{when(order.paidAt)}</div>
                </li>
              )}
              {fulfillments
                .filter((f) => f.shippedAt)
                .map((f) => (
                  <li key={f.id}>
                    <div className="font-medium">{f.kind === "manual" ? "Shipped by your team" : "Shipped by Printful"}</div>
                    <div className="text-xs text-neutral-500">{when(f.shippedAt)}</div>
                  </li>
                ))}
              {order.paymentStatus === "refunded" && (
                <li>
                  <div className="font-medium">Refunded</div>
                </li>
              )}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
