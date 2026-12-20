"use client";

import { useState } from "react";
import { CARD_IMAGE_SPECS, imageNamesFor, type CardColors, type CardImageKind, type CardImageName } from "@/lib/card-design";
import { saveCardDesignAction } from "../actions";

type Props = {
  orgName: string;
  colors: CardColors;
  /** Current saved images to preview (URLs), if any. */
  logoUrl: string | null;
  bannerUrl: string | null;
};

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file isn't an image we can read. Try a PNG or JPG."));
    img.src = URL.createObjectURL(file);
  });
}

/** Draws the upload at each size Apple and Google need, as PNG data URLs. */
function renderSizes(img: HTMLImageElement, kind: CardImageKind) {
  const out: Partial<Record<CardImageName, string>> = {};
  for (const name of imageNamesFor(kind)) {
    const { w, h, fit } = CARD_IMAGE_SPECS[name];
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    // contain: whole logo visible; pad: same with a margin (Google shows logos in a circle); cover: fill and crop.
    const box = fit === "pad" ? 0.7 : 1;
    const scale = fit === "cover" ? Math.max(w / iw, h / ih) : Math.min((w * box) / iw, (h * box) / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    out[name] = canvas.toDataURL("image/png");
  }
  return out;
}

export function CardDesigner({ orgName, colors: initial, logoUrl, bannerUrl }: Props) {
  const [colors, setColors] = useState(initial);
  const [logo, setLogo] = useState<string | null>(logoUrl);
  const [banner, setBanner] = useState<string | null>(bannerUrl);
  const [files, setFiles] = useState<Partial<Record<CardImageName, string>>>({});
  const [remove, setRemove] = useState<Record<CardImageKind, boolean>>({ logo: false, banner: false });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function pick(kind: CardImageKind, file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const img = await loadImage(file);
      const sizes = renderSizes(img, kind);
      setFiles((f) => {
        const next = { ...f };
        for (const n of imageNamesFor(kind)) delete next[n];
        return { ...next, ...sizes };
      });
      setRemove((r) => ({ ...r, [kind]: false }));
      if (kind === "logo") setLogo(sizes["logo@2x.png"]!);
      else setBanner(sizes["strip@2x.png"]!);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function clear(kind: CardImageKind) {
    setFiles((f) => {
      const next = { ...f };
      for (const n of imageNamesFor(kind)) delete next[n];
      return next;
    });
    setRemove((r) => ({ ...r, [kind]: true }));
    if (kind === "logo") setLogo(null);
    else setBanner(null);
  }

  const colorField = (key: keyof CardColors, label: string) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <span className="flex items-center gap-2">
        <code className="text-xs text-slate-500">{colors[key]}</code>
        <input
          type="color"
          name={key}
          value={colors[key]}
          onChange={(e) => setColors((c) => ({ ...c, [key]: e.target.value }))}
          className="h-9 w-12 cursor-pointer rounded-lg border-0 bg-transparent p-0"
        />
      </span>
    </label>
  );

  return (
    <form action={saveCardDesignAction} onSubmit={() => setSaving(true)} className="grid gap-6 md:grid-cols-2">
      {Object.entries(files).map(([name, data]) => (
        <input key={name} type="hidden" name={`img:${name}`} value={data} />
      ))}
      {remove.logo && <input type="hidden" name="remove:logo" value="1" />}
      {remove.banner && <input type="hidden" name="remove:banner" value="1" />}

      <div className="space-y-4">
        {colorField("backgroundColor", "Card color")}
        {colorField("textColor", "Text color")}
        {colorField("labelColor", "Label color")}

        <div className="space-y-1 text-sm">
          <div className="font-medium">Logo</div>
          <p className="text-xs text-slate-500">A wide logo with a see-through background (PNG) looks best. It also becomes the card&apos;s icon.</p>
          <div className="flex items-center gap-3">
            <input type="file" accept="image/*" onChange={(e) => pick("logo", e.target.files?.[0])} className="text-xs" aria-label="Upload logo" />
            {logo && (
              <button type="button" onClick={() => clear("logo")} className="text-xs font-medium text-red-600 hover:underline">
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1 text-sm">
          <div className="font-medium">Banner image</div>
          <p className="text-xs text-slate-500">A wide photo, like your food or shop. It&apos;s shown across the card behind the points.</p>
          <div className="flex items-center gap-3">
            <input type="file" accept="image/*" onChange={(e) => pick("banner", e.target.files?.[0])} className="text-xs" aria-label="Upload banner image" />
            {banner && (
              <button type="button" onClick={() => clear("banner")} className="text-xs font-medium text-red-600 hover:underline">
                Remove
              </button>
            )}
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          disabled={saving}
          className="w-full rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save card design"}
        </button>
      </div>

      {/* Preview, shaped like an Apple Wallet store card. */}
      <div>
        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Preview</div>
        <div className="overflow-hidden rounded-2xl shadow-lg" style={{ backgroundColor: colors.backgroundColor, color: colors.textColor }}>
          <div className="flex h-14 items-center justify-between px-4">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="" className="h-9 max-w-[60%] object-contain object-left" />
            ) : (
              <span className="font-semibold">{orgName}</span>
            )}
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                Tier
              </div>
              <div className="text-sm">Gold</div>
            </div>
          </div>
          <div className="relative aspect-[375/123] w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {banner && <img src={banner} alt="" className="absolute inset-0 h-full w-full object-cover" />}
            <div className="absolute bottom-2 left-4">
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                Points
              </div>
              <div className="text-3xl font-light">1,250</div>
            </div>
          </div>
          <div className="flex justify-between px-4 py-3 text-sm">
            <div>
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                Name
              </div>
              Alex
            </div>
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                Next reward
              </div>
              250 points to go
            </div>
          </div>
          <div className="flex justify-center pb-5 pt-2">
            <div className="h-24 w-24 rounded-lg bg-white" />
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Google Wallet uses the same color, logo and banner.</p>
      </div>
    </form>
  );
}
