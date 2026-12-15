import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { Button, Field, Flash, Input } from "@/components/ui";
import { adminRecoveryEnabled } from "@/server/platform";
import { recoverWithCode } from "../actions";

/** Not linked anywhere. Exists only while ADMIN_RECOVERY_CODE is set on the server. */
async function Body({ searchParams }: { searchParams: PageProps<"/recover">["searchParams"] }) {
  await connection();
  if (!adminRecoveryEnabled()) notFound();
  const sp = await searchParams;
  return (
    <>
      <Flash error={typeof sp.error === "string" ? sp.error : undefined} />
      <form action={recoverWithCode} className="space-y-4">
        <Field label="Admin email">
          <Input name="email" type="email" required autoComplete="email" />
        </Field>
        <Field label="Recovery code" hint="The ADMIN_RECOVERY_CODE secret you set on the server.">
          <Input name="code" type="password" required autoComplete="off" />
        </Field>
        <Button className="w-full py-2.5">Continue</Button>
      </form>
    </>
  );
}

export default function RecoverPage({ searchParams }: PageProps<"/recover">) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Admin recovery</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">Choose a new password for the platform admin account.</p>
      <Suspense>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}
