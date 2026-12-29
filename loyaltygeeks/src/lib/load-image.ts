/** Browser only: decodes a picked file (or image URL) so it can be drawn on a canvas. */
export function loadImage(src: File | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file isn't an image we can read. Try a PNG or JPG."));
    img.src = typeof src === "string" ? src : URL.createObjectURL(src);
  });
}
