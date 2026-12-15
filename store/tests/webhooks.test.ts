import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn(async () => null);
vi.mock("@/server/orders", () => ({ refreshFromPrintful: refresh, syncOpenPrintfulOrders: async () => ({ checked: 0, open: 0 }) }));

afterEach(() => {
  refresh.mockClear();
  delete process.env.PRINTFUL_WEBHOOK_SECRET;
  delete process.env.CRON_SECRET;
});

describe("Printful webhook", () => {
  const post = async (secret: string) => {
    const { POST } = await import("@/app/api/printful/webhook/route");
    return POST(
      new Request(`https://shop.test/api/printful/webhook?secret=${secret}`, {
        method: "POST",
        body: JSON.stringify({ type: "package_shipped", data: { order: { external_id: "AG-1001" } } }),
      }),
    );
  };

  it("rejects calls without the secret and re-reads the order from Printful otherwise", async () => {
    process.env.PRINTFUL_WEBHOOK_SECRET = "s3cret-value";
    expect((await post("wrong-value!")).status).toBe(403);
    expect(refresh).not.toHaveBeenCalled();
    expect((await post("s3cret-value")).status).toBe(200);
    expect(refresh).toHaveBeenCalledWith("AG-1001");
  });

  it("is closed when no secret is configured", async () => {
    expect((await post("")).status).toBe(403);
  });
});

describe("daily cron route", () => {
  it("needs the cron secret", async () => {
    process.env.CRON_SECRET = "c";
    const { GET } = await import("@/app/api/cron/printful/route");
    expect((await GET(new Request("https://shop.test/api/cron/printful"))).status).toBe(401);
    expect((await GET(new Request("https://shop.test/api/cron/printful", { headers: { authorization: "Bearer c" } }))).status).toBe(200);
  });
});
