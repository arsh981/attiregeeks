"use client";

import { useRef, useState } from "react";
import { inputClass } from "../input-class";

/** A link box with an Upload button: the uploaded file's address is put in the box, and saved with the form. */
export function UploadField({ name, defaultValue, accept, placeholder, kind }: { name: string; defaultValue: string; accept: string; placeholder?: string; kind: "video" | "image" }) {
  const [value, setValue] = useState(defaultValue);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);

  function upload(f: File) {
    setError("");
    setProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/admin/upload?name=${encodeURIComponent(f.name)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      setProgress(null);
      let body: { url?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 200 && body.url) setValue(body.url);
      else setError(body.error ?? `Upload failed (${xhr.status}).`);
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("Upload failed. Check your connection and try again.");
    };
    xhr.send(f);
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input name={name} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} className={inputClass} />
        <button type="button" onClick={() => file.current?.click()} disabled={progress !== null} className="shrink-0 rounded-full border border-black/15 px-4 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-60">
          {progress !== null ? `${progress}%` : "Upload"}
        </button>
        <input ref={file} type="file" accept={accept} hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {value &&
        (kind === "video" ? (
          <video src={value} muted playsInline controls className="max-h-48 rounded-xl bg-black" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- preview of any link
          <img src={value} alt="" className="h-28 w-28 rounded-xl object-cover" />
        ))}
    </div>
  );
}
