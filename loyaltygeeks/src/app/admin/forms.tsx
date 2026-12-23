"use client";

import { useActionState, useState } from "react";
import { PendingButton } from "@/components/pending-button";
import { Button, Field, Input, Select } from "@/components/ui";
import {
  addAdminAction,
  adminSetupLinkAction,
  createBusinessAction,
  deleteBusinessAction,
  newSetupLinkAction,
  type LinkState,
} from "./actions";

function CopyLink({ state }: { state: LinkState }) {
  const [copied, setCopied] = useState(false);
  if (!state.link) {
    if (!state.note) return null;
    return <p className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-200">{state.note}</p>;
  }
  return (
    <div className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm ring-1 ring-emerald-200">
      <div className="font-semibold text-emerald-900">
        {state.note ?? (state.created ? `${state.created} is ready.` : "New setup link ready.")} Send this link to {state.email}:
      </div>
      <div className="mt-2 flex gap-2">
        <input readOnly value={state.link} className="min-w-0 flex-1 rounded-lg bg-white px-3 py-2 font-mono text-xs ring-1 ring-emerald-200" onFocus={(e) => e.currentTarget.select()} />
        <Button
          type="button"
          variant="secondary"
          onClick={() => navigator.clipboard.writeText(state.link!).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-emerald-800">They choose their own password with it. It works once and expires in 7 days.</p>
    </div>
  );
}

export function CreateBusinessForm() {
  const [state, action, pending] = useActionState(createBusinessAction, {});
  const [trial, setTrial] = useState("14");
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <Field label="Business name">
        <Input name="businessName" required placeholder="Sunny Side Cafe" />
      </Field>
      <Field label="First location">
        <Input name="locationName" placeholder="Downtown" />
      </Field>
      <Field label="Owner name">
        <Input name="ownerName" required />
      </Field>
      <Field label="Owner email">
        <Input name="email" type="email" required />
      </Field>
      <Field label="Access">
        <Select name="trial" value={trial} onChange={(e) => setTrial(e.target.value)}>
          <option value="7">7-day trial</option>
          <option value="14">14-day trial</option>
          <option value="30">30-day trial</option>
          <option value="60">60-day trial</option>
          <option value="90">90-day trial</option>
          <option value="custom">Custom trial length…</option>
          <option value="none">Full access (no trial)</option>
        </Select>
      </Field>
      {trial === "custom" ? (
        <Field label="Trial length in days">
          <Input name="customDays" type="number" min={1} max={3650} required />
        </Field>
      ) : (
        <div className="hidden md:block" />
      )}
      <div className="md:col-span-2">
        {state.error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">{state.error}</p>}
        <Button disabled={pending}>{pending ? "Creating…" : "Create business"}</Button>
        <CopyLink state={state} />
      </div>
    </form>
  );
}

export function SetupLinkButton({ orgId }: { orgId: string }) {
  const [state, action, pending] = useActionState(newSetupLinkAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="orgId" value={orgId} />
      <button disabled={pending} className="text-xs font-semibold text-brand-600 hover:underline disabled:opacity-50">
        {pending ? "Making link…" : "New setup link"}
      </button>
      {state.error && <p className="mt-1 text-xs text-red-600">{state.error}</p>}
      <CopyLink state={state} />
    </form>
  );
}

export function AddAdminForm() {
  const [state, action, pending] = useActionState(addAdminAction, {});
  return (
    <form action={action} className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <Field label="Name">
        <Input name="name" placeholder="Only needed if they don't have a login yet" />
      </Field>
      <Field label="Email">
        <Input name="email" type="email" required />
      </Field>
      <Button disabled={pending}>{pending ? "Adding…" : "Add admin"}</Button>
      <div className="md:col-span-3">
        {state.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">{state.error}</p>}
        <CopyLink state={state} />
      </div>
    </form>
  );
}

export function AdminSetupLinkButton({ email }: { email: string }) {
  const [state, action, pending] = useActionState(adminSetupLinkAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="email" value={email} />
      <button disabled={pending} className="text-xs font-semibold text-brand-600 hover:underline disabled:opacity-50">
        {pending ? "Making link…" : "New setup link"}
      </button>
      {state.error && <p className="mt-1 text-xs text-red-600">{state.error}</p>}
      <CopyLink state={state} />
    </form>
  );
}

export function DeleteBusinessButton({ orgId, name }: { orgId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg px-2 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-300 hover:bg-red-50"
      >
        Delete
      </button>
    );
  }
  // Same rule as deleteConfirmed() on the server.
  const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
  const matches = norm(typed) === "delete" || norm(typed) === norm(name);
  return (
    <form action={deleteBusinessAction} className="mt-2 w-full max-w-xs rounded-xl bg-red-50 p-3 ring-1 ring-red-200">
      <input type="hidden" name="orgId" value={orgId} />
      <p className="text-xs text-red-800">
        <b>{name}</b> stops working right away for its team and customers, and a paid plan is canceled. You can restore
        it for 1 month. After that its customers, orders, points and team logins are erased for good.
      </p>
      <label className="mt-2 block text-xs font-medium text-red-900">
        Type <b>DELETE</b> to confirm
        <input
          name="confirm"
          placeholder="DELETE"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          className="mt-1 w-full rounded-lg bg-white px-2 py-1 text-xs ring-1 ring-red-300"
        />
      </label>
      <div className="mt-2 flex gap-2">
        <PendingButton
          disabled={!matches}
          className="rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
        >
          Delete business
        </PendingButton>
        <button type="button" onClick={() => { setOpen(false); setTyped(""); }} className="text-xs font-semibold text-slate-600 hover:underline">
          Cancel
        </button>
      </div>
    </form>
  );
}
