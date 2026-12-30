import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin-auth";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { loginAction } from "../actions";

export const metadata = { title: "Admin sign in", robots: { index: false } };

export default async function Login() {
  // A bookmark or old tab can point here: someone already signed in goes straight to the dashboard.
  if (await isAdmin()) redirect("/admin/home");
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-black/[0.06] bg-white p-8 shadow-sm">
      <div className="mb-6 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-neon-cyan to-neon-purple text-sm font-black text-white">AG</span>
        <div>
          <h1 className="text-lg font-bold">AttireGeeks admin</h1>
          <p className="text-sm text-neutral-500">Sign in to manage the store</p>
        </div>
      </div>
      <ActionForm action={loginAction} submit="Sign in">
        <input type="password" name="password" autoComplete="current-password" required autoFocus placeholder="Admin password" className={inputClass} />
      </ActionForm>
      </div>
    </div>
  );
}
