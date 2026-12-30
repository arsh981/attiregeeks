"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui";

/** Coordinates for one store: pasted, or taken from the phone standing in it. */
export function PlaceInput({ name, label, initial }: { name: string; label: string; initial: string }) {
  const [value, setValue] = useState(initial);
  const [note, setNote] = useState("");
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor={name}>
        {label}
      </label>
      <div className="flex gap-2">
        <Input id={name} name={name} value={value} onChange={(e) => setValue(e.target.value)} placeholder="49.2827, -123.1207" />
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          onClick={() => {
            if (!navigator.geolocation) return setNote("This browser can't share its location");
            setNote("Finding you…");
            navigator.geolocation.getCurrentPosition(
              (p) => {
                setValue(`${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`);
                setNote("Found. Press Save to keep it");
              },
              () => setNote("Location wasn't shared. Paste it from Google Maps instead"),
              { enableHighAccuracy: true, timeout: 15000 },
            );
          }}
        >
          Use where I am now
        </Button>
      </div>
      {note && <p className="mt-1.5 text-xs text-slate-500" role="status">{note}</p>}
    </div>
  );
}
