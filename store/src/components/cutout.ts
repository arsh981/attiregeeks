const cache = new Map<string, Promise<Cutout | false>>();

/** A photo without its background, and where the garment hangs from (0 to 100). span: its width a little below that. box: left, top, width and height of the garment. */
export type Cutout = { url: string; x: number; top: number; span: number; box: [number, number, number, number] };

/** Finds where the garment hangs from. Photos showing front and back side by side hang from the higher one. */
function measure(bg: Uint8Array, w: number, h: number): Omit<Cutout, "url"> {
  let first = 0;
  while (first < w * (h - 1) && bg[first]) first++;
  let left = w, right = 0;
  for (let i = Math.floor(first / w) * w, end = Math.min(w * h, i + Math.round(h * 0.02) * w); i < end; i++) {
    if (!bg[i]) {
      left = Math.min(left, i % w);
      right = Math.max(right, i % w);
    }
  }
  let x = (left + right) / 2 / w;
  if (!(Math.abs(x - 0.5) > 0.08)) x = 0.5;
  const col = Math.round(x * w);
  let y = 0;
  while (y < h - 1 && bg[y * w + col]) y++;
  const row = Math.min(h - 1, y + Math.round(h * 0.09)) * w;
  let a = 0, b = w - 1;
  while (a < b && bg[row + a]) a++;
  while (b > a && bg[row + b]) b--;
  let l = w, t = h, rt = 0, bt = 0;
  for (let i = 0; i < w * h; i++) {
    if (bg[i]) continue;
    const cx = i % w, cy = (i - cx) / w;
    if (cx < l) l = cx;
    if (cx > rt) rt = cx;
    if (cy < t) t = cy;
    bt = cy;
  }
  const pc = 100 / w;
  return { x: x * 100, top: (y / h) * 100, span: ((b - a) / w) * 100, box: [l * pc, t * pc, (rt - l + 1) * pc, (bt - t + 1) * pc] };
}

/** A smaller copy from the Shopify CDN, so cutting out is quick. */
function sized(src: string) {
  try {
    const u = new URL(src);
    if (u.hostname === "cdn.shopify.com" || u.pathname.includes("/cdn/shop/")) u.searchParams.set("width", "900");
    return u.toString();
  } catch {
    return src;
  }
}

/**
 * Cut the white studio background out of a mockup (flood fill from the edges, like the theme does)
 * and return it with where it hangs from, or false if the image can't be read.
 * max: the widest the result needs to be, in pixels; smaller is quicker.
 */
export function cutout(src: string, max = 4000): Promise<Cutout | false> {
  const key = `${max} ${src}`;
  if (cache.has(key)) return cache.get(key)!;
  const job = new Promise<Cutout | false>((resolve) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      try {
        const fit = Math.min(1, max / im.naturalWidth);
        const w = Math.round(im.naturalWidth * fit);
        const h = Math.round(im.naturalHeight * fit);
        const cv = document.createElement("canvas");
        cv.width = w;
        cv.height = h;
        const x = cv.getContext("2d", { willReadFrequently: true })!;
        x.drawImage(im, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h);
        const p = d.data;
        const n = w * h;
        const bg = new Uint8Array(n);
        const q = new Int32Array(n);
        let T = 0;
        const white = (i: number) => {
          const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
          if (p[i * 4 + 3] < 8) return true; // some photos are already cut out
          const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
          return mn > T && mx - mn < 16;
        };
        const fill = (over: number) => {
          T = over;
          bg.fill(0);
          let qh = 0, qt = 0;
          const push = (i: number) => {
            if (!bg[i] && white(i)) {
              bg[i] = 1;
              q[qt++] = i; // qt ends as the number of pixels removed
            }
          };
          for (let i = 0; i < w; i++) {
            push(i);
            push(n - 1 - i);
          }
          for (let j = 0; j < h; j++) {
            push(j * w);
            push(j * w + w - 1);
          }
          while (qh < qt) {
            const k = q[qh++], cx = k % w;
            if (cx > 0) push(k - 1);
            if (cx < w - 1) push(k + 1);
            if (k >= w) push(k - w);
            if (k < n - w) push(k + w);
          }
          return qt;
        };
        // A white garment loses its fabric at the looser cutoff: then only remove pure white.
        const strict = fill(252);
        if (fill(232) > strict + n * 0.03) fill(252);
        for (let m = 0; m < n; m++) {
          if (bg[m]) {
            p[m * 4 + 3] = 0;
            continue;
          }
          const cx = m % w;
          const edge = (cx > 0 && bg[m - 1]) || (cx < w - 1 && bg[m + 1]) || (m >= w && bg[m - w]) || (m < n - w && bg[m + w]);
          if (edge) {
            const mn = Math.min(p[m * 4], p[m * 4 + 1], p[m * 4 + 2]);
            if (mn > 180) p[m * 4 + 3] = Math.round(255 * Math.min(1, (255 - mn) / 75));
          }
        }
        x.putImageData(d, 0, 0);
        resolve({ url: cv.toDataURL("image/png"), ...measure(bg, w, h) });
      } catch {
        resolve(false);
      }
    };
    im.onerror = () => resolve(false);
    im.src = sized(src);
  });
  cache.set(key, job);
  return job;
}
