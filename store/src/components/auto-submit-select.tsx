"use client";

/** A <select> inside a GET form that submits as soon as it changes (filter and sort bars). */
export function AutoSubmitSelect(props: { name: string; defaultValue: string; label: string; options: [string, string][] }) {
  return (
    <label className="flex items-center gap-3">
      <span className="font-display text-xs font-bold tracking-wider text-white/80 uppercase">{props.label}</span>
      <select
        name={props.name}
        defaultValue={props.defaultValue}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="cursor-pointer rounded-md border border-transparent bg-transparent py-1 pr-1 text-sm text-white hover:border-white/15 [&>option]:bg-night-900"
      >
        {props.options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
