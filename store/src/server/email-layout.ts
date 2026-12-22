import "server-only";
import { BRANDS, type Brand } from "@/lib/brand";
import { absoluteUrl, SOCIALS } from "@/lib/storefront";
import { appUrl } from "./config";

// Colours from the storefront: night-sky navy with the starfield's neon cyan and violet.
const NAVY = "#060918";
const CARD = "#0d1330";
const LINE = "#1f2a55";
const INK = "#e8eeff";
const MUTE = "#9aa6cc";
const NEON = "#4fc3ff";
const VIOLET = "#7a6bff";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

/**
 * Email logos (public/media/brand). The header is a picture with its own background: black logo on white,
 * and, when the reader's mail app is in dark mode, white logo on navy. Being one opaque picture, the black
 * logo stays readable in apps that darken emails themselves (Gmail). The footer has a small white logo.
 */
const emailLogo = (brand: Brand, kind: "header-light" | "header-dark" | "white") => absoluteUrl(`/media/brand/${brand}-email-${kind}.png`);

// Dark mode: Apple Mail, iOS Mail, Outlook (Mac/new) and others read prefers-color-scheme; Outlook.com uses data-ogsc.
const DARK_CSS = `<style>
.ag-dark{display:none;max-height:0;overflow:hidden}
@media (prefers-color-scheme: dark){
  .ag-light{display:none!important;max-height:0!important;overflow:hidden!important}
  .ag-dark{display:block!important;max-height:none!important;overflow:visible!important}
  .ag-head{background:${CARD}!important}
}
[data-ogsc] .ag-light{display:none!important}
[data-ogsc] .ag-dark{display:block!important;max-height:none!important}
[data-ogsc] .ag-head{background:${CARD}!important}
</style>`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g;

/** Plain text with links made clickable. */
function inline(line: string) {
  let out = "";
  let last = 0;
  for (const m of line.matchAll(URL_RE)) {
    out += esc(line.slice(last, m.index));
    out += `<a href="${esc(m[0])}" style="color:${NEON};text-decoration:underline;word-break:break-all">${esc(m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return out + esc(line.slice(last));
}

function button(label: string, href: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 18px"><tr><td style="border-radius:999px;background:${NEON};background-image:linear-gradient(90deg,${NEON},${VIOLET})"><a href="${esc(href)}" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:14px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#060918;text-decoration:none;border-radius:999px">${esc(label)}</a></td></tr></table>`;
}

/**
 * A line that is only a link, or "Some label: <link>", becomes a button. "Order status: https://…" reads
 * "Order status", a bare link after "…here:" reads "Open link".
 */
function asButton(line: string, prev: string): string | null {
  const t = line.trim();
  const bare = t.match(/^(https?:\/\/\S+)$/);
  if (bare) {
    const hint = prev.trim().replace(/[:.]$/, "");
    const label = /password/i.test(hint) ? "Choose a new password" : /confirm|verify/i.test(hint) ? "Confirm my email" : "Open link";
    return button(label, bare[1]);
  }
  const labelled = t.match(/^([^:]{2,40}):\s*(https?:\/\/\S+)$/);
  if (labelled) return button(labelled[1].replace(/^Fix it and press "(.+)"$/, "$1"), labelled[2]);
  return null;
}

/** Turns an email's plain text into paragraphs, with link lines as buttons and "Image: <url>" lines as pictures. */
function body(text: string) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  let prevLine = "";
  return blocks
    .map((block) => {
      const lines = block.split("\n").filter((l) => l.trim() !== "");
      if (!lines.length) return "";
      const parts: string[] = [];
      let para: string[] = [];
      const flush = () => {
        if (para.length) parts.push(`<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK}">${para.join("<br>")}</p>`);
        para = [];
      };
      for (const l of lines) {
        const img = l.trim().match(/^Image:\s*(https?:\/\/\S+)$/);
        if (img) {
          flush();
          parts.push(`<img src="${esc(img[1])}" width="320" alt="" style="display:block;width:320px;max-width:100%;height:auto;border:0;border-radius:12px;margin:4px 0 14px;background:#ffffff">`);
          prevLine = l;
          continue;
        }
        const b = asButton(l, prevLine);
        if (b) {
          flush();
          parts.push(b);
        } else para.push(inline(l));
        prevLine = l;
      }
      flush();
      return parts.join("");
    })
    .join("");
}

