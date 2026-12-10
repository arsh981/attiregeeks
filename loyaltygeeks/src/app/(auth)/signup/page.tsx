import Link from "next/link";
import { Suspense } from "react";
import { Button, Field, Flash, Input } from "@/components/ui";
import { signup } from "../actions";

async function Error({ searchParams }: { searchParams: PageProps<"/signup">["searchParams"] }) {
  const sp = await searchParams;
  return <Flash error={typeof sp.error === "string" ? sp.error : undefined} />;
}

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Create your business</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">Free to start. Ordering, loyalty, CRM and reviews in one place.</p>
      <Suspense>
        <Error searchParams={searchParams} />
      </Suspense>
      <form action={signup} className="space-y-4">
        <Field label="Business name">
          <Input name="businessName" required placeholder="Sunny Side Cafe" />
        </Field>
        <Field label="First location name" hint="You can add more locations or franchises later.">
          <Input name="locationName" placeholder="Downtown" />
        </Field>
        <Field label="Your name">
          <Input name="ownerName" required autoComplete="name" />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" required autoComplete="email" />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Button className="w-full">Create account</Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </>
  );
}
