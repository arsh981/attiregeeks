import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { renderEmailHtml } from "@/server/email-layout";

describe("branded email", () => {
  const text = [
    "Good news, it's on the way:",
    "",
    "1 × Adulting Attiregeeks T-shirt (Purple / S)",
    "",
    "Carrier: Canada Post",
    "Track it: https://example.com/track/123",
    "",
    "Once it arrives, we'd love to hear what you think <3.",
    "Leave a review: https://shop.test/orders/abc#review",
  ].join("\n");
  const html = renderEmailHtml({ subject: "Your order #1005 has shipped", text });

  it("has the logo, the subject as heading and the footer", () => {
    expect(html).toContain("<img src=");
    expect(html).toContain("Your order #1005 has shipped</h1>");
    expect(html).toContain("Instagram");
    expect(html).toContain("Believe in God");
  });
  it("turns labelled links into buttons and escapes text", () => {
    expect(html).toMatch(/href="https:\/\/example.com\/track\/123"[^>]*>Track it<\/a>/);
    expect(html).toMatch(/>Leave a review<\/a>/);
    expect(html).toContain("&lt;3");
  });
  it("labels a bare confirm link", () => {
    const h = renderEmailHtml({ subject: "Confirm", text: "Confirm your email to finish:\nhttps://x.test/account/verify?token=1" });
    expect(h).toMatch(/>Confirm my email<\/a>/);
  });
  it("follows the store look: light by default, the original navy when picked", () => {
    const night = renderEmailHtml({ subject: "Hi", text: "Hi", look: "night" });
    expect(html).toContain("background:#f3f1ed");
    expect(html).not.toContain("#060918");
    expect(night).toContain("background:#060918");
    expect(night).not.toContain("#f3f1ed");
  });
  if (process.env.EMAIL_PREVIEW) {
    writeFileSync(process.env.EMAIL_PREVIEW, html);
    writeFileSync(`${process.env.EMAIL_PREVIEW}.night.html`, renderEmailHtml({ subject: "Your order #1005 has shipped", text, look: "night" }));
  }
});
