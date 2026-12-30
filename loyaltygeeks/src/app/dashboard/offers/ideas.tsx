"use client";

import { useActionState } from "react";
import { Button, ButtonLink, Card } from "@/components/ui";
import { AUDIENCES } from "@/lib/features";
import { getIdeas, type IdeasState } from "./actions";

/** Three suggested offers. "Use this" fills in the form; nothing is sent until the owner presses Send. */
export function Ideas() {
  const [state, action] = useActionState<IdeasState>(getIdeas, {});
  return (
    <Card title="AI offer ideas">
      <form action={action}>
        <p className="text-sm text-slate-500">Suggestions from your visit numbers. Nothing is sent until you check it and press Send. Only totals are shared with the AI, never names or contact details.</p>
        <Button variant="secondary" className="mt-3">
          {state.ideas ? "Get new ideas" : "Suggest 3 offers"}
        </Button>
      </form>
      {state.error && <p className="mt-3 text-sm text-red-600">{state.error}</p>}
      {state.source === "template" && <p className="mt-3 text-xs text-amber-700">AI isn&apos;t connected right now, so these are our standard ideas.</p>}
      {state.ideas && (
        <ul className="mt-2 divide-y divide-slate-100">
          {state.ideas.map((i, n) => (
            <li key={n} className="py-4 text-sm">
              <div className="font-semibold text-slate-900">{i.title}</div>
              <p className="mt-0.5 text-slate-600">{i.message}</p>
              <p className="mt-2 text-xs text-slate-500">
                {AUDIENCES[i.audience].label}. Best time: {i.when}. {i.why}
              </p>
              <ButtonLink
                variant="secondary"
                className="mt-3"
                href={`/dashboard/offers?${new URLSearchParams({ audience: i.audience, title: i.title, body: i.message, days: String(i.days) })}`}
              >
                Use this
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
