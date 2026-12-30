/** Turning the customer list into a CSV file that opens cleanly in Excel, Numbers and Google Sheets. */

export type ExportCustomer = {
  name: string | null;
  phone: string | null;
  email: string | null;
  birthday: string | null;
  pointsBalance: number;
  lifetimePoints: number;
  visitCount: number;
  totalSpentCents: number;
  creditCents: number;
  lastVisitAt: Date | null;
  marketingOptIn: boolean;
  unsubscribedAt: Date | null;
  tags: string[];
  homeStore: string | null;
  createdAt: Date;
};

/** Customers type their own names, so text that a spreadsheet would run as a formula gets a leading '. */
const safeText = (v: string | null) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : (v ?? ""));

/** Spaces make it text: +16045550101 on its own becomes a number and can end up as 1.6E+10. */
export const exportPhone = (v: string | null) => {
  const m = /^\+(\d{1,4})(\d{3})(\d{3})(\d{4})$/.exec(v ?? "");
  return m ? `+${m.slice(1).join(" ")}` : safeText(v);
};

const quote = (v: string | number) => (/[",;\t\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const money = (cents: number) => (cents / 100).toFixed(2);

/** Headers are ones the import page recognises, so a download can be loaded back in. */
export function customersCsv(rows: ExportCustomer[], opts: { currency: string; timeZone: string }): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: opts.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const cur = opts.currency.toUpperCase();
  const table: (string | number)[][] = [
    [
      "Name",
      "Phone",
      "Email",
      "Birthday",
      "Points balance",
      "Lifetime points",
      "Visits",
      `Total spent (${cur})`,
      `Store credit (${cur})`,
      "Last visit",
      "Opted in to offers",
      "Tags",
      "Home store",
      "Customer since",
    ],
    ...rows.map((c) => [
      safeText(c.name),
      exportPhone(c.phone),
      safeText(c.email),
      c.birthday ?? "",
      c.pointsBalance,
      c.lifetimePoints,
      c.visitCount,
      money(c.totalSpentCents),
      money(c.creditCents),
      c.lastVisitAt ? day.format(c.lastVisitAt) : "",
      // Someone who unsubscribed must not look like they can be messaged.
      c.marketingOptIn && !c.unsubscribedAt ? "Yes" : "No",
      safeText(c.tags.join(", ")),
      safeText(c.homeStore),
      day.format(c.createdAt),
    ]),
  ];
  // The BOM tells Excel the file is UTF-8, so accented names survive.
  return "\uFEFF" + table.map((r) => r.map(quote).join(",")).join("\r\n") + "\r\n";
}
