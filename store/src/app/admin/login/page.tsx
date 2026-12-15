import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { loginAction } from "../actions";

export const metadata = { title: "Admin sign in", robots: { index: false } };

export default function Login() {
  return (
    <div className="mx-auto max-w-sm px-4 py-20">
      <h1 className="mb-6 text-2xl font-black">Store admin</h1>
      <ActionForm action={loginAction} submit="Sign in">
        <input type="password" name="password" required autoFocus placeholder="Admin password" className={inputClass} />
      </ActionForm>
    </div>
  );
}
