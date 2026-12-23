import Link from "next/link";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { Button, Field, Flash, Input } from "@/components/ui";
import { CLOVER_PENDING_COOKIE, openPendingGrant } from "@/server/clover";
import { signup } from "../actions";

async function SignupForm({ searchParams }: { searchParams: PageProps<"/signup">["searchParams"] }) {
  const sp = await searchParams;
  // Installed from Clover: pre-fill from the merchant's Clover details.
  const grant = await openPendingGrant((await cookies()).get(CLOVER_PENDING_COOKIE)?.value);
  const m = grant?.merchant;
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">{grant ? "Finish setting up LoyaltyGeeks" : "Create your business"}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        {grant
          ? `Clover approved${m?.name ? ` for ${m.name}` : ""}. Check your details and choose a password, and your Clover POS connects right away.`
          : "Free to start. Ordering, loyalty, CRM and reviews in one place."}
      </p>
      <Flash error={typeof sp.error === "string" ? sp.error : undefined} />
      <form action={signup} className="space-y-4">
        {grant && <input type="hidden" name="clover" value="1" />}
        <Field label="Business name">
          <Input name="businessName" required placeholder="Sunny Side Cafe" defaultValue={m?.name ?? undefined} />
        </Field>
        <Field label="First location name" hint="You can add more locations or franchises later.">
          <Input name="locationName" placeholder="Downtown" defaultValue={m?.city ?? undefined} />
        </Field>
        <Field label="Your name">
          <Input name="ownerName" required autoComplete="name" defaultValue={m?.ownerName ?? undefined} />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" required autoComplete="email" defaultValue={m?.email ?? undefined} />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Button className="w-full">{grant ? "Create account and connect Clover" : "Create account"}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link href={grant ? "/login?next=/api/clover/finish" : "/login"} className="font-semibold text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </>
  );
}

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <Suspense>
      <SignupForm searchParams={searchParams} />
    </Suspense>
  );
}