/** The branded HTML version of an email: logo, night-sky colours, footer with shop links and socials. */
export function renderEmailHtml({ subject, text, brand = "attire", unsubscribeUrl }: { subject: string; text: string; brand?: Brand; unsubscribeUrl?: string }) {
  const name = BRANDS[brand].name;
  const shop = appUrl("/");
  const socials = brand === "attire" ? SOCIALS.map((s) => `<a href="${esc(s.href)}" style="color:${MUTE};text-decoration:none">${esc(s.label)}</a>`).join(" &nbsp;·&nbsp; ") : "";
  const links = [
    ["Shop", appUrl("/collections/all")],
    ["My account", appUrl("/account")],
    ["Help", appUrl("/pages/contact")],
  ]
    .map(([l, h]) => `<a href="${esc(h)}" style="color:${NEON};text-decoration:none">${l}</a>`)
    .join(" &nbsp;·&nbsp; ");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"><title>${esc(subject)}</title>${DARK_CSS}</head>
<body style="margin:0;padding:0;background:${NAVY}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(text.split("\n").find((l) => l.trim()) ?? subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${NAVY};background-image:radial-gradient(circle at 20% 0%,#16204a 0,${NAVY} 60%)">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
    <tr><td align="center" class="ag-head" style="background:#ffffff;border-radius:16px 16px 0 0;padding:0;border-bottom:3px solid ${NEON};line-height:0;font-size:0">
      <a href="${esc(shop)}" class="ag-light" style="display:block;text-decoration:none"><img src="${esc(emailLogo(brand, "header-light"))}" width="600" alt="${esc(name)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:16px 16px 0 0;font-family:${FONT};font-size:24px;font-weight:800;color:#111"></a>
      <!--[if !mso]><!--><div class="ag-dark" style="display:none;max-height:0;overflow:hidden;mso-hide:all"><a href="${esc(shop)}" style="display:block;text-decoration:none"><img src="${esc(emailLogo(brand, "header-dark"))}" width="600" alt="${esc(name)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:16px 16px 0 0;font-family:${FONT};font-size:24px;font-weight:800;color:#111"></a></div><!--<![endif]-->
    </td></tr>
    <tr><td style="background:${CARD};padding:32px 32px 18px;border-left:1px solid ${LINE};border-right:1px solid ${LINE}">
      <h1 style="margin:0 0 20px;font-family:${FONT};font-size:22px;line-height:1.3;color:#ffffff;font-weight:800">${esc(subject)}</h1>
      ${body(text)}
    </td></tr>
    <tr><td align="center" style="background:${CARD};border:1px solid ${LINE};border-top:1px solid ${LINE};border-radius:0 0 16px 16px;padding:20px 24px 24px;font-family:${FONT};font-size:13px;line-height:1.7;color:${MUTE}">
      <a href="${esc(shop)}" style="text-decoration:none"><img src="${esc(emailLogo(brand, "white"))}" width="130" alt="${esc(name)}" style="display:block;width:130px;height:auto;border:0;margin:0 auto 14px;font-family:${FONT};font-size:16px;font-weight:800;color:#ffffff"></a>
      <div style="margin-bottom:6px">${links}</div>
      ${socials ? `<div style="margin-bottom:10px">${socials}</div>` : ""}
      <div style="color:${NEON};letter-spacing:.18em;text-transform:uppercase;font-size:11px;font-weight:700">${esc(name)} · ${brand === "attire" ? "Believe in God" : "Pure Himalayan shilajit"}</div>
      ${unsubscribeUrl ? `<div style="margin-top:12px;font-size:12px">Don't want these reminders? <a href="${esc(unsubscribeUrl)}" style="color:${MUTE};text-decoration:underline">Unsubscribe</a></div>` : ""}
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}
