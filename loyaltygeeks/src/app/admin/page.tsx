import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { listBusinesses, listDeletedBusinesses, listPlatformAdmins } from "@/server/platform";
import { PendingButton } from "@/components/pending-button";
import {
  Badge,
  Card,
  Empty,
  Flash,
  PageHeader,
  Stat,
  Table,
  Td,
} from "@/components/ui";
import { openBusinessAction, removeAdminAction, restoreBusinessAction, updateAccessAction } from "./actions";
import { AddAdminForm, AdminSetupLinkButton, CreateBusinessForm, DeleteBusinessButton, SetupLinkButton } from "./forms";
import { AdminHeader } from "./header";
import { lux } from "../lux";
import { AccessBadge } from "./status";

export const metadata: Metadata = {
  title: "LoyaltyGeeks",
  robots: { index: false, follow: false },
};

type Biz = Awaited<ReturnType<typeof listBusinesses>>[number];

function AccessForm({ b }: { b: Biz }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={openBusinessAction}>
        <input type="hidden" name="orgId" value={b.id} />
        <PendingButton className="rounded-lg bg-slate-900 px-2 py-1 text-xs font-semibold text-white hover:bg-slate-800">Open dashboard</PendingButton>
      </form>
      <form action={updateAccessAction} className="flex items-center gap-1">
        <input type="hidden" name="orgId" value={b.id} />
        <input type="hidden" name="op" value="extend" />
        <select
          name="days"
          defaultValue="14"
          className="rounded-lg bg-white py-1 pr-7 pl-2 text-xs ring-1 ring-slate-300"
          aria-label="Days to add"
        >
          {[7, 14, 30, 60, 90, 180, 365].map((d) => (
            <option key={d} value={d}>
              +{d} days
            </option>
          ))}
        </select>
        <PendingButton className="rounded-lg bg-brand-600 px-2 py-1 text-xs font-semibold text-white hover:bg-brand-700">
          Add trial
        </PendingButton>
      </form>
      {b.plan !== "active" && <OpButton b={b} op="full" label="Full access" />}
      {b.plan === "trial" && b.ok && (
        <OpButton b={b} op="end_trial" label="End trial" />
      )}
      {b.suspended ? (
        <OpButton b={b} op="resume" label="Resume" />
      ) : (
        <OpButton b={b} op="suspend" label="Pause" danger />
      )}
      <DeleteBusinessButton orgId={b.id} name={b.name} />
    </div>
  );
}

function OpButton({
  b,
  op,
  label,
  danger,
}: {
  b: Biz;
  op: string;
  label: string;
  danger?: boolean;
}) {
  return (
    <form action={updateAccessAction}>
      <input type="hidden" name="orgId" value={b.id} />
      <input type="hidden" name="op" value={op} />
      <PendingButton
        className={`rounded-lg px-2 py-1 text-xs font-semibold ring-1 ${danger ? "text-red-600 ring-red-200 hover:bg-red-50" : "text-slate-700 ring-slate-300 hover:bg-slate-50"}`}
      >
        {label}
      </PendingButton>
    </form>
  );
}

const VIEWS = {
  active: { label: "Active", test: (b: Biz) => b.ok },
  trial: { label: "On trial", test: (b: Biz) => b.ok && b.plan === "trial" },
  full: { label: "Full access", test: (b: Biz) => b.ok && b.plan === "active" },
  ended: { label: "Ended or paused", test: (b: Biz) => !b.ok },
  all: { label: "All", test: () => true },
} as const;
type View = keyof typeof VIEWS;

