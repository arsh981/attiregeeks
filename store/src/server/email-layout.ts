import "server-only";
import { BRANDS, type Brand } from "@/lib/brand";
import { MOTTO, SIGNED_AS, SIGNED_BY } from "@/lib/after-order";
import { absoluteUrl, logoFor, SOCIALS } from "@/lib/storefront";
import { CHANNEL_LABEL } from "@/lib/whatsapp-channel";
import { appUrl } from "./config";

/** Email colours for each store look (picked in /admin/theme, see globals.css for the shop's own). */
const PALETTES = {
  stone: {
    scheme: "light",
    page: "#e4dfd7",
    pageImage: "",
    header: "#f3f1ed",
    headerLine: "1px solid #d3cdc4",
    card: "#f3f1ed",
    line: "#d3cdc4",
    ink: "#2c2a27",
    title: "#2c2a27",
    mute: "#696259",
    link: "#2c2a27",
    tagline: "color:#696259;font-size:13px",
    button: "#2c2a27",
    buttonImage: "",
    buttonText: "color:#f3f1ed;font-size:15px;font-weight:600",
    titleFont: "Marcellus,Georgia,'Times New Roman',serif",
    titleStyle: "font-size:26px;font-weight:400",
  },
  night: {
    scheme: "dark light",
    page: "#060918",
    pageImage: "background-image:radial-gradient(circle at 20% 0%,#16204a 0,#060918 60%)",
    header: "#ffffff",
    headerLine: "3px solid #4fc3ff",
    card: "#0d1330",
    line: "#1f2a55",
    ink: "#e8eeff",
    title: "#ffffff",
    mute: "#9aa6cc",
    link: "#4fc3ff",
    tagline: "color:#4fc3ff;letter-spacing:.18em;text-transform:uppercase;font-size:11px;font-weight:700",
    button: "#4fc3ff",
    buttonImage: "background-image:linear-gradient(90deg,#4fc3ff,#7a6bff)",
    buttonText: "color:#060918;font-size:14px;font-weight:700;letter-spacing:.06em;text-transform:uppercase",
    titleFont: "",
    titleStyle: "font-size:22px;font-weight:800",
  },
};
export type Look = keyof typeof PALETTES;
type Palette = (typeof PALETTES)[Look];
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g;

/** Plain text with links made clickable. */
function inline(line: string, c: Palette) {
  let out = "";
  let last = 0;
  for (const m of line.matchAll(URL_RE)) {
    out += esc(line.slice(last, m.index));
    out += `<a href="${esc(m[0])}" style="color:${c.link};text-decoration:underline;word-break:break-all">${esc(m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return out + esc(line.slice(last));
}

function button(label: string, href: string, c: Palette) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 18px"><tr><td style="border-radius:999px;background:${c.button};${c.buttonImage}"><a href="${esc(href)}" style="display:inline-block;padding:13px 28px;font-family:${FONT};${c.buttonText};text-decoration:none;border-radius:999px">${esc(label)}</a></td></tr></table>`;
}

/**
 * A line that is only a link, or "Some label: <link>", becomes a button. "Order status: https://…" reads
 * "Order status", a bare link after "…here:" reads "Open link".
 */
function asButton(line: string, prev: string, c: Palette): string | null {
  const t = line.trim();
  const bare = t.match(/^(https?:\/\/\S+)$/);
  if (bare) {
    const hint = prev.trim().replace(/[:.]$/, "");
    const label = /password/i.test(hint) ? "Choose a new password" : /confirm|verify/i.test(hint) ? "Confirm my email" : "Open link";
    return button(label, bare[1], c);
  }
  const labelled = t.match(/^([^:]{2,40}):\s*(https?:\/\/\S+)$/);
  if (labelled) return button(labelled[1].replace(/^Fix it and press "(.+)"$/, "$1"), labelled[2], c);
  return null;
}

/** Turns an email's plain text into paragraphs, with link lines as buttons and "Image: <url>" lines as pictures. */
function body(text: string, c: Palette) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  let prevLine = "";
  return blocks
    .map((block) => {
      const lines = block.split("\n").filter((l) => l.trim() !== "");
      if (!lines.length) return "";
      const parts: string[] = [];
      let para: string[] = [];
      const flush = () => {
        if (para.length) parts.push(`<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.6;color:${c.ink}">${para.join("<br>")}</p>`);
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
        const b = asButton(l, prevLine, c);
        if (b) {
          flush();
          parts.push(b);
        } else para.push(inline(l, c));
        prevLine = l;
      }
      flush();
      return parts.join("");
    })
    .join("");
}

