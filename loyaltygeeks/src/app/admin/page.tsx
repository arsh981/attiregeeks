import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { listBusinesses } from "@/server/platform";
import { Logo } from "@/components/icons";
import { Badge, Card, Empty, Flash, PageHeader, Stat, Table, Td } from "@/components/ui";
import { updateAccessAction } from "./actions";
import { CreateBusinessForm, SetupLinkButton } from "./forms";

export const metadata: Metadata = { title: "LoyaltyGeeks", robots: { index: false, follow: false } };

type Biz = Awaited<ReturnType<typeof listBusinesses>>[number];

function Status({ b }: { b: Biz }) {
  if (b.suspended) return <Badge tone="red">Paused</Badge>;
  if (b.plan === "active") return <Badge tone="green">Full access</Badge>;
  if (!b.ok) return <Badge tone="gray">Trial ended</Badge>;
  if (b.daysLeft === null) return <Badge tone="blue">Trial</Badge>;
  return <Badge tone={b.daysLeft <= 3 ? "amber" : "blue"}>Trial · {b.daysLeft}d left</Badge>;
}

function AccessForm({ b }: { b: Biz }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={updateAccessAction} className="flex items-center gap-1">
        <input type="hidden" name="orgId" value={b.id} />
        <input type="hidden" name="op" value="extend" />
        <select name="days" defaultValue="14" className="rounded-lg bg-white py-1 pr-7 pl-2 text-xs ring-1 ring-slate-300" aria-label="Days to add">
          {[7, 14, 30, 60, 90, 180, 365].map((d) => (
            <option key={d} value={d}>
              +{d} days
            </option>
          ))}
        </select>
        <button className="rounded-lg bg-brand-600 px-2 py-1 text-xs font-semibold text-white hover:bg-brand-700">Add trial</button>
      </form>
      {b.plan !== "active" && <OpButton b={b} op="full" label="Full access" />}
      {b.plan === "trial" && b.ok && <OpButton b={b} op="end_trial" label="End trial" />}
      {b.suspended ? <OpButton b={b} op="resume" label="Resume" /> : <OpButton b={b} op="suspend" label="Pause" danger />}
    </div>
  );
}

function OpButton({ b, op, label, danger }: { b: Biz; op: string; label: string; danger?: boolean }) {
  return (
    <form action={updateAccessAction}>
      <input type="hidden" name="orgId" value={b.id} />
      <input type="hidden" name="op" value={op} />
      <button
        className={`rounded-lg px-2 py-1 text-xs font-semibold ring-1 ${danger ? "text-red-600 ring-red-200 hover:bg-red-50" : "text-slate-700 ring-slate-300 hover:bg-slate-50"}`}
      >
        {label}
      </button>
    </form>
  );
}

async function AdminContent({ searchParams }: { searchParams: PageProps<"/admin">["searchParams"] }) {
  const auth = await requirePlatformAdmin();
  const flash = flashFrom(await searchParams);
  const list = await listBusinesses();
  const onTrial = list.filter((b) => b.plan === "trial" && b.ok && !b.suspended).length;
  const full = list.filter((b) => b.plan === "active" && !b.suspended).length;
  const ended = list.filter((b) => !b.ok).length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 md:px-8">
          <div className="flex items-center gap-3">
            <Logo />
            <Badge tone="brand">Admin</Badge>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-slate-500 sm:inline">{auth.user.email}</span>
            <Link href="/dashboard" className="font-semibold text-brand-600 hover:underline">
              My dashboard →
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 md:px-8 md:py-10">
        <PageHeader title="Businesses" subtitle="Create accounts, give trials and control access. Only you can see this page." />
        <Flash {...flash} />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat icon="pin" label="Businesses" value={list.length} />
          <Stat icon="clock" tone="sky" label="On trial" value={onTrial} />
          <Stat icon="check" tone="green" label="Full access" value={full} />
          <Stat icon="gift" tone="amber" label="Trial ended or paused" value={ended} />
        </div>

        <Card title="Create a business" className="mt-6">
          <CreateBusinessForm />
        </Card>

        <Card title="All businesses" className="mt-6">
          {list.length === 0 ? (
            <Empty>No businesses yet.</Empty>
          ) : (
            <Table head={["Business", "Owner", "Access", "Trial ends", "Size", "Manage"]}>
              {list.map((b) => (
                <tr key={b.id}>
                  <Td>
                    <div className="font-semibold text-slate-900">{b.name}</div>
                    <div className="text-xs text-slate-500">Joined {b.createdAt}</div>
                  </Td>
                  <Td>
                    <div>{b.ownerName ?? "—"}</div>
                    <div className="text-xs text-slate-500">{b.ownerEmail}</div>
                    <div className="mt-1">
                      <SetupLinkButton orgId={b.id} />
                    </div>
                  </Td>
                  <Td>
                    <Status b={b} />
                  </Td>
                  <Td className="whitespace-nowrap text-slate-600">{b.plan === "trial" ? (b.trialEndsAt ?? "No end date") : "—"}</Td>
                  <Td className="whitespace-nowrap text-xs text-slate-500">
                    {b.locations} location{b.locations === 1 ? "" : "s"}
                    <br />
                    {b.customers} customer{b.customers === 1 ? "" : "s"}
                  </Td>
                  <Td>
                    <AccessForm b={b} />
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </main>
    </div>
  );
}

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <AdminContent searchParams={searchParams} />
    </Suspense>
  );
}
