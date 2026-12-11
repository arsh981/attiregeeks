import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/icons";
import { Button, Field, Flash, Input } from "@/components/ui";
import { adminLogin } from "../actions";

async function Error({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const sp = await searchParams;
  return <Flash error={typeof sp.error === "string" ? sp.error : undefined} />;
}

export default function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6">
      <Link href="/" className="mb-8">
        <Logo dark size="lg" />
      </Link>
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl md:p-9">
        <span className="inline-flex items-center rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white">Super admin</span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">Platform login</h1>
        <p className="mt-1 mb-6 text-sm text-slate-500">See and manage every business on LoyaltyGeeks.</p>
        <Suspense>
          <Error searchParams={searchParams} />
        </Suspense>
        <form action={adminLogin} className="space-y-4">
          <Field label="Email">
            <Input name="email" type="email" required autoComplete="username" />
          </Field>
          <Field label="Password">
            <Input name="password" type="password" required autoComplete="current-password" />
          </Field>
          <Button className="w-full py-2.5">Log in</Button>
        </form>
      </div>
    </div>
  );
}
