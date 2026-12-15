import { isAdmin } from "@/lib/admin-auth";
import { MAX_UPLOAD_BYTES, mediaBucket, UPLOADS_PATH, uploadKey } from "@/server/media";

/**
 * Owner uploads a video or picture for the homepage (from /admin/theme).
 * The file is the raw request body, its name in ?name=. Streams straight into R2 so big videos don't fill memory.
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return Response.json({ error: "Sign in again." }, { status: 401 });
  const bucket = mediaBucket();
  if (!bucket) return Response.json({ error: "File storage isn't set up yet (R2 bucket attiregeeks-media). Paste a link instead for now." }, { status: 503 });
  const name = new URL(req.url).searchParams.get("name") ?? "";
  const target = uploadKey(name);
  if (!target) return Response.json({ error: "Upload an MP4, WebM or MOV video, or a JPG, PNG, WebP or GIF picture." }, { status: 400 });
  const size = Number(req.headers.get("content-length"));
  if (!size || !req.body) return Response.json({ error: "The file is empty." }, { status: 400 });
  if (size > MAX_UPLOAD_BYTES) return Response.json({ error: "That file is over 95 MB. Export a smaller video (1080p, about 20-40 MB is plenty)." }, { status: 413 });

  const httpMetadata = { contentType: target.contentType, cacheControl: "public, max-age=31536000, immutable" };
  if (typeof FixedLengthStream === "undefined") {
    // `next dev` runs in Node, which has no FixedLengthStream; the file is small there anyway.
    await bucket.put(target.key, await req.arrayBuffer(), { httpMetadata });
  } else {
    const { readable, writable } = new FixedLengthStream(size);
    const piping = req.body.pipeTo(writable);
    await bucket.put(target.key, readable, { httpMetadata });
    await piping;
  }
  return Response.json({ url: `${UPLOADS_PATH}${target.key}` });
}
