import { beforeEach, describe, expect, it } from "vitest";
import { db, schema } from "@/db";
import { warnNearEmailLimit } from "@/server/email-quota";

const NOW = new Date("2026-12-28T18:00:00Z");
let sent: string[] = [];
let works = true;
const send = async (e: { subject: string }) => (sent.push(e.subject), works);
const quota = (daily: number, monthly: number) => ({ "x-resend-daily-quota": String(daily), "x-resend-monthly-quota": String(monthly) });

beforeEach(async () => {
  await db.delete(schema.notices);
  sent = [];
  works = true;
  process.env.BRIEFING_EMAILS = "owner@example.com";
});

describe("email limit warning", () => {
  it("warns the owner once at 85% of the day and of the month", async () => {
    await warnNearEmailLimit(quota(84, 2549), send, NOW);
    expect(sent).toEqual([]);
    await warnNearEmailLimit(quota(85, 2550), send, NOW);
    await warnNearEmailLimit(quota(86, 2551), send, NOW);
    expect(sent).toEqual(["Daily email limit (Resend) is 85% used", "Monthly email limit (Resend) is 85% used"]);
  });

  it("retries a warning that failed, and stays quiet without the free plan's daily count", async () => {
    works = false;
    await warnNearEmailLimit(quota(90, 100), send, NOW);
    works = true;
    await warnNearEmailLimit(quota(91, 101), send, NOW);
    expect(sent).toHaveLength(2);
    await warnNearEmailLimit({ "x-resend-monthly-quota": "2900" }, send, NOW);
    await warnNearEmailLimit(null, send, NOW);
    expect(sent).toHaveLength(2);
  });
});
