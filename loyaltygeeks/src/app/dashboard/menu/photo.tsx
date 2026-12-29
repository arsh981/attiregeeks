"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/icons";
import { loadImage } from "@/lib/load-image";
import { MENU_PHOTO_SIZES, type MenuPhoto, type MenuPhotoSize } from "@/lib/menu-photo";
import { setMenuPhoto } from "../actions";

const TILE = "relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl";

/** Draws one size as a JPEG, lowering the quality until it fits. JPEG because iPhones can't make WebP. */
function draw(img: HTMLImageElement, size: MenuPhotoSize): string {
  const { px, maxBytes } = MENU_PHOTO_SIZES[size];
  const { naturalWidth: iw, naturalHeight: ih } = img;
  const canvas = document.createElement("canvas");
  // Small: the middle square, filling the frame. Large: the whole photo, never enlarged.
  const scale = size === "small" ? px / Math.min(iw, ih) : Math.min(1, px / Math.max(iw, ih));
  canvas.width = size === "small" ? px : Math.max(1, Math.round(iw * scale));
  canvas.height = size === "small" ? px : Math.max(1, Math.round(ih * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff"; // behind see-through PNGs
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, (canvas.width - iw * scale) / 2, (canvas.height - ih * scale) / 2, iw * scale, ih * scale);
  let data = "";
  for (let q = 0.8; q > 0.15; q -= 0.1) {
    data = canvas.toDataURL("image/jpeg", q).replace("data:image/jpeg;base64,", "");
    if (data.length * 0.75 <= maxBytes) break;
  }
  return data;
}

async function shrink(file: File): Promise<MenuPhoto> {
  const img = await loadImage(file);
  URL.revokeObjectURL(img.src);
  return { small: draw(img, "small"), large: draw(img, "large") };
}

/** An item's photo in the menu list. Press it to add or change the photo; it's saved right away. */
export function ItemPhoto({ itemId, name, url, canEdit }: { itemId: string; name: string; url: string | null; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();

  // eslint-disable-next-line @next/next/no-img-element
  const image = url && <img src={url} alt="" width={64} height={64} loading="lazy" className="h-full w-full object-cover" />;
  if (!canEdit) return <span className={TILE}>{image}</span>;

  const save = (photo: () => Promise<MenuPhoto | null>) =>
    start(async () => {
      setError("");
      try {
        const r = await setMenuPhoto(itemId, await photo());
        if (r.error) setError(r.error);
      } catch (e) {
        setError(e instanceof Error && e.message.startsWith("That file") ? e.message : "The photo wasn't saved. Please try again.");
      }
    });

  return (
    <div className="w-16 shrink-0 text-center">
      <button
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        data-pending={busy ? "row" : undefined}
        onClick={() => input.current?.click()}
        aria-label={`${url ? "Change" : "Add"} photo of ${name}`}
        className={`${TILE} ${url ? "" : "border border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-brand-400 hover:text-brand-600"}`}
      >
        {image || (
          <span className="grid place-items-center gap-0.5 text-[11px] font-medium">
            <Icon name="camera" className="h-5 w-5" /> Photo
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={`Photo of ${name}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (file) save(() => shrink(file));
        }}
      />
      {url && !busy && (
        <button type="button" onClick={() => save(async () => null)} aria-label={`Remove photo of ${name}`} className="mt-1 text-xs font-medium text-red-600 hover:underline">
          Remove
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** Optional photo in the "Add item" form, sent along with the rest of the form. */
export function NewItemPhoto() {
  const root = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<MenuPhoto | null>(null);
  const [error, setError] = useState("");

  // The form clears itself after "Add item"; clear the photo with it.
  useEffect(() => {
    const form = root.current?.closest("form");
    const clear = () => setPhoto(null);
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, []);

  async function pick(file: File | undefined) {
    setError("");
    setPhoto(null);
    try {
      if (file) setPhoto(await shrink(file));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div ref={root}>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Photo (optional)</span>
        <span className="flex items-center gap-3">
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/jpeg;base64,${photo.small}`} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
          )}
          <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} className="min-w-0 flex-1 text-xs" />
        </span>
      </label>
      {photo && <input type="hidden" name="photoSmall" value={photo.small} />}
      {photo && <input type="hidden" name="photoLarge" value={photo.large} />}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
