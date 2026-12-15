import Link from "next/link";
import { Button, Field, Flash, Input } from "@/components/ui";
import { findSetupToken } from "@/server/platform";
import { finishSetup } from "../../actions";

export default async function SetupPage({ params, searchParams }: PageProps<"/setup/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const invite = await findSetupToken(token);
  const reset = sp.reset === "1";

  if (!invite) {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">Link expired</h1>
        <p className="mt-2 text-sm text-slate-500">
          This link has expired or was already used.{" "}
          <Link href="/forgot" className="font-semibold text-brand-600 hover:underline">
            Get a new link
          </Link>{" "}
          or{" "}
          <Link href="/login" className="font-semibold text-brand-600 hover:underline">
            log in
          </Link>
          .
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">{reset ? "Choose a new password" : `Welcome, ${invite.name.split(" ")[0]}`}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        {reset ? `For ${invite.email}.` : `Choose a password for ${invite.email} to finish setting up your account.`}
      </p>
      <Flash error={typeof sp.error === "string" ? sp.error : undefined} />
      <form action={finishSetup} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        {reset && <input type="hidden" name="reset" value="1" />}
        <Field label="New password" hint="At least 8 characters.">
          <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Button className="w-full py-2.5">{reset ? "Save new password" : "Set password and continue"}</Button>
      </form>
    </>
  );
}
