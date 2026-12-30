import { requireAuth } from "@/lib/auth";
import { ButtonLink, PageHeader } from "@/components/ui";
import { cloverConfig, getCloverConnections } from "@/server/clover";
import { getLocations, getMenu } from "@/server/queries";
import { ImportMenu } from "./import-menu";

export default async function ImportMenuPage() {
  const auth = await requireAuth("manager");
  const [locations, connections, menu] = await Promise.all([getLocations(auth), getCloverConnections(auth.org.id), getMenu(auth.org.id)]);
  const connected = new Set(connections.map((c) => c.locationId));
  const catName = new Map(menu.categories.map((c) => [c.id, c.name]));
  return (
    <>
      <PageHeader
        title="Import menu"
        subtitle="Bring your menu in from Clover or another app. You check everything before it's saved."
        actions={
          <ButtonLink href="/dashboard/menu" variant="secondary">
            Back to menu
          </ButtonLink>
        }
      />
      <ImportMenu
        currency={auth.org.currency}
        clover={cloverConfig() ? locations.filter((l) => connected.has(l.id)).map((l) => ({ id: l.id, name: l.name })) : null}
        canConnect={auth.role === "owner"}
        existing={menu.items.map((i) => ({ id: i.id, name: i.name, category: i.categoryId ? (catName.get(i.categoryId) ?? null) : null }))}
      />
    </>
  );
}
