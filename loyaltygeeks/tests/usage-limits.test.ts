import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db";
import { cronKey } from "@/lib/cron-key";
import { POST } from "@/app/api/cron/usage/route";
import { sendAccountEmail } from "@/server/messaging";
import { checkDatabaseUsage, checkEmailQuota } from "@/server/usage-limits";

const NOW = new Date("2026-12-28T18:00:00Z");
let sent: { to: string; subject: string; text: string }[] = [];
let works = true;
const send = async (to: string, subject: string, text: string) => (sent.push({ to, subject, text }), works);
const quota = (daily: number, monthly: number) => ({ "x-resend-daily-quota": String(daily), "x-resend-monthly-quota": String(monthly) });
const neon = (hours: number, gb: number) =>
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ project: { compute_time_seconds: hours * 3600, data_transfer_bytes: gb * 1e9, consumption_period_end: "2027-01-01T00:00:00Z" } })));

beforeEach(async () => {
  sent = [];
  works = true;
  await db.delete(schema.usageAlerts);
  vi.stubEnv("PLATFORM_ADMIN_EMAILS", "admin@test.dev");
  vi.stubEnv("NEON_STORAGE_LIMIT_GB", "1000");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("plan limit warnings", () => {
  it("warns once a day from 85 emails, and again the next day", async () => {
    await checkEmailQuota(quota(84, 100), send, NOW);
    expect(sent).toHaveLength(0);
    await checkEmailQuota(quota(85, 101), send, NOW);
    await checkEmailQuota(quota(86, 102), send, NOW);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "admin@test.dev", subject: "Daily email limit (Resend) is 85% used" });
    await checkEmailQuota(quota(90, 200), send, new Date("2026-12-29T18:00:00Z"));
    expect(sent).toHaveLength(2);
  });

  it("warns at 85% of the month, and tries again when the warning couldn't be sent", async () => {
    works = false;
    await checkEmailQuota(quota(5, 2550), send, NOW);
    works = true;
    await checkEmailQuota(quota(6, 2551), send, NOW);
    await checkEmailQuota(quota(7, 2552), send, NOW);
    expect(sent.map((s) => s.subject)).toEqual(Array(2).fill("Monthly email limit (Resend) is 85% used"));
  });

  it("uses the new monthly limit after an upgrade, when Resend sends no daily count", async () => {
    const paid = { "x-resend-monthly-quota": "42500" };
    await checkEmailQuota(paid, send, NOW);
    expect(sent).toHaveLength(0);
    vi.stubEnv("RESEND_MONTHLY_LIMIT", "50000");
    await checkEmailQuota(paid, send, NOW);
    expect(sent).toHaveLength(1);
  });

  it("a real send at 85 emails sends one warning, without looping", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      calls.push(JSON.parse(init.body).subject);
      return Response.json({ id: "e1" }, { headers: quota(85 + calls.length, 100) });
    }));
    expect(await sendAccountEmail("someone@test.dev", "Reset your password", "link")).toBe(true);
    expect(calls).toEqual(["Reset your password", "Daily email limit (Resend) is 86% used"]);
  });

  it("measures database storage without a Neon key", async () => {
    const r = await checkDatabaseUsage(send, NOW);
    expect(r.storageGb).toBeGreaterThan(0.005);
    expect(r.computeHours).toBeNull();
    expect(sent).toHaveLength(0);
    vi.stubEnv("NEON_STORAGE_LIMIT_GB", String(r.storageGb));
    await checkDatabaseUsage(send, NOW);
    expect(sent[0].subject).toMatch(/^Database storage \(Neon\) is (99|100|101)% used$/);
  });

  it("warns about running time and traffic with a Neon key", async () => {
    vi.stubEnv("NEON_API_KEY", "k");
    vi.stubEnv("NEON_PROJECT_ID", "p");
    neon(84, 4);
    await checkDatabaseUsage(send, NOW);
    expect(sent).toHaveLength(0);
    neon(86, 4.5);
    await checkDatabaseUsage(send, NOW);
    expect(sent.map((s) => s.subject)).toEqual(["Database running time (Neon) is 86% used", "Database traffic (Neon) is 90% used"]);
  });

  it("the daily route needs the timer key", async () => {
    const url = "http://localhost/api/cron/usage";
    expect((await POST(new Request(url, { method: "POST" }))).status).toBe(401);
    const key = cronKey({ DATABASE_URL: process.env.DATABASE_URL });
    expect((await POST(new Request(url, { method: "POST", headers: { authorization: `Bearer ${key}` } }))).status).toBe(200);
  });
});
