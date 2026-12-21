import Link from "next/link";
import { Suspense } from "react";
import { Button, Field, Flash, Input } from "@/components/ui";
import { Icon } from "@/components/icons";
import { login } from "../actions";

async function Next({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  return typeof sp.next === "string" ? <input type="hidden" name="next" value={sp.next} /> : null;
}

async function Error({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  return <Flash error={typeof sp.error === "string" ? sp.error : undefined} />;
}

type Search = { searchParams: PageProps<"/login">["searchParams"] };

/** Sent here by the staff scanner, which needs a login first. */
async function forScanner(searchParams: Search["searchParams"]) {
  const { next } = await searchParams;
  return typeof next === "string" && /^\/scanner(\/|$)/.test(next);
}

function Heading({ scanner = false }: { scanner?: boolean }) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">{scanner ? "Staff scanner" : "Welcome back"}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        {scanner ? "Log in with your staff or owner account and the scanner opens." : "Log in to manage your business."}
      </p>
    </>
  );
}

async function HeadingFor({ searchParams }: Search) {
  return <Heading scanner={await forScanner(searchParams)} />;
}

/** Hidden once you're logging in for the scanner: it would only lead back to this page. */
async function ScannerLink({ searchParams }: Search) {
  if (await forScanner(searchParams)) return null;
  return (
    <Link
      href="/scanner"
      className="mt-4 flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
    >
      <Icon name="scan" className="h-4 w-4" /> Staff scanner
    </Link>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <Suspense fallback={<Heading />}>
        <HeadingFor searchParams={searchParams} />
      </Suspense>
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
      <Suspense>
        <ScannerLink searchParams={searchParams} />
      </Suspense>
      <p className="mt-6 text-center text-sm text-slate-500">
        New here?{" "}
        <Link href="/signup" className="font-semibold text-brand-600 hover:underline">
          Create your business
        </Link>
      </p>
    </>
  );
}
