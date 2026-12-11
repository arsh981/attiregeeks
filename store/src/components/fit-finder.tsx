"use client";

import { useEffect, useState } from "react";
import { recommendSize, type Body } from "@/lib/fit";

const KEY = "ag-fit-v1";
type Shape = -1 | 0 | 1;

/** "Find my size": two steps (height & weight, then shape) and a recommendation, like the Shopify theme's size finder. */
export function FitFinder(props: { title: string; image: string | null; price: string; sizes: string[]; onSelect: (size: string) => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [body, setBody] = useState<Body>({ sex: "male", heightCm: 175, weightKg: 75, chest: 0, stomach: 0, hips: 0 });
  const [metric, setMetric] = useState({ h: true, w: true });
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    try {
      const b = JSON.parse(localStorage.getItem(KEY) ?? "null") as Body | null;
      if (b?.heightCm) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage after hydration
        setBody(b);
        setSaved(recommendSize(b, props.sizes));
      }
    } catch {}
  }, [props.sizes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const size = recommendSize(body, props.sizes);
  const set = (patch: Partial<Body>) => setBody((b) => ({ ...b, ...patch }));
  const ft = Math.floor(body.heightCm / 2.54 / 12);
  const inch = Math.round(body.heightCm / 2.54 - ft * 12);

  return (
    <>
      <button type="button" onClick={() => (setOpen(true), setStep(1))} className="flex items-center gap-2 text-sm font-semibold tracking-wider text-white/90 uppercase underline underline-offset-4 hover:text-white">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="2" y="7" width="20" height="10" rx="1.5" />
          <path d="M6 7v4M10 7v3M14 7v4M18 7v3" />
        </svg>
        Find my size
        {saved && <span className="rounded bg-neon-sky/20 px-1.5 py-0.5 text-xs text-neon-sky no-underline">Your size: {saved}</span>}
      </button>

      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Find your size">
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col overflow-y-auto bg-white p-6 text-[#111] shadow-2xl">
            <div className="flex items-center justify-between text-[11px] tracking-[0.2em] text-neutral-500 uppercase">
              Find your perfect size
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="text-2xl leading-none text-[#111]">
                ×
              </button>
            </div>
            <div className="mt-4 flex items-center gap-3 bg-neutral-100 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN mockup */}
              {props.image && <img src={props.image} alt="" className="h-11 w-11 bg-white object-contain" />}
              <div>
                <div className="text-sm font-bold tracking-wide uppercase">{props.title}</div>
                <div className="text-sm text-neutral-500">{props.price}</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-1.5">
              <div className="h-0.5 bg-[#111]" />
              <div className={`h-0.5 ${step > 1 ? "bg-[#111]" : "bg-neutral-200"}`} />
            </div>
            <div className="mt-2 text-[11px] tracking-widest text-neutral-500">{step === 1 ? "01" : "02"} / 02</div>

            {step === 1 && (
              <>
                <h2 className="mt-5 font-display text-xl font-bold tracking-wide uppercase">Let&apos;s find your fit</h2>
                <p className="mt-1 text-sm text-neutral-500">Two measurements are all it takes. Drag to adjust.</p>
                <div className="mt-5 text-[11px] tracking-widest text-neutral-500 uppercase">Sizing</div>
                <div className="mt-2 grid grid-cols-2 border border-[#111]">
                  {(["female", "male"] as const).map((s) => (
                    <button key={s} type="button" onClick={() => set({ sex: s })} className={`py-3 text-xs font-semibold tracking-[0.2em] uppercase ${body.sex === s ? "bg-[#111] text-white" : ""}`}>
                      {s}
                    </button>
                  ))}
                </div>
                <div className="mt-6 grid grid-cols-[64px_1fr] gap-4">
                  <Figure body={body} />
                  <div className="space-y-5">
                    <Measure
                      label="Height"
                      value={metric.h ? `${body.heightCm}` : `${ft}′${inch}″`}
                      unit={metric.h ? "cm" : ""}
                      units={["CM", "FT/IN"]}
                      metric={metric.h}
                      onUnit={(m) => setMetric((u) => ({ ...u, h: m }))}
                      min={140}
                      max={210}
                      raw={body.heightCm}
                      step={metric.h ? 1 : 2.54}
                      onChange={(v) => set({ heightCm: Math.round(v) })}
                    />
                    <Measure
                      label="Weight"
                      value={metric.w ? `${body.weightKg}` : `${Math.round(body.weightKg * 2.2046)}`}
                      unit={metric.w ? "kg" : "lbs"}
                      units={["KG", "LBS"]}
                      metric={metric.w}
                      onUnit={(m) => setMetric((u) => ({ ...u, w: m }))}
                      min={40}
                      max={160}
                      raw={body.weightKg}
                      step={metric.w ? 1 : 0.4536}
                      onChange={(v) => set({ weightKg: Math.round(v) })}
                    />
                  </div>
                </div>
                <div className="mt-6 flex items-center justify-between border-t border-neutral-200 pt-4">
                  <div>
                    <div className="text-[11px] tracking-widest text-neutral-500 uppercase">Live estimate</div>
                    <div className="text-xs text-neutral-500">Refined in the next step</div>
                  </div>
                  <div className="font-display text-3xl font-extrabold">{size ?? "–"}</div>
                </div>
                <button type="button" onClick={() => setStep(2)} className="mt-5 bg-[#111] py-3.5 text-sm font-semibold tracking-[0.2em] text-white uppercase">
                  Next: your shape
                </button>
                <p className="mt-3 text-xs text-neutral-500">🔒 Saved privately on this device, so every piece shows your size.</p>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="mt-5 font-display text-xl font-bold tracking-wide uppercase">Your shape</h2>
                <p className="mt-1 text-sm text-neutral-500">Clothes fit bodies, not numbers. Not sure? Leave it at average.</p>
                {(
                  [
                    ["chest", "Chest", ["Slimmer", "Average", "Broader"]],
                    ["stomach", "Stomach", ["Flatter", "Average", "Rounder"]],
                    ["hips", "Hips", ["Narrower", "Average", "Fuller"]],
                  ] as const
                ).map(([key, label, opts]) => (
                  <div key={key} className="mt-5">
                    <div className="text-[11px] tracking-widest text-neutral-500 uppercase">{label}</div>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {opts.map((o, i) => {
                        const v = (i - 1) as Shape;
                        const on = (body[key] ?? 0) === v;
                        return (
                          <button key={o} type="button" onClick={() => set({ [key]: v })} className={`flex flex-col items-center gap-1 border py-3 text-xs ${on ? "border-[#111] bg-[#111] text-white" : "border-neutral-300"}`}>
                            <svg viewBox="0 0 40 40" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                              <path d={`M${14 - i * 2} 8c0 8 ${-1 - i} 16 0 24M${26 + i * 2} 8c0 8 ${1 + i} 16 0 24`} />
                            </svg>
                            {o}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(KEY, JSON.stringify(body));
                    setSaved(size);
                    setStep(3);
                  }}
                  className="mt-6 bg-[#111] py-3.5 text-sm font-semibold tracking-[0.2em] text-white uppercase"
                >
                  Show my size
                </button>
                <button type="button" onClick={() => setStep(1)} className="mt-2 py-2 text-sm text-neutral-600 underline">
                  Back
                </button>
              </>
            )}

            {step === 3 && size && (
              <div className="mt-6 text-center">
                <div className="text-[11px] tracking-widest text-neutral-500 uppercase">Your size in this piece</div>
                <div className="font-display text-7xl font-extrabold">{size}</div>
                <p className="mt-2 text-sm text-neutral-700">
                  Based on your {body.heightCm} cm, {body.weightKg} kg frame and your shape, <b>{size}</b> gives you a comfortable regular fit in this piece.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    props.onSelect(size);
                    setOpen(false);
                  }}
                  className="mt-6 w-full bg-[#111] py-3.5 text-sm font-semibold tracking-[0.2em] text-white uppercase"
                >
                  Select size {size}
                </button>
                <button type="button" onClick={() => setStep(1)} className="mt-3 w-full border border-[#111] py-3.5 text-sm font-semibold tracking-[0.2em] uppercase">
                  Start over
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Measure(props: {
  label: string;
  value: string;
  unit: string;
  units: [string, string];
  metric: boolean;
  onUnit: (metric: boolean) => void;
  min: number;
  max: number;
  raw: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const clamp = (v: number) => Math.min(props.max, Math.max(props.min, v));
  return (
    <div className="border-b border-neutral-200 pb-4">
      <div className="flex items-center justify-between text-[11px] tracking-widest text-neutral-500 uppercase">
        {props.label}
        <span className="flex gap-3">
          {props.units.map((u, i) => (
            <button key={u} type="button" onClick={() => props.onUnit(i === 0)} className={(i === 0) === props.metric ? "text-[#111] underline" : ""}>
              {u}
            </button>
          ))}
        </span>
      </div>
      <div className="mt-1 text-3xl font-semibold">
        {props.value} <span className="text-xs text-neutral-500">{props.unit}</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label={`Decrease ${props.label.toLowerCase()}`} onClick={() => props.onChange(clamp(props.raw - props.step))} className="h-7 w-7 border border-neutral-300">
          −
        </button>
        <input type="range" aria-label={props.label} min={props.min} max={props.max} value={props.raw} onChange={(e) => props.onChange(Number(e.target.value))} className="flex-1 accent-[#111]" />
        <button type="button" aria-label={`Increase ${props.label.toLowerCase()}`} onClick={() => props.onChange(clamp(props.raw + props.step))} className="h-7 w-7 border border-neutral-300">
          +
        </button>
      </div>
    </div>
  );
}

/** A simple figure that gets taller and wider with the sliders. */
function Figure({ body }: { body: Body }) {
  const h = 60 + ((body.heightCm - 140) / 70) * 40;
  const w = 0.7 + ((body.weightKg / (body.heightCm / 100) ** 2 - 15) / 25) * 0.9;
  return (
    <svg viewBox="0 0 40 110" className="self-center" aria-hidden="true">
      <g transform={`translate(20 ${108 - h}) scale(${Math.max(0.6, Math.min(1.7, w))} ${h / 100})`} fill="#111">
        <circle cx="0" cy="7" r="7" />
        <rect x="-9" y="16" width="18" height="40" rx="4" />
        <rect x="-8" y="54" width="7" height="46" rx="3" />
        <rect x="1" y="54" width="7" height="46" rx="3" />
      </g>
    </svg>
  );
}