/** The parts a designed email (order emails) is put together from. */
export type EmailBlock =
  | { type: "text"; text: string; small?: boolean }
  | { type: "steps"; labels: string[]; current: number }
  | { type: "items"; items: { title: string; detail: string; price?: string; imageUrl?: string | null }[]; totals?: [label: string, value: string][] }
  | { type: "button"; label: string; href: string; quiet?: boolean }
  | { type: "heading"; text: string }
  | { type: "signature" };
export type EmailContent = { heading: string; blocks: EmailBlock[] };

function renderBlock(b: EmailBlock, c: Palette): string {
  const words = (size: number, colour: string) => `font-family:${FONT};font-size:${size}px;line-height:1.6;color:${colour}`;
  const serif = (size: number) => `font-family:${c.titleFont || FONT};font-size:${size}px;line-height:1.35;color:${c.title}`;
  switch (b.type) {
    case "text":
      return `<p style="margin:0 0 18px;${b.small ? words(13, c.mute) : words(15, c.ink)}">${b.text.split("\n").map((l) => inline(l, c)).join("<br>")}</p>`;
    case "heading":
      return `<h2 style="margin:14px 0 8px;font-weight:400;${serif(19)}">${esc(b.text)}</h2>`;
    case "steps":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 26px"><tr>${b.labels
        .map((label, i) => {
          const reached = i <= b.current;
          const gap = i < b.labels.length - 1 ? "padding-right:6px" : "";
          return `<td width="${Math.floor(100 / b.labels.length)}%" valign="top" style="${gap}"><div style="height:4px;line-height:4px;font-size:0;border-radius:4px;background:${reached ? c.button : c.line}">&nbsp;</div><div style="padding-top:8px;${words(13, reached ? c.ink : c.mute)};${i === b.current ? "font-weight:600" : ""}">${esc(label)}</div></td>`;
        })
        .join("")}</tr></table>`;
    case "items": {
      const row = `border-top:1px solid ${c.line}`;
      const items = b.items.map(
        (i) =>
          `<tr><td width="76" valign="middle" style="${row};padding:14px 16px 14px 0">${i.imageUrl ? `<img src="${esc(absoluteUrl(i.imageUrl))}" width="76" height="76" alt="" style="display:block;width:76px;height:76px;object-fit:cover;border:0;border-radius:12px;background:#ffffff">` : ""}</td><td valign="middle" style="${row};padding:14px 0;${words(15, c.ink)}">${esc(i.title)}${i.detail ? `<br><span style="font-size:13px;color:${c.mute}">${esc(i.detail)}</span>` : ""}</td><td align="right" valign="middle" style="${row};padding:14px 0 14px 12px;white-space:nowrap;${words(15, c.ink)}">${esc(i.price ?? "")}</td></tr>`,
      );
      const totals = (b.totals ?? []).map(([label, value], i, all) => {
        const last = i === all.length - 1;
        const cell = `${i === 0 ? `${row};padding-top:14px` : "padding-top:4px"};${last ? `padding-bottom:4px;font-weight:600;${words(15, c.ink)}` : words(14, c.mute)}`;
        return `<tr><td colspan="2" style="${cell}">${esc(label)}</td><td align="right" style="${cell};white-space:nowrap">${esc(value)}</td></tr>`;
      });
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px${totals.length ? "" : `;border-bottom:1px solid ${c.line}`}">${items.join("")}${totals.join("")}</table>`;
    }
    case "button":
      return b.quiet
        ? `<p style="margin:0 0 20px;${words(15, c.link)}"><a href="${esc(b.href)}" style="color:${c.link};text-decoration:underline">${esc(b.label)}</a></p>`
        : button(b.label, b.href, c);
    case "signature":
      return `<div style="margin:12px 0 22px;border-top:1px solid ${c.line};padding-top:22px"><div style="${serif(21)}">${esc(MOTTO)}</div><div style="padding-top:10px;${words(14, c.mute)}">With gratitude,<br><span style="color:${c.ink}">${esc(SIGNED_BY)}</span><br>${esc(SIGNED_AS)}</div></div>`;
  }
}

