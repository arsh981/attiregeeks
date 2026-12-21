"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { CARD_IMAGE_SPECS, imageNamesFor, type BarcodeFormat, type CardColors, type CardImageKind, type CardImageName } from "@/lib/card-design";
import { saveCardDesignAction } from "../actions";

type Props = {
  orgName: string;
  colors: CardColors;
  barcode: BarcodeFormat;
  /** Current saved images to preview (URLs), if any. */
  logoUrl: string | null;
  bannerUrl: string | null;
};

function loadImage(src: File | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file isn't an image we can read. Try a PNG or JPG."));
    img.src = typeof src === "string" ? src : URL.createObjectURL(src);
  });
}

/** Banner framing: zoom (1 = just fills the card) and the image point shown at the center (0..1). */
type Crop = { zoom: number; cx: number; cy: number };
const CENTER: Crop = { zoom: 1, cx: 0.5, cy: 0.5 };
const STRIP_RATIO = 123 / 375;

/** Scale (frame widths per image pixel) for a frame of the given height/width ratio. */
const coverScale = (img: HTMLImageElement, ratio: number, zoom: number) =>
  Math.max(1 / img.naturalWidth, ratio / img.naturalHeight) * zoom;

/** Keeps the framed point where the image still covers the whole frame. */
function clampCrop(img: HTMLImageElement, c: Crop): Crop {
  const s = coverScale(img, STRIP_RATIO, c.zoom);
  const hx = 0.5 / (img.naturalWidth * s);
  const hy = STRIP_RATIO / 2 / (img.naturalHeight * s);
  const clamp = (v: number, h: number) => (h >= 0.5 ? 0.5 : Math.min(1 - h, Math.max(h, v)));
  return { zoom: c.zoom, cx: clamp(c.cx, hx), cy: clamp(c.cy, hy) };
}

