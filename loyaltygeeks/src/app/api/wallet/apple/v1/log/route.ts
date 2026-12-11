/** Apple Wallet web service: error messages from iPhones (kept in the server log). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { logs?: unknown } | null;
  if (Array.isArray(body?.logs)) for (const line of body.logs.slice(0, 20)) console.warn("[wallet] Apple Wallet:", String(line).slice(0, 500));
  return new Response(null, { status: 200 });
}