/** The branded HTML version of an email: logo, the store look's colours, footer with shop links and socials. */
export function renderEmailHtml({ subject, text, content, brand = "attire", unsubscribeUrl, channelUrl, look = "stone", logo }: { subject: string; text: string; content?: EmailContent; brand?: Brand; unsubscribeUrl?: string; channelUrl?: string; look?: Look; logo?: string }) {
  const c = PALETTES[look];
  const name = BRANDS[brand].name;
  const shop = appUrl("/");
  const socials = brand === "attire" ? SOCIALS.map((s) => `<a href="${esc(s.href)}" style="color:${c.mute};text-decoration:none">${esc(s.label)}</a>`).join(" &nbsp;·&nbsp; ") : "";
  const links = [
    ["Shop", appUrl("/collections/all")],
    ["My account", appUrl("/account")],
    ["Help", appUrl("/pages/contact")],
  ]
    .map(([l, h]) => `<a href="${esc(h)}" style="color:${c.link};text-decoration:none">${l}</a>`)
    .join(" &nbsp;·&nbsp; ");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${c.scheme}"><meta name="supported-color-schemes" content="${c.scheme}"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${c.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(text.split("\n").find((l) => l.trim()) ?? subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.page};${c.pageImage}">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
    <tr><td align="center" style="background:${c.header};border-radius:16px 16px 0 0;padding:22px 24px;border-bottom:${c.headerLine}">
      <a href="${esc(shop)}" style="text-decoration:none"><img src="${esc(logoFor(brand, logo))}" width="220" alt="${esc(name)}" style="display:block;width:220px;max-width:70%;height:auto;border:0;margin:0 auto;font-family:${FONT};font-size:24px;font-weight:800;color:#111"></a>
    </td></tr>
    <tr><td style="background:${c.card};padding:32px 32px 18px;border-left:1px solid ${c.line};border-right:1px solid ${c.line}">
      <h1 style="margin:0 0 20px;font-family:${c.titleFont || FONT};line-height:1.3;color:${c.title};${c.titleStyle}">${esc(content?.heading ?? subject)}</h1>
      ${content ? content.blocks.map((b) => renderBlock(b, c)).join("") : body(text, c)}
    </td></tr>
    <tr><td align="center" style="background:${c.card};border:1px solid ${c.line};border-top:1px solid ${c.line};border-radius:0 0 16px 16px;padding:20px 24px 24px;font-family:${FONT};font-size:13px;line-height:1.7;color:${c.mute}">
      <div style="margin-bottom:6px">${links}</div>
      ${socials ? `<div style="margin-bottom:10px">${socials}</div>` : ""}
      ${channelUrl ? `<div style="margin-bottom:10px"><a href="${esc(channelUrl)}" style="color:${c.link};text-decoration:underline">${CHANNEL_LABEL}</a></div>` : ""}
      <div style="${c.tagline}">${esc(name)} · ${brand === "attire" ? "Believe in God" : "Pure Himalayan shilajit"}</div>
      ${unsubscribeUrl ? `<div style="margin-top:12px;font-size:12px">Don't want these reminders? <a href="${esc(unsubscribeUrl)}" style="color:${c.mute};text-decoration:underline">Unsubscribe</a></div>` : ""}
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}
