import { afterEach, describe, expect, it, vi } from "vitest";
import { sendSms, smsBody, smsRecipients } from "@/server/sms";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

describe("sms alerts", () => {
  it("is off without Twilio settings", async () => {
    delete process.env.TWILIO_ACCOUNT_SID;
    expect(await sendSms("hi")).toBe("off");
  });

  it("normalises numbers and trims long bodies", () => {
    process.env.SMS_ALERTS_TO = "778-909-9555, +44 7700 900123";
    expect(smsRecipients()).toEqual(["+17789099555", "+447700900123"]);
    expect(smsBody("*Bold*\n\n\nline", 300)).toBe("Bold\nline");
    expect(smsBody("x".repeat(400)).length).toBe(300);
  });

  it("posts to Twilio for each recipient", async () => {
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+16045550100", SMS_ALERTS_TO: "17789099555" });
    const fetch = vi.fn(async () => new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    expect(await sendSms("Ship order #1")).toBe("sent");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/Accounts/AC1/Messages.json");
    expect(String(init.body)).toContain("To=%2B17789099555");
  });
});
