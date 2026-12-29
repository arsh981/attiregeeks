"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { readCsvText } from "@/lib/csv-file";
import { parseCsv } from "@/lib/customer-import";
import { formatMoney } from "@/lib/loyalty";
import {
  findMenuHeader,
  guessMenuMapping,
  matchExisting,
  MENU_FIELDS,
  MENU_IMPORT_BATCH,
  MENU_TEMPLATE,
  planMenuFile,
  type ExistingItem,
  type MenuImportPlan,
  type MenuMapping,
} from "@/lib/menu-import";
import { Badge, Button, ButtonAnchor, ButtonLink, Card, Field, Flash, Input, Select } from "@/components/ui";
import type { MenuImportResult } from "@/server/menu-import";
import { getCloverMenu, importMenuBatch } from "./actions";

type Source = { kind: "clover"; name: string; plan: MenuImportPlan } | { kind: "file"; headers: string[]; data: string[][] };
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export function ImportMenu({
  currency,
  clover,
  canConnect,
  existing,
}: {
  currency: string;
  /** Locations connected to Clover, or null when Clover isn't available at all. */
  clover: { id: string; name: string }[] | null;
  canConnect: boolean;
  existing: ExistingItem[];
}) {
  const router = useRouter();
  const [source, setSource] = useState<Source | null>(null);
  const [map, setMap] = useState<MenuMapping>({});
  const [left, setLeft] = useState<Set<number>>(new Set()); // items the owner unticked
  const [update, setUpdate] = useState(false);
  const [loading, setLoading] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<MenuImportResult | null>(null);

  const plan = useMemo(() => {
    if (!source) return null;
    return source.kind === "clover" ? source.plan : planMenuFile(source.headers, source.data, map);
  }, [source, map]);
  const matches = useMemo(() => (plan ? matchExisting(plan.items, existing) : []), [plan, existing]);
  const busy = !!loading || progress !== null;

  const picked = plan ? plan.items.flatMap((item, i) => (left.has(i) || (matches[i] && !update) ? [] : [{ item, matchId: matches[i] }])) : [];
  const newCount = picked.filter((p) => !p.matchId).length;
  const matchedCount = matches.filter(Boolean).length;
  const byCategory = useMemo(() => {
    const m = new Map<string, number[]>();
    plan?.items.forEach((it, i) => {
      const c = it.category ?? "Uncategorized";
      m.set(c, [...(m.get(c) ?? []), i]);
    });
    return [...m];
  }, [plan]);

  function start(next: Source | null) {
    setSource(next);
    setLeft(new Set());
    setError("");
    setDone(null);
  }

  async function pickClover(loc: { id: string; name: string }) {
    start(null);
    setLoading(loc.id);
    try {
      const r = await getCloverMenu(loc.id);
      if (!r.ok) setError(r.error);
      else if (!r.plan.items.length) setError(`There are no items in ${loc.name}'s Clover inventory.`);
      else start({ kind: "clover", name: loc.name, plan: r.plan });
    } catch {
      setError("Clover's menu couldn't be loaded. Check your connection and try again.");
    } finally {
      setLoading("");
    }
  }

  async function pickFile(f: File | undefined) {
    if (!f) return;
    start(null);
    try {
      const rows = parseCsv(await readCsvText(f));
      const h = findMenuHeader(rows);
      if (rows.length < h + 2) throw new Error("There are no menu items in that file.");
      setMap(guessMenuMapping(rows[h]));
      start({ kind: "file", headers: rows[h], data: rows.slice(h + 1) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file couldn't be read.");
    }
  }

  function toggle(indexes: number[], on: boolean) {
    setLeft((prev) => {
      const next = new Set(prev);
      for (const i of indexes) if (on) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  async function run() {
    setError("");
    setProgress(0);
    const total: MenuImportResult = { added: 0, updated: 0, kept: 0 };
    let saved = 0;
    try {
      for (let i = 0; i < picked.length; i += MENU_IMPORT_BATCH) {
        const batch = picked.slice(i, i + MENU_IMPORT_BATCH);
        const r = await importMenuBatch(batch, update);
        if (!r.ok) throw new Error();
        for (const k of Object.keys(total) as (keyof MenuImportResult)[]) total[k] += r.result[k];
        saved += batch.length;
        setProgress(saved);
      }
      setSource(null);
      setDone(total);
      router.refresh();
    } catch {
      setError(`The import stopped after ${saved.toLocaleString()} of ${plural(picked.length, "item")}. Press Import again to finish. Nothing will be added twice.`);
    } finally {
      setProgress(null);
    }
  }

  if (done) {
    return (
      <Card title="Import finished">
        <ul className="space-y-1.5 text-sm text-slate-700">
          <li>{plural(done.added, "new item")} added</li>
          {done.updated > 0 && <li>{plural(done.updated, "item")} updated</li>}
          {done.kept > 0 && <li>{plural(done.kept, "item")} already on your menu and left as they were</li>}
        </ul>
        <div className="mt-5 flex gap-2">
          <ButtonLink href="/dashboard/menu">See menu</ButtonLink>
          <Button variant="secondary" onClick={() => setDone(null)}>
            Import more
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Flash error={error || undefined} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="From Clover">
          {clover === null ? (
            <p className="text-sm text-slate-500">Clover isn&apos;t available on this LoyaltyGeeks install yet.</p>
          ) : clover.length === 0 ? (
            <>
              <p className="text-sm text-slate-600">
                None of your locations are connected to Clover yet. {canConnect ? "Connect one, then come back here." : "Ask the owner to connect one."}
              </p>
              {canConnect && (
                <ButtonLink href="/dashboard/integrations" variant="secondary" className="mt-4">
                  Connect Clover
                </ButtonLink>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-slate-600">Gets items, prices, categories, sizes and extras. Nothing changes on Clover.</p>
              <ul className="mt-3 divide-y divide-slate-100">
                {clover.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="font-medium text-slate-900">{l.name}</span>
                    <Button variant="secondary" disabled={busy} onClick={() => pickClover(l)}>
                      {loading === l.id ? "Getting menu…" : "Get menu"}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Card title="From another app">
          <Field label="Menu file (CSV)" hint="Export your items from Square, Shopify, Toast or any app that saves a CSV or Excel file. In Excel, use File, Save as, CSV.">
            <Input type="file" accept=".csv,.tsv,.txt,text/csv" disabled={busy} onChange={(e) => pickFile(e.target.files?.[0])} />
          </Field>
          <p className="mt-4 text-sm text-slate-600">Can&apos;t export from your app? Fill in our example file instead.</p>
          <ButtonAnchor
            variant="secondary"
            className="mt-2"
            download="menu-example.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(MENU_TEMPLATE)}`}
          >
            Download example file
          </ButtonAnchor>
        </Card>
      </div>

      {source?.kind === "file" && (
        <Card title="Match the columns">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MENU_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <Select
                  value={map[f.key] ?? ""}
                  disabled={busy}
                  onChange={(e) => {
                    const v = e.target.value;
                    setMap((m) => ({ ...m, [f.key]: v === "" ? undefined : Number(v) }));
                    setLeft(new Set());
                  }}
                >
                  <option value="">Not in this file</option>
                  {source.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        </Card>
      )}

      {plan && (
        <Card title={source?.kind === "clover" ? `Check ${source.name}'s Clover menu` : "Check your menu"}>
          {matchedCount > 0 && (
            <label className="mb-4 flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={update} disabled={busy} onChange={(e) => setUpdate(e.target.checked)} />
              <span>
                Also update the {plural(matchedCount, "item")} already on your menu
                <span className="block text-xs text-slate-500">
                  Replaces the price, category, description and choices with the imported ones. Hidden items stay hidden. Leave this off to only add new items.
                </span>
              </span>
            </label>
          )}
          {plan.skipped.length > 0 && (
            <details className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
              <summary className="cursor-pointer">{plural(plan.skipped.length, "row")} will be left out</summary>
              <ul className="mt-2 max-h-48 overflow-y-auto text-xs">
                {plan.skipped.slice(0, 200).map((s, i) => (
                  <li key={i}>
                    {s.name}: {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {plan.items.length === 0 && <p className="text-sm text-slate-500">No items found. Check that Item name and Price are matched to the right columns.</p>}
          <div className="space-y-5">
            {byCategory.map(([category, indexes]) => {
              const usable = indexes.filter((i) => !matches[i] || update);
              return (
                <section key={category}>
                  <label className="flex items-center gap-2 border-b border-slate-200 pb-2 text-sm font-semibold text-slate-900">
                    <input
                      type="checkbox"
                      checked={usable.length > 0 && usable.every((i) => !left.has(i))}
                      disabled={busy || usable.length === 0}
                      onChange={(e) => toggle(usable, e.target.checked)}
                    />
                    {category} <span className="font-normal text-slate-500">{indexes.length}</span>
                  </label>
                  <ul className="divide-y divide-slate-100">
                    {indexes.map((i) => {
                      const item = plan.items[i];
                      const locked = !!matches[i] && !update;
                      return (
                        <li key={i}>
                          <label className="flex items-start gap-2 py-2.5 text-sm">
                            <input type="checkbox" className="mt-1" checked={!locked && !left.has(i)} disabled={busy || locked} onChange={(e) => toggle([i], e.target.checked)} />
                            <span className="min-w-0 flex-1">
                              <span className="font-medium text-slate-900">{item.name}</span>{" "}
                              {matches[i] ? <Badge tone={update ? "blue" : "gray"}>{update ? "Will update" : "Already on your menu"}</Badge> : !item.active && <Badge tone="red">Hidden</Badge>}
                              {item.options.length > 0 && (
                                <span className="block text-xs text-slate-500">
                                  {item.options.map((g) => `${g.name}: ${g.choices.map((c) => c.name + (c.priceCents ? ` +${formatMoney(c.priceCents, currency)}` : "")).join(", ")}`).join(" · ")}
                                </span>
                              )}
                              {!locked &&
                                item.notes.map((n, k) => (
                                  <span key={k} className="block text-xs text-amber-700">
                                    {n}
                                  </span>
                                ))}
                            </span>
                            <span className="font-semibold">{formatMoney(item.priceCents, currency)}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={run} disabled={busy || picked.length === 0}>
              {progress !== null
                ? `Importing ${progress.toLocaleString()} of ${picked.length.toLocaleString()}…`
                : picked.length === 0
                  ? "Nothing to import"
                  : `Import ${plural(picked.length, "item")}`}
            </Button>
            <p className="text-xs text-slate-500">
              {newCount > 0 && `${plural(newCount, "new item")} will show on your ordering page right away, except hidden ones.`}
            </p>
          </div>
        </Card>
      )}
    </div>
  );
}
