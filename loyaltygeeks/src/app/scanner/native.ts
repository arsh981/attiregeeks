"use client";

/**
 * Bridge to the phone app (loyaltygeeks-scanner-app/). Capacitor adds `window.Capacitor` to
 * pages opened in the app; in a normal browser it isn't there and these fall back or do nothing.
 */
type Bridge = {
  isNativePlatform?: () => boolean;
  nativePromise?: <T>(plugin: string, method: string, options?: object) => Promise<T>;
};

function bridge() {
  if (typeof window === "undefined") return null;
  const cap = (window as { Capacitor?: Bridge }).Capacitor;
  return cap?.isNativePlatform?.() && cap.nativePromise ? cap.nativePromise.bind(cap) : null;
}

/** Short buzz. iPhones can't vibrate from a web page, so the app uses the phone's own haptics. */
export function buzz(kind: "success" | "error" | "tap" = "tap") {
  const call = bridge();
  if (!call) {
    navigator.vibrate?.(kind === "error" ? [60, 40, 60] : 50);
    return;
  }
  const done =
    kind === "tap" ? call("Haptics", "impact", { style: "LIGHT" }) : call("Haptics", "notification", { type: kind === "error" ? "ERROR" : "SUCCESS" });
  done.catch(() => {});
}

export type NativeScanResult = { text: string } | { cancelled: true } | { denied: true } | { failed: true };

/** Opens the phone's full-screen scanner and resolves with what it read (QR code or barcode). */
export async function nativeScan(): Promise<NativeScanResult> {
  const call = bridge();
  if (!call) return { failed: true };
  try {
    const r = await call<{ ScanResult: string }>("CapacitorBarcodeScanner", "scanBarcode", {
      hint: 17, // every QR and barcode type
      scanInstructions: "Point at a rewards card or gift card",
      scanButton: false,
      scanText: " ",
      cameraDirection: 1, // back
      scanOrientation: 1, // portrait
      cancelButtonAccessibilityLabel: "Cancel",
      torchButtonOnAccessibilityLabel: "Turn flashlight off",
      torchButtonOffAccessibilityLabel: "Turn flashlight on",
      android: { scanningLibrary: "mlkit" },
    });
    return { text: r.ScanResult };
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code.endsWith("0006")) return { cancelled: true }; // closed without scanning
    if (code.endsWith("0007")) return { denied: true }; // camera permission
    return { failed: true };
  }
}
