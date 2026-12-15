import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Videos and pictures the owner uploads in /admin/theme live in the Cloudflare R2 bucket
 * "attiregeeks-media" (binding MEDIA, free up to 10 GB) and are served from /uploads/<key>.
 */
export const UPLOADS_PATH = "/uploads/";
export const MAX_UPLOAD_BYTES = 95 * 1024 * 1024; // Cloudflare accepts request bodies up to 100 MB

const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/mp4",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

export function mediaBucket(): R2Bucket | null {
  try {
    return (getCloudflareContext().env as { MEDIA?: R2Bucket }).MEDIA ?? null;
  } catch {
    return null;
  }
}

/** "My Hero Video (2).MP4" → "theme/1765000000000-my-hero-video-2.mp4", or null for file types we don't serve. */
export function uploadKey(fileName: string, now = Date.now()) {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (!TYPES[ext]) return null;
  const base =
    fileName
      .slice(0, -(ext.length + 1))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "file";
  return { key: `theme/${now}-${base}.${ext}`, contentType: TYPES[ext] };
}