/** Draws the upload at each size Apple and Google need, as PNG data URLs. */
function renderSizes(img: HTMLImageElement, kind: CardImageKind, crop: Crop = CENTER) {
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
    if (fit === "cover") {
      // Same framing as the preview: the chosen point at the center, at the chosen zoom.
      const scale = Math.max(w / iw, h / ih) * crop.zoom;
      const x = Math.min(0, Math.max(w - iw * scale, w / 2 - crop.cx * iw * scale));
      const y = Math.min(0, Math.max(h - ih * scale, h / 2 - crop.cy * ih * scale));
      ctx.drawImage(img, x, y, iw * scale, ih * scale);
    } else {
      const box = fit === "pad" ? 0.7 : 1;
      const scale = Math.min((w * box) / iw, (h * box) / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    out[name] = canvas.toDataURL("image/png");
  }
  return out;
}

export function CardDesigner({ orgName, colors: initial, barcode: initialBarcode, logoUrl, bannerUrl }: Props) {
  const [colors, setColors] = useState(initial);
  const [barcode, setBarcode] = useState<BarcodeFormat>(initialBarcode);
  const [logo, setLogo] = useState<string | null>(logoUrl);
  const [logoFiles, setLogoFiles] = useState<Partial<Record<CardImageName, string>>>({});
  // The banner stays a full image while it's framed; its sizes are drawn when saving.
  const [bannerImg, setBannerImg] = useState<HTMLImageElement | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(bannerUrl);
  const [crop, setCrop] = useState<Crop>(CENTER);
  const [remove, setRemove] = useState<Record<CardImageKind, boolean>>({ logo: false, banner: false });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null);

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const sizes = renderSizes(await loadImage(file), "logo");
      setLogoFiles(sizes);
      setRemove((r) => ({ ...r, logo: false }));
      setLogo(sizes["logo@2x.png"]!);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function pickBanner(src: File | string | undefined) {
    if (!src) return;
    setError(null);
    try {
      const img = await loadImage(src);
      setBannerImg(img);
      setCrop(CENTER);
      setRemove((r) => ({ ...r, banner: false }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function clear(kind: CardImageKind) {
    setRemove((r) => ({ ...r, [kind]: true }));
    if (kind === "logo") {
      setLogoFiles({});
      setLogo(null);
    } else {
      setBannerImg(null);
      setSavedBanner(null);
    }
  }

  // Drag the banner in the preview to move it.
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!bannerImg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, crop };
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || !bannerImg || !frame.current) return;
    const fw = frame.current.clientWidth;
    const s = coverScale(bannerImg, STRIP_RATIO, d.crop.zoom);
    const dx = (e.clientX - d.x) / fw / (bannerImg.naturalWidth * s);
    const dy = (e.clientY - d.y) / fw / (bannerImg.naturalHeight * s);
    setCrop(clampCrop(bannerImg, { ...d.crop, cx: d.crop.cx - dx, cy: d.crop.cy - dy }));
  }
  const onPointerUp = () => (drag.current = null);

  async function submit(fd: FormData) {
    for (const [name, data] of Object.entries(logoFiles)) fd.set(`img:${name}`, data);
    if (bannerImg) for (const [name, data] of Object.entries(renderSizes(bannerImg, "banner", crop))) fd.set(`img:${name}`, data);
    if (remove.logo) fd.set("remove:logo", "1");
    if (remove.banner) fd.set("remove:banner", "1");
    setSaving(true);
    await saveCardDesignAction(fd);
  }

  // Where the framed banner sits in the preview, in % of the frame.
  let bannerStyle: CSSProperties | undefined;
  if (bannerImg) {
    const s = coverScale(bannerImg, STRIP_RATIO, crop.zoom);
    const w = bannerImg.naturalWidth * s;
    const h = bannerImg.naturalHeight * s;
    bannerStyle = {
      width: `${w * 100}%`,
      left: `${(0.5 - crop.cx * w) * 100}%`,
      top: `${((STRIP_RATIO / 2 - crop.cy * h) / STRIP_RATIO) * 100}%`,
      maxWidth: "none",
    };
  }
  const hasBanner = !!bannerImg || !!savedBanner;
  const showBanner = hasBanner && !remove.banner;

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
    <form action={submit} className="grid gap-6 md:grid-cols-2">
      <div className="space-y-4">
        {colorField("backgroundColor", "Card color")}
        {colorField("textColor", "Text color")}
        {colorField("labelColor", "Label color")}

        <div className="space-y-1 text-sm">
          <div className="font-medium">Logo</div>
          <p className="text-xs text-slate-500">A wide logo with a see-through background (PNG) looks best. It also becomes the card&apos;s icon.</p>
          <p className="text-xs text-slate-500">
            <span className="font-medium text-slate-700">Best size: 480 × 150 pixels</span> or bigger.
          </p>
          <div className="flex items-center gap-3">
            <input type="file" accept="image/*" onChange={(e) => pickLogo(e.target.files?.[0])} className="text-xs" aria-label="Upload logo" />
            {logo && (
              <button type="button" onClick={() => clear("logo")} className="text-xs font-medium text-red-600 hover:underline">
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1 text-sm">
          <div className="font-medium">Banner image</div>
          <p className="text-xs text-slate-500">A wide photo, like your food or shop. It&apos;s shown across the card, with the points just below it.</p>
          <p className="text-xs text-slate-500">
            <span className="font-medium text-slate-700">Best size: 1125 × 369 pixels</span> (about 3 wide to 1 tall) or bigger, PNG or JPG.
          </p>
          <div className="flex items-center gap-3">
            <input type="file" accept="image/*" onChange={(e) => pickBanner(e.target.files?.[0])} className="text-xs" aria-label="Upload banner image" />
            {hasBanner && (
              <button type="button" onClick={() => clear("banner")} className="text-xs font-medium text-red-600 hover:underline">
                Remove
              </button>
            )}
          </div>
          {bannerImg && (bannerImg.naturalWidth < 1125 || bannerImg.naturalHeight < 369) && (
            <p className="text-xs text-amber-700">
              This image is {bannerImg.naturalWidth} × {bannerImg.naturalHeight} pixels, smaller than 1125 × 369, so it may look blurry on the card.
            </p>
          )}
          {bannerImg ? (
            <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <p className="text-xs text-slate-600">Drag the banner in the preview to move it. Use the slider to zoom and crop.</p>
              <label className="flex items-center gap-3 text-xs">
                Zoom
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.01}
                  value={crop.zoom}
                  onChange={(e) => setCrop(clampCrop(bannerImg, { ...crop, zoom: Number(e.target.value) }))}
                  className="flex-1 accent-brand-600"
                  aria-label="Banner zoom"
                />
              </label>
              <button type="button" onClick={() => setCrop(CENTER)} className="text-xs font-medium text-brand-600 hover:underline">
                Reset
              </button>
            </div>
          ) : (
            savedBanner && (
              <button type="button" onClick={() => pickBanner(savedBanner)} className="text-xs font-medium text-brand-600 hover:underline">
                Move or crop banner
              </button>
            )
          )}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Scan code</legend>
          <p className="text-xs text-slate-500">What staff scan at the counter. The staff scanner app reads both.</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["qr", "QR code", "Square code. Works with phone cameras."],
                ["code128", "Barcode", "Classic lines. Works with counter barcode scanners."],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className={`cursor-pointer rounded-xl p-3 text-sm ring-1 ${barcode === value ? "bg-brand-50 ring-2 ring-brand-500" : "ring-slate-200 hover:bg-slate-50"}`}
              >
                <input type="radio" name="barcode" value={value} checked={barcode === value} onChange={() => setBarcode(value)} className="sr-only" />
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-slate-500">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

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
          <div
            ref={frame}
            className={`relative aspect-[375/123] w-full touch-none overflow-hidden select-none ${bannerImg ? "cursor-move" : ""}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {bannerImg ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bannerImg.src} alt="" draggable={false} className="pointer-events-none absolute" style={bannerStyle} />
            ) : (
              savedBanner && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={savedBanner} alt="" className="absolute inset-0 h-full w-full object-cover" />
              )
            )}
            {/* Without a banner the points sit big on the card color; with one they move below it. */}
            {!showBanner && (
              <div className="pointer-events-none absolute bottom-2 left-4">
                <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                  Points
                </div>
                <div className="text-3xl font-light">1,250</div>
              </div>
            )}
          </div>
          <div className="flex justify-between px-4 pt-3 text-sm">
            <div>
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                {showBanner ? "Points" : "Name"}
              </div>
              {showBanner ? <span className="text-lg">1,250</span> : "Alex"}
            </div>
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                Next reward
              </div>
              250 points to go
            </div>
          </div>
          {showBanner && (
            <div className="px-4 pt-2 text-sm">
              <div className="text-[10px] font-semibold uppercase" style={{ color: colors.labelColor }}>
                Name
              </div>
              Alex
            </div>
          )}
          <div className="pb-3" />
          <div className="flex justify-center pb-5 pt-2">
            {barcode === "qr" ? (
              <div className="h-24 w-24 rounded-lg bg-white" />
            ) : (
              <div className="flex h-20 w-56 flex-col items-center justify-center rounded-lg bg-white px-3 text-[10px] text-slate-700">
                <div className="h-10 w-full bg-[repeating-linear-gradient(90deg,#111_0_2px,transparent_2px_4px,#111_4px_5px,transparent_5px_8px,#111_8px_11px,transparent_11px_12px)]" />
                <div className="mt-1">Member 1A2B3C4D</div>
              </div>
            )}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Google Wallet uses the same color, logo and banner.</p>
      </div>
    </form>
  );
}
