import { appleConfig, updatedApplePasses } from "@/server/wallet";

/** Apple Wallet web service: which of this device's passes changed since the last check. */
export async function GET(req: Request, ctx: RouteContext<"/api/wallet/apple/v1/devices/[device]/registrations/[passType]">) {
  const { device, passType } = await ctx.params;
  const cfg = appleConfig();
  if (!cfg || passType !== cfg.passTypeId || !/^[\w-]{1,200}$/.test(device)) return new Response(null, { status: 404 });
  const result = await updatedApplePasses(device, new URL(req.url).searchParams.get("passesUpdatedSince"));
  if (!result) return new Response(null, { status: 204 });
  return Response.json(result);
}
