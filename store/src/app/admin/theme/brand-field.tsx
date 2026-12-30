"use client";

import { useRef, useState } from "react";
import { artBounds, placeInside } from "./brand-image";

// The logo canvas matches the original logo file, so any logo lines up in the header and emails.
const LOGO = { canvas: { width: 1200, height: 650 }, box: { width: 1000, height: 420 } };
const ICON = { canvas: { width: 192, height: 192 }, box: { width: 192, height: 192 } };
const APPLE = { canvas: { width: 180, height: 180 }, box: { width: 180, height: 180 } };

type Shape = typeof LOGO;
type Art = { source: HTMLCanvasElement; x: number; y: number; width: number; height: number; solid: boolean };

/** Reads the picked file in the browser and finds its art. SVGs are drawn large so they stay sharp. */
async function readArt(file: File): Promise<Art> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 1000;
    const h = img.naturalHeight || 1000;
    const longest = Math.max(w, h);
    const scale = file.type === "image/svg+xml" ? 2000 / longest : Math.min(1, 2000 / longest);
    const source = document.createElement("canvas");
    source.width = Math.max(1, Math.round(w * scale));
    source.height = Math.max(1, Math.round(h * scale));
    const ctx = source.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, source.width, source.height);
    const { data } = ctx.getImageData(0, 0, source.width, source.height);
    const bounds = artBounds(data, source.width, source.height);
    if (!bounds) throw new Error("empty");
    const corners = [0, source.width - 1, (source.height - 1) * source.width, source.width * source.height - 1];
    return { source, ...bounds, solid: corners.every((c) => data[c * 4 + 3] > 250) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function draw(art: Art, { canvas, box }: Shape, background?: string): Promise<Blob> {
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  const at = placeInside(art, canvas, box);
  ctx.drawImage(art.source, art.x, art.y, art.width, art.height, at.x, at.y, at.width, at.height);
  return new Promise((ok, fail) => out.toBlob((b) => (b ? ok(b) : fail(new Error("png"))), "image/png"));
}

async function send(blob: Blob, name: string): Promise<string> {
  const res = await fetch(`/api/admin/upload?name=${name}`, { method: "POST", body: blob });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !body.url) throw new Error(body.error ?? `Upload failed (${res.status}).`);
  return body.url;
}

/** Upload box for the logo or the favicon. The file is resized here, uploaded, and its address saved with the form. */
export function BrandField({ kind, saved, savedApple = "", original }: { kind: "logo" | "favicon"; saved: string; savedApple?: string; original: string }) {
  const [value, setValue] = useState(saved);
  const [apple, setApple] = useState(savedApple);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const isLogo = kind === "logo";
  const label = isLogo ? "logo" : "favicon";

  async function pick(file: File) {
    setError("");
    setNote("");
    setBusy(true);
    try {
      const art = await readArt(file).catch(() => {
        throw new Error("Couldn't read that picture. Use a PNG, JPG, WebP or SVG.");
      });
      if (isLogo) {
        setValue(await send(await draw(art, LOGO), "logo.png"));
        if (art.solid) setNote("This picture has a solid background, so it will show as a box in the header. A PNG or SVG with a transparent background looks best.");
      } else {
        // iPhones show see-through icons on black, so theirs gets a light background.
        const [icon, touch] = await Promise.all([draw(art, ICON), draw(art, APPLE, "#f3f1ed")]);
        const [iconUrl, touchUrl] = await Promise.all([send(icon, "favicon.png"), send(touch, "apple-icon.png")]);
        setValue(iconUrl);
        setApple(touchUrl);
        if (Math.max(art.width, art.height) > Math.min(art.width, art.height) * 1.4) setNote("This picture isn't square, so it will look small in the browser tab. A square one works best.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const shown = value || original;
  const button = "rounded-full border border-black/15 px-4 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-60";
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{isLogo ? "Logo" : "Favicon (browser tab icon)"}</p>
      <input type="hidden" name={`brand.${kind}`} value={value} />
      {!isLogo && <input type="hidden" name="brand.appleIcon" value={apple} />}
      <div className="flex h-32 items-center justify-center rounded-xl border border-black/10 bg-[#f3f1ed] p-3">
        {isLogo ? (
          // eslint-disable-next-line @next/next/no-img-element -- preview of the uploaded file
          <img src={shown} alt="Logo preview" className="h-full w-auto" />
        ) : (
          <span className="flex items-center gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- preview of the uploaded file */}
            <img src={shown} alt="Favicon preview" className="size-16" />
            <span className="flex items-center gap-2 rounded-t-lg bg-white px-3 py-2 text-xs shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element -- the same icon at its real tab size */}
              <img src={shown} alt="" className="size-4" /> AttireGeeks
            </span>
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Uploading…" : `Upload new ${label}`}
        </button>
        {value && !busy && (
          <button type="button" className={button} onClick={() => { setValue(""); setApple(""); setNote(""); setError(""); }}>
            Use the original
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        aria-label={`Choose a ${label} file`}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (file) void pick(file);
        }}
      />
      {value !== saved && !busy && <p className="text-sm text-neutral-600">Press <b>Save theme</b> at the bottom to put it on the shop.</p>}
      {note && <p className="text-sm text-amber-800">{note}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
