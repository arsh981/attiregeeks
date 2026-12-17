import { getAuth } from "@/lib/auth";
import { getReceipt } from "@/server/staff";
import { isUuid } from "@/server/wallet";

/** A receipt photo staff took with a points add. Managers and owners of that business only. */
export async function GET(_req: Request, ctx: RouteContext<"/api/receipts/[id]">) {
  const { id } = await ctx.params;
  const auth = await getAuth();
  if (!auth || auth.role === "staff" || !isUuid(id)) return new Response("Not found", { status: 404 });
  const r = await getReceipt(auth.org.id, id);
  // Managers tied to one location only see that location's receipts.
  if (r && auth.locationScope && r.locationId !== auth.locationScope) return new Response("Not found", { status: 404 });
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(r.data, "base64"), {
    headers: { "content-type": r.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" },
  });
}
