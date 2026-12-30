"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui";
import { STORE_LOGO } from "@/lib/card-design";
import { loadImage } from "@/lib/load-image";
import { setStoreLogo } from "../actions";

/** Draws the whole logo as a PNG, optionally on a white plate so dark logos show on dark colors. */
function draw(img: HTMLImageElement, plate: boolean): string {
  const pad = plate ? 24 : 0;
  const { naturalWidth: iw, naturalHeight: ih } = img;
  // Smaller each time until it fits: detailed logos make big PNGs.
  for (let limit = 1; ; limit *= 0.8) {
    const scale = Math.min(1, ((STORE_LOGO.w - 2 * pad) * limit) / iw, ((STORE_LOGO.h - 2 * pad) * limit) / ih);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(iw * scale)) + 2 * pad;
    canvas.height = Math.max(1, Math.round(ih * scale)) + 2 * pad;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    if (plate) {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.roundRect(0, 0, canvas.width, canvas.height, 24);
      ctx.fill();
    }
    ctx.drawImage(img, pad, pad, canvas.width - 2 * pad, canvas.height - 2 * pad);
    const data = canvas.toDataURL("image/png");
    if (data.length * 0.75 <= STORE_LOGO.maxBytes || limit < 0.3) return data;
  }
}

/** The owner picks a logo, sees it on the page's color, then saves. */
export function StoreLogo({ url, own, background, previewUrl }: { url: string | null; own: boolean; background: string; previewUrl: string }) {
  const [picked, setPicked] = useState<HTMLImageElement | null>(null);
  const [plate, setPlate] = useState(false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const shown = picked ? draw(picked, plate) : url;

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      const img = await loadImage(file);
      if (!img.naturalWidth) throw new Error("That file isn't an image we can read. Try a PNG or JPG.");
      setPicked(img);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const save = (png: string | null) =>
    start(async () => {
      setError("");
      try {
        const r = await setStoreLogo(png);
        if (r.error) setError(r.error);
        else setPicked(null);
      } catch {
        setError("The logo wasn't saved. Please try again.");
      }
    });

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
      <div className="grid h-32 w-full shrink-0 place-items-center rounded-xl p-4 sm:w-64" style={{ backgroundColor: background }}>
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="Your logo" className="h-24 max-w-full object-contain" />
        ) : (
          <span className="rounded bg-white px-2 py-1 text-sm text-slate-700">No logo yet</span>
        )}
      </div>
      <div className="min-w-0 space-y-3 text-sm">
        <p className="text-slate-600">
          {url && !own && !picked ? "This is the logo from your wallet card. You can use a different one here. " : "Customers see it at the top of your menu. "}
          A PNG with a see-through background looks best. The page color comes from your{" "}
          <Link href="/dashboard/wallet" className="font-medium text-brand-600 hover:underline">
            wallet card
          </Link>
          .
        </p>
        <input type="file" accept="image/*" aria-label="Upload logo" onChange={(e) => pick(e.target.files?.[0])} className="max-w-full text-xs file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100" />
        {picked && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={plate} onChange={(e) => setPlate(e.target.checked)} className="h-4 w-4 accent-brand-600" /> White background behind the logo
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {picked && (
            <Button type="button" disabled={busy} onClick={() => save(shown)}>
              {busy ? "Saving…" : "Save logo"}
            </Button>
          )}
          {!picked && own && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => save(null)}>
              {busy ? "Removing…" : "Remove logo"}
            </Button>
          )}
          <ButtonLink href={previewUrl} variant="secondary">
            See ordering page
          </ButtonLink>
        </div>
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
