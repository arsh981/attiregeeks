"use client";

import { useMemo, useState } from "react";
import { findHeaderRow, guessMapping, IMPORT_BATCH, IMPORT_FIELDS, parseCsv, planImport, type ImportMapping } from "@/lib/customer-import";
import { formatMoney, rewardsAvailable } from "@/lib/loyalty";
import { Button, ButtonLink, Card, Field, Flash, Input, Select, Stat, Table, Td } from "@/components/ui";
import type { ImportResult } from "@/server/customer-import";
import { importCustomersBatch } from "./actions";

type FileData = { name: string; headers: string[]; data: string[][] };

async function readFile(file: File): Promise<FileData> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 2));
  if ((head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf)) {
    throw new Error("That's an Excel file. Open it, choose File, then Save as, pick CSV, and upload the CSV here.");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder("windows-1252").decode(buf); // CSVs saved by older Excel
  }
  const rows = parseCsv(text);
  const h = findHeaderRow(rows);
  if (rows.length < h + 2) throw new Error("There are no customers in that file.");
  return { name: file.name, headers: rows[h], data: rows.slice(h + 1) };
}

export function ImportForm({ currency, rewardThreshold, rewardValueCents }: { currency: string; rewardThreshold: number; rewardValueCents: number }) {
  const [file, setFile] = useState<FileData | null>(null);
  const [map, setMap] = useState<ImportMapping>({});
  const [source, setSource] = useState("");
  const [rate, setRate] = useState("1");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);

  const multiplier = Number(rate);
  const rateOk = rate.trim() !== "" && Number.isFinite(multiplier) && multiplier >= 0;
  const plan = useMemo(() => (file && rateOk ? planImport(file.data, map, multiplier) : null), [file, map, multiplier, rateOk]);
  const rewards = plan ? plan.rows.reduce((s, r) => s + rewardsAvailable(r.points, rewardThreshold), 0) : 0;
  const busy = progress !== null;

  async function pick(f: File | undefined) {
    if (!f) return;
    setError("");
    setDone(null);
    try {
      const next = await readFile(f);
      setFile(next);
      setMap(guessMapping(next.headers));
    } catch (e) {
      setFile(null);
      setError(e instanceof Error ? e.message : "That file couldn't be read.");
    }
  }

  async function run() {
    if (!plan) return;
    setError("");
    setProgress(0);
    const total: ImportResult = { created: 0, matched: 0, pointsAdded: 0, alreadyImported: 0 };
    let saved = 0;
    try {
      for (let i = 0; i < plan.rows.length; i += IMPORT_BATCH) {
        const batch = plan.rows.slice(i, i + IMPORT_BATCH);
        const r = await importCustomersBatch(batch, source);
        if (!r.ok) throw new Error(r.error);
        for (const k of Object.keys(total) as (keyof ImportResult)[]) total[k] += r.result[k];
        saved += batch.length;
        setProgress(saved);
      }
      setDone(total);
      setFile(null);
    } catch {
      setError(
        `The import stopped after ${saved.toLocaleString()} of ${plan.rows.length.toLocaleString()} customers. Press Import again to finish. Nobody's points will be added twice.`,
      );
    } finally {
      setProgress(null);
    }
  }

  if (done) {
    return (
      <Card title="Import finished">
        <ul className="space-y-1.5 text-sm text-slate-700">
          <li>{done.created.toLocaleString()} new customers added</li>
          <li>{done.matched.toLocaleString()} were already in your list and were matched</li>
          <li>{done.pointsAdded.toLocaleString()} points brought over</li>
          {done.alreadyImported > 0 && <li>{done.alreadyImported.toLocaleString()} kept their balance, because their old points were imported before</li>}
        </ul>
        <div className="mt-5 flex gap-2">
          <ButtonLink href="/dashboard/customers">See customers</ButtonLink>
          <Button variant="secondary" onClick={() => setDone(null)}>
            Import another file
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Flash error={error || undefined} />
      <Card title="1. Choose the file">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Customer list (CSV)" hint="Export it from your old loyalty program. In Excel, use File, Save as, CSV.">
            <Input type="file" accept=".csv,.tsv,.txt,text/csv" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
          </Field>
          <Field label="Old program's name" hint="Shown next to the imported points in each customer's history.">
            <Input value={source} maxLength={60} disabled={busy} onChange={(e) => setSource(e.target.value)} placeholder="Perk Power" />
          </Field>
        </div>
      </Card>

      {file && (
        <Card title="2. Match the columns">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {IMPORT_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <Select
                  value={map[f.key] ?? ""}
                  disabled={busy}
                  onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value === "" ? undefined : Number(e.target.value) }))}
                >
                  <option value="">Not in this file</option>
                  {file.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          <div className="mt-5 max-w-sm">
            <Field label="1 old point becomes" hint="Keep 1 to bring balances over unchanged. Use 10 if points here are worth a tenth of the old ones.">
              <Input inputMode="decimal" value={rate} disabled={busy} onChange={(e) => setRate(e.target.value)} />
            </Field>
            {!rateOk && <p className="mt-1.5 text-xs text-red-600">Enter a number, like 1 or 10.</p>}
          </div>
        </Card>
      )}

      {file && plan && (
        <Card title="3. Check and import">
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Customers" value={plan.rows.length.toLocaleString()} hint={`from ${file.data.length.toLocaleString()} rows`} />
            <Stat label="Points" value={plan.totalPoints.toLocaleString()} hint="after conversion" />
            <Stat
              label="Rewards ready to use"
              value={rewards.toLocaleString()}
              hint={`worth ${formatMoney(rewards * rewardValueCents, currency)} at ${rewardThreshold.toLocaleString()} points each`}
            />
          </div>

          {(plan.duplicates > 0 || plan.skipped.length > 0) && (
            <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
              {plan.duplicates > 0 && <p>{plan.duplicates.toLocaleString()} repeated rows will be merged, keeping the highest balance.</p>}
              {plan.skipped.length > 0 && (
                <details>
                  <summary className="cursor-pointer">{plan.skipped.length.toLocaleString()} rows will be left out</summary>
                  <ul className="mt-2 max-h-48 overflow-y-auto text-xs">
                    {plan.skipped.slice(0, 200).map((s) => (
                      <li key={s.line}>
                        Customer row {s.line}: {s.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <div className="mt-4">
            <Table head={["Name", "Phone", "Email", "Birthday", "Points", "Offers"]}>
              {plan.rows.slice(0, 10).map((r, i) => (
                <tr key={i}>
                  <Td>{r.name ?? "Unnamed"}</Td>
                  <Td>{r.phone ?? "—"}</Td>
                  <Td>{r.email ?? "—"}</Td>
                  <Td>{r.birthday ?? "—"}</Td>
                  <Td>{r.points.toLocaleString()}</Td>
                  <Td>{r.optIn ? "Yes" : "No"}</Td>
                </tr>
              ))}
            </Table>
            {plan.rows.length > 10 && <p className="mt-2 text-xs text-slate-500">Showing the first 10.</p>}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={run} disabled={busy || plan.rows.length === 0}>
              {busy ? `Importing ${progress!.toLocaleString()} of ${plan.rows.length.toLocaleString()}…` : `Import ${plan.rows.length.toLocaleString()} customers`}
            </Button>
            <p className="text-xs text-slate-500">No emails or texts are sent. Points are added on top for customers you already have.</p>
          </div>
        </Card>
      )}
    </div>
  );
}
