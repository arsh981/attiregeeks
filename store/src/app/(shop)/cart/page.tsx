import { countries } from "@/lib/regions";
import { storeCurrency } from "@/server/config";
import { CartView } from "./cart-view";

export const metadata = { title: "Cart" };

export default function CartPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="heading-neon mb-6 text-3xl">Your cart</h1>
      <CartView currency={storeCurrency()} countries={countries()} />
    </div>
  );
}
