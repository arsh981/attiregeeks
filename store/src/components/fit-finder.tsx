"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { recommendSize, type Body } from "@/lib/fit";

const KEY = "ag-fit-v1";
type Shape = -1 | 0 | 1;
const SHAPES = [
  ["chest", "Chest", ["Slimmer", "Average", "Broader"]],
  ["stomach", "Stomach", ["Flatter", "Average", "Rounder"]],
  ["hips", "Hips", ["Narrower", "Average", "Fuller"]],
] as const;

/** "Find my size": a drawer with height & weight, then shape, then a size, like the Shopify theme's size finder. */
export function FitFinder(props: { title: string; image: string | null; price: string; sizes: string[]; onSelect: (size: string) => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [body, setBody] = useState<Body>({ sex: "male", heightCm: 175, weightKg: 75, chest: 0, stomach: 0, hips: 0 });
  const [cm, setCm] = useState(true);
  const [kg, setKg] = useState(true);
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
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const size = recommendSize(body, props.sizes);
  const set = (patch: Partial<Body>) => setBody((b) => ({ ...b, ...patch }));
  const inches = Math.round(body.heightCm / 2.54);

  const head = (n: number) => (
    <>
      <div className="agsf-top">
        <span>Find your perfect size</span>
        <button type="button" className="agsf-x" aria-label="Close" onClick={() => setOpen(false)}>
          ×
        </button>
      </div>
      <div className="agsf-prod">
        {/* eslint-disable-next-line @next/next/no-img-element -- CDN mockup */}
        {props.image && <img src={props.image} alt="" />}
        <div>
          <b>{props.title}</b>
          <span>{props.price}</span>
        </div>
      </div>
      <div className="agsf-steps">
        <i className="on" />
        <i className={n >= 2 ? "on" : ""} />
      </div>
      <div className="agsf-count">0{Math.min(n, 2)} / 02</div>
    </>
  );

  const drawer = (
    <div
      className="agsf-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Find your size"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="agsf-panel">
        {step === 1 && (
          <>
            {head(1)}
            <div className="agsf-h">Let&apos;s find your fit</div>
            <p className="agsf-sub">Two measurements are all it takes. Drag to adjust.</p>
            <div className="agsf-label">Sizing</div>
            <div className="agsf-seg">
              {(["female", "male"] as const).map((s) => (
                <button key={s} type="button" className={body.sex === s ? "on" : ""} onClick={() => set({ sex: s })}>
                  {s}
                </button>
              ))}
            </div>
            <div className="agsf-body">
              <div className="agsf-fig">
                <Figure body={body} />
              </div>
              <div>
                <Measure
                  label="Height"
                  units={["CM", "FT/IN"]}
                  metric={cm}
                  onUnit={setCm}
                  value={
                    cm ? (
                      <>
                        {body.heightCm}
                        <small>cm</small>
                      </>
                    ) : (
                      <>
                        {Math.floor(inches / 12)}′{inches % 12}″<small>ft</small>
                      </>
                    )
                  }
                  min={140}
                  max={210}
                  raw={body.heightCm}
                  step={cm ? 1 : 2.54}
                  onChange={(v) => set({ heightCm: Math.round(v) })}
                />
                <Measure
                  label="Weight"
                  units={["KG", "LBS"]}
                  metric={kg}
                  onUnit={setKg}
                  value={
                    <>
                      {kg ? body.weightKg : Math.round(body.weightKg * 2.2046)}
                      <small>{kg ? "kg" : "lbs"}</small>
                    </>
                  }
                  min={40}
                  max={160}
                  raw={body.weightKg}
                  step={kg ? 1 : 0.4536}
                  onChange={(v) => set({ weightKg: Math.round(v) })}
                />
              </div>
            </div>
            <div className="agsf-est">
              <div>
                <div className="agsf-label">Live estimate</div>
                <small>Refined in the next step</small>
              </div>
              <div className="agsf-big">{size ?? "–"}</div>
            </div>
            <button type="button" className="agsf-cta" onClick={() => setStep(2)}>
              Next: your shape
            </button>
            <p className="agsf-note">🔒 Saved privately on this device, so every piece shows your size.</p>
          </>
        )}

        {step === 2 && (
          <>
            {head(2)}
            <div className="agsf-h">Your shape</div>
            <p className="agsf-sub">Clothes fit bodies, not numbers. Not sure? Leave it at average.</p>
            {SHAPES.map(([key, label, opts]) => (
              <div key={key} className="agsf-shape">
                <div className="agsf-label">{label}</div>
                <div className="agsf-opts">
                  {opts.map((o, k) => {
                    const v = (k - 1) as Shape;
                    return (
                      <button key={o} type="button" className={(body[key] ?? 0) === v ? "on" : ""} onClick={() => set({ [key]: v })}>
                        <ShapeIcon kind={key} level={v} />
                        {o}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <button
              type="button"
              className="agsf-cta"
              onClick={() => {
                localStorage.setItem(KEY, JSON.stringify(body));
                setSaved(size);
                setStep(3);
              }}
            >
              Show my size
            </button>
            <button type="button" className="agsf-cta ghost" onClick={() => setStep(1)}>
              Back
            </button>
          </>
        )}

        {step === 3 && (
          <>
            {head(2)}
            <div className="agsf-result">
              <div className="agsf-label">Your size in this piece</div>
              <div className="agsf-big">{size ?? "–"}</div>
              <p className="agsf-why">
                Based on your {body.heightCm} cm, {body.weightKg} kg frame and your shape, <b>{size}</b> gives you a comfortable regular fit in this piece.
              </p>
            </div>
            {size && (
              <button
                type="button"
                className="agsf-cta"
                onClick={() => {
                  props.onSelect(size);
                  setOpen(false);
                }}
              >
                Select size {size}
              </button>
            )}
            <button type="button" className="agsf-cta ghost" onClick={() => setStep(1)}>
              Start over
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        className="agsf-trigger"
        onClick={() => {
          setStep(1);
          setOpen(true);
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M3 8h18v8H3z" />
          <path d="M7 8v3M11 8v4M15 8v3M19 8v4" />
        </svg>
        <span>Find my size</span>
        {saved && <em>{saved}</em>}
      </button>
      {open && createPortal(drawer, document.body)}
    </>
  );
}

function Measure(props: {
  label: string;
  units: [string, string];
  metric: boolean;
  onUnit: (metric: boolean) => void;
  value: React.ReactNode;
  min: number;
  max: number;
  raw: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const clamp = (v: number) => Math.min(props.max, Math.max(props.min, v));
  return (
    <div className="agsf-meas">
      <div className="agsf-mrow">
        <div className="agsf-label">{props.label}</div>
        <div className="agsf-units">
          {props.units.map((u, i) => (
            <button key={u} type="button" className={(i === 0) === props.metric ? "on" : ""} onClick={() => props.onUnit(i === 0)}>
              {u}
            </button>
          ))}
        </div>
      </div>
      <div className="agsf-val">{props.value}</div>
      <div className="agsf-ctl">
        <button type="button" aria-label={`Less ${props.label.toLowerCase()}`} onClick={() => props.onChange(clamp(props.raw - props.step))}>
          −
        </button>
        <input type="range" aria-label={props.label} min={props.min} max={props.max} value={props.raw} onChange={(e) => props.onChange(Number(e.target.value))} />
        <button type="button" aria-label={`More ${props.label.toLowerCase()}`} onClick={() => props.onChange(clamp(props.raw + props.step))}>
          +
        </button>
      </div>
    </div>
  );
}

/** The theme's silhouette: wider with BMI, taller with height. */
function Figure({ body }: { body: Body }) {
  const m = body.heightCm / 100;
  const sx = Math.max(0.8, Math.min(1.6, 0.82 + (body.weightKg / m / m - 18) * 0.025));
  const sy = Math.max(0.75, Math.min(1.05, 0.78 + (body.heightCm - 150) / 300));
  return (
    <svg width="40" height="160" viewBox="0 0 40 160" style={{ transform: `scale(${sx.toFixed(2)},${sy.toFixed(2)})` }} aria-hidden="true">
      <circle cx="20" cy="12" r="9" fill="#111" />
      <path d="M8 26h24l4 52h-6l-2-34-1 112h-7l-0-60-0 60h-7l-1-112-2 34H4z" fill="#111" />
    </svg>
  );
}

function ShapeIcon({ kind, level }: { kind: "chest" | "stomach" | "hips"; level: Shape }) {
  const w = [5, 9, 13][level + 1];
  const d = {
    chest: `M${20 - w} 6 L${20 + w} 6 L${20 + w - 3} 34 L${20 - w + 3} 34 Z`,
    stomach: `M14 4 Q${14 - w * 0.6} 20 14 36 M26 4 Q${26 + w * 0.6} 20 26 36`,
    hips: `M13 4 Q${13 - w * 0.7} 22 15 36 M27 4 Q${27 + w * 0.7} 22 25 36`,
  }[kind];
  return (
    <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
