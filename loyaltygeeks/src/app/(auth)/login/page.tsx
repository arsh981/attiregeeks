import Link from "next/link";
import { Suspense } from "react";
import { Button, Field, Flash, Input } from "@/components/ui";
import { login } from "../actions";

async function Next({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  return typeof sp.next === "string" ? <input type="hidden" name="next" value={sp.next} /> : null;
}

async function Error({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  return <Flash error={typeof sp.error === "string" ? sp.error : undefined} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">Log in to manage your business.</p>
      <Suspense>
        <Error searchParams={searchParams} />
      </Suspense>
      <form action={login} className="space-y-4">
        <Suspense>
          <Next searchParams={searchParams} />
        </Suspense>
        <Field label="Email">
          <Input name="email" type="email" required autoComplete="email" />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" required autoComplete="current-password" />
        </Field>
        <div className="-mt-2 text-right text-sm">
          <Link href="/forgot" className="font-medium text-brand-600 hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button className="w-full py-2.5">Log in</Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        New here?{" "}
        <Link href="/signup" className="font-semibold text-brand-600 hover:underline">
          Create your business
        </Link>
      </p>
    </>
  );
}
