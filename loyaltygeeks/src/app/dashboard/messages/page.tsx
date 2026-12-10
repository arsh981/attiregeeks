import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, Table, Td } from "@/components/ui";

export default async function MessagesPage() {
  const auth = await requireAuth();
  const rows = await db
    .select({ m: schema.messages, name: schema.customers.name })
    .from(schema.messages)
    .leftJoin(schema.customers, eq(schema.customers.id, schema.messages.customerId))
    .where(eq(schema.messages.orgId, auth.org.id))
    .orderBy(desc(schema.messages.createdAt))
    .limit(200);
  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="Every email and text sent to customers. Delivery is not connected yet, so messages wait here as “queued”."
      />
      <Card>
        {rows.length === 0 ? (
          <Empty>No messages yet.</Empty>
        ) : (
          <Table head={["When", "To", "Type", "Message", "Status"]}>
            {rows.map(({ m, name }) => (
              <tr key={m.id}>
                <Td className="whitespace-nowrap">{m.createdAt.toLocaleString()}</Td>
                <Td>
                  {name ?? ""}
                  <div className="text-xs text-slate-500">
                    {m.channel}: {m.to}
                  </div>
                </Td>
                <Td>
                  <Badge>{m.automationType?.replace("_", " ") ?? "manual"}</Badge>
                </Td>
                <Td className="max-w-md">
                  {m.subject && <div className="font-medium">{m.subject}</div>}
                  {m.body}
                </Td>
                <Td>
                  <Badge tone={m.status === "sent" ? "green" : m.status === "failed" ? "red" : "amber"}>{m.status}</Badge>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
