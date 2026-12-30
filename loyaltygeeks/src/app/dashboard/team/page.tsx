import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { getLocations } from "@/server/queries";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { addTeamMember, removeTeamMember } from "../actions";

export default async function TeamPage({ searchParams }: PageProps<"/dashboard/team">) {
  const auth = await requireAuth("owner");
  const flash = flashFrom(await searchParams);
  const [members, locations] = await Promise.all([
    db
      .select({ m: schema.memberships, u: schema.users, location: schema.locations.name })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .leftJoin(schema.locations, eq(schema.locations.id, schema.memberships.locationId))
      .where(eq(schema.memberships.orgId, auth.org.id)),
    getLocations(auth),
  ]);

  return (
    <>
      <PageHeader
        title="Team"
        subtitle="Owners see everything. Managers edit menu, segments and automations. Staff run orders and points. Limit anyone to one location (e.g. a franchisee)."
      />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <Table head={["Person", "Role", "Location access", ""]}>
            {members.map(({ m, u, location }) => (
              <tr key={m.id}>
                <Td>
                  <div className="font-medium">{u.name}</div>
                  <div className="text-xs text-slate-500">{u.email}</div>
                </Td>
                <Td>
                  <Badge tone={m.role === "owner" ? "brand" : m.role === "manager" ? "blue" : "gray"}>{m.role}</Badge>
                </Td>
                <Td>{location ?? "All locations"}</Td>
                <Td>
                  {u.id !== auth.user.id && (
                    <form action={removeTeamMember}>
                      <input type="hidden" name="membershipId" value={m.id} />
                      <Button variant="ghost">Remove</Button>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Add team member" className="h-fit">
          <form action={addTeamMember} className="space-y-3">
            <Field label="Name">
              <Input name="name" />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" required />
            </Field>
            <Field label="Temporary password" hint="At least 8 characters. Leave empty if they already use LoyaltyGeeks: they keep their own password.">
              <Input name="password" type="text" minLength={8} />
            </Field>
            <Field label="Role">
              <Select name="role" defaultValue="staff">
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
                <option value="owner">Owner</option>
              </Select>
            </Field>
            <Field label="Location access">
              <Select name="locationId">
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} only
                  </option>
                ))}
              </Select>
            </Field>
            <Button className="w-full">Add</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