async function AdminContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin">["searchParams"];
}) {
  const auth = await requirePlatformAdmin();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const view: View =
    typeof sp.view === "string" && sp.view in VIEWS
      ? (sp.view as View)
      : "active";
  const [all, admins, deleted] = await Promise.all([listBusinesses(), listPlatformAdmins(), listDeletedBusinesses()]);
  const count = (v: View) => all.filter(VIEWS[v].test).length;
  const list = all.filter(VIEWS[view].test);

  return (
    <div className={`${lux} min-h-screen bg-slate-50`}>
      <AdminHeader email={auth.user.email} tab="businesses" />
      <main className="mx-auto max-w-7xl px-4 py-8 md:px-8 md:py-10">
        <PageHeader
          title="Businesses"
          subtitle="Create customer accounts, give trials, control access and manage admins. Only platform admins can see this page."
        />
        <Flash {...flash} />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Link href="/admin?view=active#accounts">
            <Stat
              icon="check"
             
              label="Active accounts"
              value={count("active")}
              hint="Trial or full access"
            />
          </Link>
          <Link href="/admin?view=trial#accounts">
            <Stat
              icon="clock"
             
              label="On trial"
              value={count("trial")}
            />
          </Link>
          <Link href="/admin?view=full#accounts">
            <Stat icon="gift" label="Full access" value={count("full")} />
          </Link>
          <Link href="/admin?view=ended#accounts">
            <Stat
              icon="pin"
             
              label="Ended or paused"
              value={count("ended")}
            />
          </Link>
        </div>

        <Card title="Add a customer account" className="mt-6">
          <p className="-mt-2 mb-4 text-sm text-slate-500">
            Creates the business, its first location and the owner&apos;s login. You get a link to send them so they pick their own password.
          </p>
          <CreateBusinessForm />
        </Card>

        <div id="accounts" className="mt-6 scroll-mt-4">
          <Card
            title={`${VIEWS[view].label} accounts (${list.length})`}
            actions={
              <nav className="flex flex-wrap gap-1">
                {(Object.keys(VIEWS) as View[]).map((v) => (
                  <Link
                    key={v}
                    href={`/admin?view=${v}#accounts`}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${v === view ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {VIEWS[v].label} · {count(v)}
                  </Link>
                ))}
              </nav>
            }
          >
            {flash.error && <Flash error={flash.error} />}
            {list.length === 0 ? (
              <Empty>No accounts here.</Empty>
            ) : (
              <Table
                head={[
                  "Business",
                  "Owner",
                  "Access",
                  "Trial ends",
                  "Activity",
                  "Manage",
                ]}
              >
                {list.map((b) => (
                  <tr key={b.id}>
                    <Td>
                      <div className="font-semibold text-slate-900">
                        <Link href={`/admin/reports/${b.id}`} className="hover:text-brand-700 hover:underline">
                          {b.name}
                        </Link>
                      </div>
                      <div className="text-xs text-slate-500">
                        Joined {b.createdAt}
                      </div>
                    </Td>
                    <Td>
                      <div>{b.ownerName ?? "—"}</div>
                      <div className="text-xs text-slate-500">
                        {b.ownerEmail}
                      </div>
                      <div className="mt-1">
                        <SetupLinkButton orgId={b.id} />
                      </div>
                    </Td>
                    <Td>
                      <AccessBadge b={b} />
                    </Td>
                    <Td className="whitespace-nowrap text-slate-600">
                      {b.plan === "trial"
                        ? (b.trialEndsAt ?? "No end date")
                        : "—"}
                    </Td>
                    <Td className="whitespace-nowrap text-xs text-slate-500">
                      {b.orders30d} order{b.orders30d === 1 ? "" : "s"} (30
                      days)
                      <br />
                      {b.customers} customer{b.customers === 1 ? "" : "s"} ·{" "}
                      {b.locations} location{b.locations === 1 ? "" : "s"}
                      <br />
                      Last login: {b.lastLogin ?? "never"}
                      <br />
                      <Link href={`/admin/reports/${b.id}`} className="font-semibold text-brand-600 hover:underline">
                        See report →
                      </Link>
                    </Td>
                    <Td>
                      <AccessForm b={b} />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
        {deleted.length > 0 && (
          <div id="deleted" className="mt-6 scroll-mt-4">
            <Card title={`Deleted businesses (${deleted.length})`}>
              <p className="-mt-2 mb-4 text-sm text-slate-500">
                Deleted businesses are off for everyone. Restore one within 1 month to bring back all its data. A paid plan has to be started again.
              </p>
              <Table head={["Business", "Deleted", "Erased for good", ""]}>
                {deleted.map((d) => (
                  <tr key={d.id}>
                    <Td>
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-xs text-slate-500">
                        {d.customers} customer{d.customers === 1 ? "" : "s"}
                      </div>
                    </Td>
                    <Td className="text-xs text-slate-500">
                      {d.deletedOn}
                      {d.deletedBy && <div>by {d.deletedBy}</div>}
                    </Td>
                    <Td className="text-xs text-slate-500">{d.erasedOn}</Td>
                    <Td>
                      <form action={restoreBusinessAction}>
                        <input type="hidden" name="orgId" value={d.id} />
                        <PendingButton className="rounded-lg bg-brand-600 px-2 py-1 text-xs font-semibold text-white hover:bg-brand-700">Restore</PendingButton>
                      </form>
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
        )}
        <div id="admins" className="mt-6 scroll-mt-4">
          <Card title={`Platform admins (${admins.length})`}>
            <p className="-mt-2 mb-4 text-sm text-slate-500">
              Admins can open this page, create customer accounts, change trials and add or remove other admins.
            </p>
            <AddAdminForm />
            {admins.length > 0 && (
              <div className="mt-5">
                <Table head={["Admin", "Added", "Login", ""]}>
                  {admins.map((a) => (
                    <tr key={a.email}>
                      <Td>
                        <div className="font-semibold text-slate-900">{a.name ?? "—"}</div>
                        <div className="text-xs text-slate-500">{a.email}</div>
                      </Td>
                      <Td className="text-xs text-slate-500">
                        {a.fromEnv ? (
                          <Badge tone="brand">Server setting</Badge>
                        ) : (
                          <>
                            {a.addedOn}
                            {a.addedBy && <div>by {a.addedBy}</div>}
                          </>
                        )}
                      </Td>
                      <Td className="text-xs text-slate-500">
                        {a.hasLogin ? `Last login: ${a.lastLogin ?? "never"}` : "No login yet"}
                        {a.hasLogin && (
                          <div className="mt-1">
                            <AdminSetupLinkButton email={a.email} />
                          </div>
                        )}
                      </Td>
                      <Td>
                        {a.email === auth.user.email.toLowerCase() ? (
                          <span className="text-xs text-slate-400">You</span>
                        ) : a.fromEnv ? (
                          <span className="text-xs text-slate-400" title="Set in PLATFORM_ADMIN_EMAILS">Can&apos;t remove here</span>
                        ) : (
                          <form action={removeAdminAction}>
                            <input type="hidden" name="email" value={a.email} />
                            <PendingButton className="rounded-lg px-2 py-1 text-xs font-semibold text-red-600 ring-1 ring-red-200 hover:bg-red-50">
                              Remove admin
                            </PendingButton>
                          </form>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </Card>
        </div>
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
