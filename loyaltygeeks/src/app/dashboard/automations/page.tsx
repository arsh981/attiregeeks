import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { AUTOMATION_DEFAULTS, ensureAutomations, type AutomationType } from "@/server/automations";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Textarea } from "@/components/ui";
import { runAutomationNow, saveAutomation } from "../actions";

export default async function AutomationsPage({ searchParams }: PageProps<"/dashboard/automations">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  await ensureAutomations(auth.org.id);
  const rows = await db.select().from(schema.automations).where(eq(schema.automations.orgId, auth.org.id));
  const byType = new Map(rows.map((r) => [r.type, r]));
  const editable = auth.role !== "staff";

  return (
    <>
      <PageHeader
        title="Automations"
        subtitle="Sends once a day, in the morning, to customers who agreed to receive offers. Run now also messages everyone who was already due before you turned it on. Placeholders: {name}, {business}, {points}, {link}."
      />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-3">
        {(Object.keys(AUTOMATION_DEFAULTS) as AutomationType[]).map((type) => {
          const def = AUTOMATION_DEFAULTS[type];
          const a = byType.get(type);
          const cfg = { ...def.config, ...a?.config };
          return (
            <Card key={type} title={def.title} actions={<Badge tone={a?.enabled ? "green" : "gray"}>{a?.enabled ? "On" : "Off"}</Badge>}>
              <p className="mb-4 text-sm text-slate-500">{def.blurb}</p>
              <form action={saveAutomation} className="space-y-3">
                <input type="hidden" name="type" value={type} />
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" name="enabled" defaultChecked={a?.enabled} disabled={!editable} /> Turned on
                </label>
                {type === "win_back" && (
                  <Field label="Days since last visit">
                    <Input name="inactiveDays" type="number" min={1} defaultValue={cfg.inactiveDays} />
                  </Field>
                )}
                {type !== "review_request" && (
                  <>
                    <Field label="Bonus points">
                      <Input name="bonusPoints" type="number" min={0} defaultValue={cfg.bonusPoints} />
                    </Field>
                    <Field label="Email subject">
                      <Input name="subject" defaultValue={cfg.subject} />
                    </Field>
                  </>
                )}
                {type === "review_request" && (
                  <Field label="Hours to wait after the order (sends the next morning after that)">
                    <Input name="delayHours" type="number" min={0} defaultValue={cfg.delayHours} />
                  </Field>
                )}
                <Field label="Message">
                  <Textarea name="message" rows={4} defaultValue={cfg.message} />
                </Field>
                {editable && (
                  <div className="flex gap-2">
                    <Button formAction={saveAutomation}>Save</Button>
                    <Button variant="secondary" formAction={runAutomationNow}>
                      Run now
                    </Button>
                  </div>
                )}
                {a?.lastRunAt && <p className="text-xs text-slate-400">Last run {a.lastRunAt.toLocaleString()}</p>}
              </form>
            </Card>
          );
        })}
      </div>
    </>
  );
}
