"use client";

/** A <select> inside a GET form that submits as soon as it changes (filter and sort bars). */
export function AutoSubmitSelect(props: { name: string; defaultValue: string; label: string; options: [string, string][] }) {
  return (
    <label className="flex items-center gap-3">
      <span className="text-sm font-medium text-bark">{props.label}</span>
      <select
        name={props.name}
        defaultValue={props.defaultValue}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="cursor-pointer rounded-md border border-transparent bg-transparent py-1 pr-1 text-sm text-bark hover:border-line"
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
