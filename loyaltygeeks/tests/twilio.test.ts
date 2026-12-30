import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl, sendMessage } from "@/server/messaging";
import { upsertCustomer } from "@/server/customers";
import { POST } from "@/app/api/twilio/inbound/route";

let orgId: string;

beforeEach(async () => {
  vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "token");
  vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "");
  vi.stubEnv("TWILIO_FROM_NUMBER", "+16045550100");
  const [org] = await db.insert(schema.organizations).values({ name: "Text Cafe", slug: `t-${randomUUID()}` }).returning();
  orgId = org.id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function text(response: () => Promise<Response>) {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => response());
  vi.stubGlobal("fetch", fetchMock);
  const c = await upsertCustomer(db, orgId, { phone: "+16045550101" });
  await sendMessage({ orgId, customerId: c.id, channel: "sms", to: "+16045550101", body: "Hi & hello!" });
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.customerId, c.id));
  return { m, calls: fetchMock.mock.calls };
}

describe("texts through the Twilio API", () => {
  it("posts the message and records its id", async () => {
    const { m, calls } = await text(async () => Response.json({ sid: "SM1" }, { status: 201 }));
    expect(m).toMatchObject({ status: "sent", providerId: "SM1" });
    const [url, init] = calls[0];
    expect(url).toBe("https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    expect(new Headers(init.headers).get("authorization")).toBe(`Basic ${btoa("ACtest:token")}`);
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      To: "+16045550101",
      From: "+16045550100",
      Body: "Text Cafe: Hi & hello! Reply STOP to opt out.",
    });
  });

  it("uses the messaging service when one is set", async () => {
    vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "MG1");
    const { calls } = await text(async () => Response.json({ sid: "SM1" }, { status: 201 }));
    const body = calls[0][1].body as URLSearchParams;
    expect(body.get("MessagingServiceSid")).toBe("MG1");
    expect(body.has("From")).toBe(false);
  });

  it("records Twilio's error message", async () => {
    const bad = await text(async () => Response.json({ code: 21211, message: "Invalid 'To' number" }, { status: 400 }));
    expect(bad.m).toMatchObject({ status: "failed", error: "Invalid 'To' number" });
  });

  it("records a network failure", async () => {
    const down = await text(async () => {
      throw new Error("network down");
    });
    expect(down.m).toMatchObject({ status: "failed", error: "network down" });
  });
});

describe("STOP replies", () => {
  const send = (from: string, signature: (params: Record<string, string>) => string) => {
    const params = { Body: "Stop", From: from };
    return POST(
      new Request(appUrl("/api/twilio/inbound"), {
        method: "POST",
        headers: { "x-twilio-signature": signature(params) },
        body: new URLSearchParams(params),
      }),
    );
  };
  // Twilio's documented scheme: URL followed by the sorted params, HMAC-SHA1 with the auth token.
  const sign = (p: Record<string, string>) =>
    createHmac("sha1", "token")
      .update(appUrl("/api/twilio/inbound") + Object.keys(p).sort().map((k) => k + p[k]).join(""))
      .digest("base64");

  it("unsubscribes on a correctly signed STOP and rejects a bad signature", async () => {
    const phone = `+1604${Math.floor(1e6 + Math.random() * 9e6)}`;
    const c = await upsertCustomer(db, orgId, { phone });
    const row = async () => (await db.select().from(schema.customers).where(eq(schema.customers.id, c.id)))[0];
    expect((await send(phone, () => "nope")).status).toBe(403);
    expect((await row()).unsubscribedAt).toBeNull();
    expect((await send(phone, sign)).status).toBe(200);
    expect((await row()).unsubscribedAt).not.toBeNull();
  });
});
