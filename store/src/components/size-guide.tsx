"use client";

import { useRef, useState } from "react";
import { measuringTips, onlySizes, sameSize, type SizeGuide as Guide } from "@/lib/size-guide";

/** "Size guide": the product's measurements in a panel, with the picked size marked. */
export function SizeGuide(props: { guide: Guide; title: string; sizes: string[]; selected?: string; metric: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [unit, setUnit] = useState<"inches" | "cm">(props.metric ? "cm" : "inches");
  const full = props.guide[unit] ?? props.guide.inches ?? props.guide.cm;
  if (!full) return null;
  const table = onlySizes(full, props.sizes);
  const both = props.guide.inches && props.guide.cm;
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className="agsf-trigger" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M4 5h16v14H4zM4 10h16M10 5v14" />
        </svg>
        <span>Size guide</span>
      </button>
      <dialog
        ref={dialog}
        className="size-guide"
        aria-label={`Size guide for ${props.title}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="p-6 md:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="shop-heading text-2xl">Size guide</h2>
              <p className="mt-1 text-sm text-mute">{props.title}</p>
            </div>
            <button type="button" aria-label="Close" className="-mt-1 -mr-2 px-2 text-2xl leading-none" onClick={close}>
              ×
            </button>
          </div>
          {both && (
            <div className="mt-5 inline-flex rounded-full border border-line p-1 text-sm" role="group" aria-label="Units">
              {(["inches", "cm"] as const).map((u) => (
                <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)} className={`rounded-full px-4 py-1.5 ${unit === u ? "bg-bark text-paper" : "text-bark"}`}>
                  {u === "inches" ? "Inches" : "cm"}
                </button>
              ))}
            </div>
          )}
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm tabular-nums">
              <thead>
                <tr className="border-b border-line align-bottom">
                  {["Size", ...table.columns].map((c) => (
                    <th key={c} scope="col" className="py-2.5 pr-4 font-medium first:pl-3">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => {
                  const picked = !!props.selected && sameSize(props.selected, r.size);
                  return (
                    <tr key={r.size} aria-current={picked || undefined} className={`border-b border-line ${picked ? "bg-tile font-medium" : ""}`}>
                      <th scope="row" className="py-2.5 pr-4 pl-3 font-medium whitespace-nowrap">
                        {r.size}
                      </th>
                      {r.values.map((v, i) => (
                        <td key={i} className="py-2.5 pr-4 whitespace-nowrap">
                          {v}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h3 className="mt-6 text-sm font-medium">How to measure</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-mute">
            {measuringTips(props.guide).map(([name, how]) => (
              <li key={name}>
                <span className="text-bark">{name}:</span> {how}
              </li>
            ))}
          </ul>
          {table.columns.some((c) => /^(body |shirt )?length$/i.test(c)) && (
            <p className="mt-4 text-sm text-mute">Tip: compare these with something you already own that fits well. Between two sizes? Pick the bigger one for a relaxed fit.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
