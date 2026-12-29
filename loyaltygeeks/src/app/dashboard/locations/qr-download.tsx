"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

/** Saves a sign-up QR code as a picture big enough to print. Drawn in the browser. */
export function QrDownload({ url, fileName }: { url: string; fileName: string }) {
  const [failed, setFailed] = useState(false);
  async function download() {
    try {
      const { default: QRCode } = await import("qrcode");
      const a = document.createElement("a");
      a.href = await QRCode.toDataURL(url, { width: 1200, margin: 4 });
      a.download = fileName;
      a.click();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <div>
      <Button type="button" variant="secondary" onClick={download}>
        Download QR code
      </Button>
      {failed && <p className="mt-2 text-xs text-red-600">That didn&apos;t work. Try again.</p>}
    </div>
  );
}
