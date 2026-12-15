import Link from "next/link";
import { Suspense } from "react";
import { Button, Field, Flash, Input } from "@/components/ui";
import { requestPasswordReset } from "../actions";

async function Body({ searchParams }: { searchParams: PageProps<"/forgot">["searchParams"] }) {
  const sp = await searchParams;
  if (sp.sent === "1") {
    return (
      <p className="rounded-xl bg-brand-50 p-4 text-sm text-brand-900">
        If that email has an account, we&apos;ve sent it a link to choose a new password. The link works once and expires in 1 hour. Check your spam folder too.
      </p>
    );
  }
  return (
    <>
      <Flash error={typeof sp.error === "string" ? sp.error : undefined} />
      <form action={requestPasswordReset} className="space-y-4">
        <Field label="Email">
          <Input name="email" type="email" required autoComplete="email" />
        </Field>
        <Button className="w-full py-2.5">Email me a reset link</Button>
      </form>
    </>
  );
}

export default function ForgotPage({ searchParams }: PageProps<"/forgot">) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Forgot your password?</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">Enter the email you log in with and we&apos;ll send you a link to choose a new one.</p>
      <Suspense>
        <Body searchParams={searchParams} />
      </Suspense>
      <p className="mt-6 text-center text-sm text-slate-500">
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          Back to log in
        </Link>
      </p>
    </>
  );
}
