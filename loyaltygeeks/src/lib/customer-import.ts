/**
 * Reading a customer list exported from another loyalty program (CSV) and turning it into
 * clean rows. Pure code, shared by the import page (preview) and the server (re-check).
 */
import { normalizeEmail, normalizePhone } from "./loyalty";

export const IMPORT_FIELDS = [
  { key: "name", label: "Full name" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "points", label: "Points balance" },
  { key: "birthday", label: "Birthday" },
  { key: "optIn", label: "Agreed to offers" },
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
/** Which column (0-based) holds each field. */
export type ImportMapping = Partial<Record<ImportField, number>>;

export type ImportRow = {
  name: string | null;
  phone: string | null;
  email: string | null;
  birthday: string | null;
  points: number;
  optIn: boolean;
};

/** Rows sent to the server per request. */
export const IMPORT_BATCH = 500;
/** Largest balance one customer can bring over (the database column is a 32-bit integer). */
export const MAX_IMPORT_POINTS = 100_000_000;

/** Parse CSV text. Handles quotes, line breaks inside quotes and comma, semicolon or tab separators. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const count = (d: string) => firstLine.split(d).length;
  const sep = [",", ";", "\t"].reduce((best, d) => (count(d) > count(best) ? d : best));

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    cell = "";
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  endRow();
  return rows;
}

/** Tried in order, so exact headers win over loose ones. */
const HEADER_PATTERNS: [ImportField, RegExp][] = [
  ["firstName", /^(first|given|f) ?name$|^first$/],
  ["lastName", /^(last|family|sur|l) ?name$|^last$|^surname$/],
  ["email", /^e ?mail/],
  ["phone", /^(phone|mobile|cell|telephone|tel|contact number)/],
  ["points", /^((current|available|total)? ?(loyalty|reward|rewards)? ?points? ?(balance|available|remaining)?|balance)$/],
  ["birthday", /^(birthday|birth ?date|date of birth|dob)$/],
  ["optIn", /(opt ?(ed)? ?in|subscribed|consent|accepts marketing)/],
  ["name", /^(full |customer |member |client )?name$|^(customer|member)$/],
  ["email", /e ?mail/],
  ["phone", /phone|mobile/],
];

export function guessMapping(headers: string[]): ImportMapping {
  const clean = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
  const map: ImportMapping = {};
  const used = new Set<number>();
  for (const [field, re] of HEADER_PATTERNS) {
    if (map[field] !== undefined) continue;
    const i = clean.findIndex((h, n) => !used.has(n) && re.test(h));
    if (i >= 0) {
      map[field] = i;
      used.add(i);
    }
  }
  return map;
}

/** Exports often start with a title or date; the header is the early row that looks most like one. */
export function findHeaderRow(rows: string[][]): number {
  let best = 0;
  let bestScore = 0;
  rows.slice(0, 10).forEach((r, i) => {
    const score = Object.keys(guessMapping(r)).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

export function parsePoints(raw: string | undefined): number | null {
  const v = (raw ?? "").replace(/[,\s]|(points?|pts)\.?$/gi, "");
  if (!v) return 0;
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  return Math.max(0, Number(v));
}

/** Null when it can't be a real phone number (too short, or mangled by a spreadsheet like 1.6E+10). */
export function cleanPhone(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().replace(/\.0$/, "");
  if (/\de[+-]?\d/i.test(v)) return null;
  const p = normalizePhone(v);
  return p && /^\+[1-9]\d{9,14}$/.test(p) ? p : null;
}

export function cleanEmail(raw: string | null | undefined): string | null {
  const e = normalizeEmail(raw);
  return e && e.length <= 254 && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e) ? e : null;
}

const isoDate = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
};

/** 1990-03-14 always works; for 14/03/1990 the caller says whether the day comes first. */
export function parseBirthday(raw: string | null | undefined, dayFirst = false): string | null {
  const v = (raw ?? "").trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/.exec(v);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
  if (!m) return null;
  return dayFirst ? isoDate(+m[3], +m[2], +m[1]) : isoDate(+m[3], +m[1], +m[2]);
}

const isYes = (v: string) => /^(y|yes|true|1|x|on|opted[ -]?in|subscribed)$/i.test(v);

export type ImportPlan = {
  rows: ImportRow[];
  /** Left out: no usable phone or email, or points that aren't a number. `line` counts from the header row. */
  skipped: { line: number; reason: string }[];
  /** The same person listed more than once: one entry is kept, with the highest balance. */
  duplicates: number;
  totalPoints: number;
};

/** Apply the column choices and the points conversion, and merge repeats. */
export function planImport(data: string[][], map: ImportMapping, pointsMultiplier = 1): ImportPlan {
  const at = (r: string[], f: ImportField) => (map[f] === undefined ? "" : (r[map[f]] ?? ""));
  // One value like 25/12/1990 shows the whole column has the day first.
  const dayFirst = data.some((r) => Number(/^(\d{1,2})[-/.]\d{1,2}[-/.]\d{4}$/.exec(at(r, "birthday").trim())?.[1]) > 12);

  const rows: ImportRow[] = [];
  const skipped: ImportPlan["skipped"] = [];
  let duplicates = 0;
  const byPhone = new Map<string, ImportRow>();
  const byEmail = new Map<string, ImportRow>();

  data.forEach((r, i) => {
    const line = i + 1;
    const phone = cleanPhone(at(r, "phone"));
    let email = cleanEmail(at(r, "email"));
    if (!phone && !email) {
      skipped.push({ line, reason: at(r, "phone") || at(r, "email") ? "Phone or email isn't valid" : "No phone or email" });
      return;
    }
    const raw = parsePoints(at(r, "points"));
    const points = raw === null ? null : Math.round(raw * pointsMultiplier);
    if (points === null || points > MAX_IMPORT_POINTS) {
      skipped.push({ line, reason: points === null ? `Points "${at(r, "points").slice(0, 20)}" isn't a number` : "Points balance is too large" });
      return;
    }
    const row: ImportRow = {
      name: (at(r, "name") || `${at(r, "firstName")} ${at(r, "lastName")}`).trim().slice(0, 120) || null,
      phone,
      email,
      birthday: parseBirthday(at(r, "birthday"), dayFirst),
      points,
      optIn: isYes(at(r, "optIn")),
    };

    let same = phone ? byPhone.get(phone) : undefined;
    const sameEmail = email ? byEmail.get(email) : undefined;
    if (!same && sameEmail) {
      // Family members can share an email: different phones means different people.
      if (phone && sameEmail.phone && sameEmail.phone !== phone) email = row.email = null;
      else same = sameEmail;
    }
    if (same) {
      duplicates++;
      same.points = Math.max(same.points, row.points);
      same.name ??= row.name;
      same.birthday ??= row.birthday;
      if (!same.phone && phone) same.phone = phone;
      if (!same.email && email && !sameEmail) same.email = email;
      if (same.phone) byPhone.set(same.phone, same);
      if (same.email) byEmail.set(same.email, same);
      return;
    }
    rows.push(row);
    if (phone) byPhone.set(phone, row);
    if (email) byEmail.set(email, row);
  });

  return { rows, skipped, duplicates, totalPoints: rows.reduce((s, r) => s + r.points, 0) };
}
