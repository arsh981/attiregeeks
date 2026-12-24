import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Field, Flash, Input } from "@/components/ui";
import { getAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { changePassword } from "../actions";

/** Change your own password: everyone on a team, whatever their role. */
export default async function PasswordPage({ searchParams }: PageProps<"/password">) {
  const auth = await getAuth();
  if (!auth) redirect("/login?next=/password");
  const sp = await searchParams;
  const next = sp.next === "/scanner" ? "/scanner" : "/dashboard";
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Change your password</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        For {auth.user.email}. If someone else set your password for you, pick a new one only you know.
      </p>
      <Flash {...flashFrom(sp)} />
      <form action={changePassword} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="username" value={auth.user.email} autoComplete="username" />
        <Field label="Current password">
          <Input name="current" type="password" required autoComplete="current-password" />
        </Field>
        <Field label="New password" hint="At least 8 characters.">
          <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Field label="New password again">
          <Input name="again" type="password" required minLength={8} autoComplete="new-password" />
        </Field>
        <Button className="w-full py-2.5">Save new password</Button>
      </form>
      <p className="mt-4 text-center text-xs text-slate-500">This logs you out on every other phone and computer.</p>
      <p className="mt-4 text-center text-sm">
        <Link href={next} className="font-semibold text-brand-600 hover:underline">
          Cancel
        </Link>
      </p>
    </>
  );
}
