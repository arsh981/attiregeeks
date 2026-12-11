import { appleConfig, checkAppleAuth, registerAppleDevice, unregisterAppleDevice } from "@/server/wallet";

// Apple Wallet web service: an iPhone registers / unregisters a pass for update pushes.
type Ctx = RouteContext<"/api/wallet/apple/v1/devices/[device]/registrations/[passType]/[serial]">;

async function check(req: Request, ctx: Ctx) {
  const { device, passType, serial } = await ctx.params;
  const cfg = appleConfig();
  if (!cfg || passType !== cfg.passTypeId || !/^[\w-]{1,200}$/.test(device)) return { error: new Response(null, { status: 404 }) };
  if (!checkAppleAuth(serial, req.headers.get("authorization"))) return { error: new Response(null, { status: 401 }) };
  return { device, serial };
}

export async function POST(req: Request, ctx: Ctx) {
  const c = await check(req, ctx);
  if (c.error) return c.error;
  const body = (await req.json().catch(() => null)) as { pushToken?: unknown } | null;
  const pushToken = typeof body?.pushToken === "string" && /^[0-9a-f]{16,200}$/i.test(body.pushToken) ? body.pushToken : null;
  if (!pushToken) return new Response(null, { status: 400 });
  const status = await registerAppleDevice(c.device, c.serial, pushToken);
  return new Response(null, { status });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const c = await check(req, ctx);
  if (c.error) return c.error;
  await unregisterAppleDevice(c.device, c.serial);
  return new Response(null, { status: 200 });
}
