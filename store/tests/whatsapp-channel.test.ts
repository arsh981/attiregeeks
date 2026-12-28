import { beforeEach, describe, expect, it } from "vitest";
import { themeFromForm } from "@/app/admin/theme/actions";
import { offerMessage } from "@/lib/whatsapp-channel";
import { renderEmailHtml } from "@/server/email-layout";
import { getTheme, saveTheme } from "@/server/theme";
import { resetDb } from "./helpers";

const channel = "https://whatsapp.com/channel/0029VaAbC123";
const form = (link: string) => {
  const f = new FormData();
  f.set("whatsapp.channel", link);
  return f;
};

describe("WhatsApp Channel", () => {
  beforeEach(resetDb);

  it("saves the link however it's pasted, and can be emptied again", async () => {
    expect((await getTheme()).whatsapp.channel).toBe("");
    for (const pasted of [channel, "whatsapp.com/channel/0029VaAbC123", ` ${channel}/?utm=x `]) {
      expect((await themeFromForm(form(pasted))).whatsapp.channel).toBe(channel);
    }
    await saveTheme(await themeFromForm(form(channel)));
    expect((await getTheme()).whatsapp.channel).toBe(channel);
    await saveTheme(await themeFromForm(form("")));
    expect((await getTheme()).whatsapp.channel).toBe("");
  });

  it("refuses other links", async () => {
    for (const bad of ["https://evil.test/channel/1", "javascript:alert(1)", "https://wa.me/17785550100"]) {
      await expect(themeFromForm(form(bad))).rejects.toThrow(/WhatsApp Channel link looks like/);
    }
  });

  it("writes the offer with only the rules the code has", () => {
    const base = { code: "SUMMER20", percent: 20, minimum: "", lastDay: "", link: "https://shop.test/?discount=SUMMER20" };
    expect(offerMessage(base)).toBe("*20% off at AttireGeeks*\n\nUse code *SUMMER20* in your cart, or tap the link and it's added for you.\n\nhttps://shop.test/?discount=SUMMER20");
    const full = offerMessage({ ...base, minimum: "$50.00 CAD", lastDay: "Jan 5, 2027" });
    expect(full).toContain("On orders of $50.00 CAD or more.\nLast day: Jan 5, 2027.");
  });

  it("links to the channel in an email only when given one", () => {
    expect(renderEmailHtml({ subject: "Hi", text: "Hi", channelUrl: channel })).toContain(`href="${channel}"`);
    expect(renderEmailHtml({ subject: "Hi", text: "Hi", channelUrl: "" })).not.toContain("WhatsApp");
  });
});
