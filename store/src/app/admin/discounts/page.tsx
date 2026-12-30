import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { CODE_PARAM } from "@/lib/discount";
import { formatMoney } from "@/lib/money";
import { adminTimeZone } from "@/server/admin-stats";
import { offerMessage } from "@/lib/whatsapp-channel";
import { appUrl, storeCurrency } from "@/server/config";
import { listCodes, offerStats } from "@/server/discount-admin";
import { getTheme } from "@/server/theme";
import { Badge, Card, EmptyState, PageHeader, tableClass, theadClass } from "../_ui/kit";
import { inputClass } from "../input-class";
import { ActionForm } from "../ui";
import { ShareOffer } from "./share-offer";
import { createCodeAction, deleteCodeAction, setCodeActiveAction } from "./actions";

export const metadata = { title: "Discounts", robots: { index: false } };

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

export default async function AdminDiscounts() {
  await requireAdmin();
  const [codes, offer, theme] = await Promise.all([listCodes(), offerStats(), getTheme()]);
  const money = (cents: number) => formatMoney(cents, storeCurrency());
  const now = new Date();
  // endsAt is the first moment after the last day.
  const lastDay = (end: Date) => new Date(end.getTime() - 1).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: adminTimeZone() });

  const usable = (c: (typeof codes)[number]) => c.active && !(c.endsAt && c.endsAt <= now) && !(c.maxUses !== null && c.uses >= c.maxUses);

  function status(c: (typeof codes)[number]) {
    if (!c.active) return <Badge>Off</Badge>;
    if (c.endsAt && c.endsAt <= now) return <Badge>Ended</Badge>;
    if (c.maxUses !== null && c.uses >= c.maxUses) return <Badge>Used up</Badge>;
    return <Badge tone="green">On</Badge>;
  }

  return (
    <>
      <PageHeader title="Discounts" description="Make codes that shoppers type in their cart. They take a percent off the items, not shipping." />

      <Card title="Create a code">
        <ActionForm action={createCodeAction} submit="Create code" pendingText="Creating…" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Code" hint="Letters, numbers, dashes">
              <input name="code" required maxLength={30} placeholder="SUMMER20" autoComplete="off" className={`${inputClass} uppercase placeholder:normal-case`} />
            </Field>
            <Field label="Percent off" hint="1 to 90">
              <input name="percent" type="number" required min={1} max={90} placeholder="20" className={inputClass} />
            </Field>
            <Field label="Last day (optional)" hint="Empty: no end">
              <input name="lastDay" type="date" className={inputClass} />
            </Field>
            <Field label="Total uses (optional)" hint="Empty: no limit">
              <input name="maxUses" type="number" min={1} max={999999} className={inputClass} />
            </Field>
            <Field label="Minimum spend (optional)" hint={`${storeCurrency().toUpperCase()}, before shipping`}>
              <input name="minimum" type="number" min={0} step="0.01" className={inputClass} />
            </Field>
          </div>
        </ActionForm>
      </Card>

      <Card title="Your codes" padded={false} className="mt-6">
        {codes.length === 0 ? (
          <EmptyState icon="discount" title="No codes yet">
            Codes you create show here, with how often they were used.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  {["Code", "Off", "Rules", "Used", "Status", ""].map((h, i) => (
                    <th key={i} className="px-5 py-3">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {codes.map((c) => {
                  const rules = [c.minCents ? `Spend ${money(c.minCents)} or more` : "", c.endsAt ? `Last day ${lastDay(c.endsAt)}` : ""].filter(Boolean);
                  return (
                    <tr key={c.code}>
                      <td className="px-5 py-3">
                        <span className="font-semibold">{c.code}</span>
                        <span className="block text-xs whitespace-nowrap text-neutral-500 select-all">{appUrl(`/?${CODE_PARAM}=${c.code}`)}</span>
                      </td>
                      <td className="px-5 tabular-nums">{c.percent}%</td>
                      <td className="px-5 whitespace-nowrap text-neutral-600">{rules.length ? rules.map((r) => <div key={r}>{r}</div>) : "None"}</td>
                      <td className="px-5 whitespace-nowrap tabular-nums">
                        {c.uses}
                        {c.maxUses !== null && ` of ${c.maxUses}`}
                        {c.offCents > 0 && <span className="block text-xs text-neutral-500">{money(c.offCents)} off in total</span>}
                      </td>
                      <td className="px-5">{status(c)}</td>
                      <td className="px-5">
                        <div className="flex justify-end gap-4 text-xs whitespace-nowrap">
                          {usable(c) && (
                            <ShareOffer
                              channel={theme.whatsapp.channel}
                              message={offerMessage({
                                code: c.code,
                                percent: c.percent,
                                minimum: c.minCents ? `${money(c.minCents)} ${storeCurrency().toUpperCase()}` : "",
                                lastDay: c.endsAt ? lastDay(c.endsAt) : "",
                                link: appUrl(`/?${CODE_PARAM}=${c.code}`),
                              })}
                            />
                          )}
                          <form action={setCodeActiveAction}>
                            <input type="hidden" name="code" value={c.code} />
                            <input type="hidden" name="active" value={c.active ? "0" : "1"} />
                            <button className="underline">{c.active ? "Turn off" : "Turn on"}</button>
                          </form>
                          {!c.active && (
                            <form action={deleteCodeAction}>
                              <input type="hidden" name="code" value={c.code} />
                              <button className="text-red-600 underline">Delete</button>
                            </form>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-black/5 px-5 py-3 text-xs text-neutral-500">The link under a code adds it to the shopper&apos;s cart for them. Turn a code off to be able to delete it.</p>
      </Card>

      <Card title="New visitor offer" className="mt-6" actions={theme.offer.show ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}>
        <p className="text-sm text-neutral-600">
          {theme.offer.percent}% off a first order, from the bar that pops up. {offer.given} {offer.given === 1 ? "code" : "codes"} given out, {offer.used} used.{" "}
          <Link href="/admin/theme" className="text-ink underline">
            Change it in Theme
          </Link>
        </p>
      </Card>
    </>
  );
}
